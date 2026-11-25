import type { RexEvent } from "../lib/rex/client"
import type { ProcessReader } from "./rex"

type ProcessStatus = Awaited<ReturnType<ProcessReader>>

/** Streams the session's Rex events until the signal aborts. */
export type RexEvents = (session: string, signal: AbortSignal) => AsyncIterable<RexEvent>

/** Finds the session a block is in now. */
export type BlockSession = (block: string) => Promise<string>

interface Observation {
	version: number
	value?: ProcessStatus
	checkedAt?: number
}

/** Observation cache only. Mutating tools still inspect Rex directly before acting. */
export class RexLiveness {
	private readonly observations = new Map<string, Observation>()
	private active = false
	private healthy = false
	private generation = 0
	private disconnect?: () => void
	private retry?: ReturnType<typeof setTimeout>
	private retryDelay = 1000
	private block?: string
	private onChange: () => void = () => {}

	constructor(
		private readonly inspect: ProcessReader,
		private readonly events: RexEvents,
		private readonly blockSession: BlockSession,
	) {}

	async start(onChange: () => void): Promise<void> {
		this.stop()
		this.block = process.env.REX_BLOCK?.trim()

		if (!this.block) return
		this.active = true
		this.onChange = onChange
		await this.connect()
	}

	private async connect(): Promise<void> {
		const block = this.block

		if (!this.active || !block) return
		const generation = ++this.generation

		const disconnected = () => {
			if (!this.active || generation !== this.generation) return
			this.generation++
			this.disconnect?.()
			this.disconnect = undefined
			this.healthy = false
			this.observations.clear()
			this.onChange()
			this.retry = setTimeout(() => void this.connect(), this.retryDelay)
			this.retry.unref()
			this.retryDelay = Math.min(this.retryDelay * 2, 30_000)
		}

		let session: string

		try {
			// Pi's pane can move to another session: find it again on every connect.
			session = await this.blockSession(block)
		} catch {
			disconnected()

			return
		}

		if (!this.active || generation !== this.generation) return
		const controller = new AbortController()
		this.disconnect = () => controller.abort()

		void (async () => {
			try {
				for await (const event of this.events(session, controller.signal)) {
					if (!this.active || generation !== this.generation) return
					this.observe(session, event)
				}
			} catch {
				// Any end of the stream, failed or not, is a disconnect.
			}

			disconnected()
		})()
	}

	private observe(session: string, event: RexEvent): void {
		if (event.type !== "session_event" || event.payload.session_id !== session) return
		this.healthy = true
		this.retryDelay = 1000
		const inner = event.payload.event
		const blockId = inner.type === "block_closed" || inner.type === "block_event" ? inner.payload.block_id : undefined
		const observation = blockId === undefined ? undefined : this.observations.get(blockId)

		if (!observation) return

		if (inner.type === "block_closed") {
			observation.value = { exists: false, alive: false }
		} else if (inner.type === "block_event" && inner.payload.name === "child_exited") {
			observation.value = { exists: true, alive: false }
		} else if (inner.type === "block_event" && inner.payload.name === "process_changed") {
			// Foreground can be null while the terminal's program is still alive.
			observation.value = undefined
		} else {
			return
		}

		observation.version++
		observation.checkedAt = Date.now()
		this.onChange()
	}

	readonly read = async (blockId: string, signal?: AbortSignal): Promise<ProcessStatus> => {
		signal?.throwIfAborted()
		const observation = this.observations.get(blockId) ?? { version: 0 }
		this.observations.set(blockId, observation)

		// Reconcile even on a healthy stream: CLI startup has no subscription-ready marker,
		// and a disconnect can race a snapshot. No stale observation lives indefinitely.
		if (this.healthy && observation.value && Date.now() - observation.checkedAt! < 30_000) {
			return observation.value
		}

		const generation = this.generation
		const version = observation.version
		const value = await this.inspect(blockId, signal)

		if (this.observations.get(blockId) === observation && generation === this.generation) {
			// An exit/close received during the query wins over its older snapshot.
			if (version !== observation.version) return this.read(blockId, signal)

			if (this.healthy) {
				observation.value = value
				observation.checkedAt = Date.now()
			}
		}

		return value
	}

	stop(): void {
		this.active = false
		this.healthy = false
		this.generation++
		this.disconnect?.()
		this.disconnect = undefined

		if (this.retry) clearTimeout(this.retry)
		this.retry = undefined
		this.retryDelay = 1000
		this.observations.clear()
		this.onChange = () => {}
	}
}
