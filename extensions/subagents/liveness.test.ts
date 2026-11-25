import { afterEach, beforeEach, expect, test, vi } from "bun:test"
import type { RexEvent } from "../lib/rex/client"
import { type BlockSession, RexLiveness, type RexEvents } from "./liveness"
import type { ProcessReader } from "./rex"

let savedSession: string | undefined

let savedBlock: string | undefined

let resolvedSession: string

let lookupFailure: boolean

let waitForLookup: Promise<void> | undefined

let monitor: RexLiveness

let streams: { emit: (event: RexEvent) => void; end: () => void; stopped: boolean }[]

let queries: number

let alive: boolean

let failure: boolean

let changed: number

let duringQuery: (() => void) | undefined

const inspect: ProcessReader = async () => {
	queries++

	if (failure) throw new Error("Rex unavailable")
	const wasAlive = alive
	duringQuery?.()
	await deliver()

	return { exists: true, alive: wasAlive }
}

const blockSession: BlockSession = async (block) => {
	await waitForLookup

	if (lookupFailure) throw new Error("lookup failed")
	expect(block).toBe("block:parent")

	return resolvedSession
}

const events: RexEvents = (session, signal) => {
	expect(session).toBe(resolvedSession)
	const queue: RexEvent[] = []
	let ended = false
	let wake = () => {}

	const stream = {
		emit: (event: RexEvent) => {
			queue.push(event)
			wake()
		},
		end: () => {
			ended = true
			wake()
		},
		stopped: false,
	}

	signal.addEventListener("abort", () => {
		stream.stopped = true
		wake()
	})
	streams.push(stream)

	return (async function* () {
		while (!signal.aborted) {
			const event = queue.shift()

			if (event) {
				yield event
				continue
			}

			if (ended) return
			await new Promise<void>((resolve) => (wake = resolve))
		}
	})()
}

function sessionEvent(
	event: Extract<RexEvent, { type: "session_event" }>["payload"]["event"],
	session = "session:test",
) {
	return { type: "session_event", payload: { session_id: session, event } } satisfies RexEvent
}

function closed(block = "block:child", session = "session:test") {
	return sessionEvent({ type: "block_closed", payload: { block_id: block } }, session)
}

function exited(block = "block:child") {
	return sessionEvent({
		type: "block_event",
		payload: {
			block_id: block,
			creator_name: "com.superlogical.terminal",
			name: "child_exited",
			payload: { exit_code: 0 },
		},
	})
}

function processChanged(block = "block:child") {
	return sessionEvent({
		type: "block_event",
		payload: {
			block_id: block,
			creator_name: "com.superlogical.terminal",
			name: "process_changed",
			payload: { generation: 2, foreground: null },
		},
	})
}

function programStatus(block: string) {
	return sessionEvent({
		type: "block_event",
		payload: {
			block_id: block,
			creator_name: "com.superlogical.terminal",
			name: "program_status_changed",
			payload: { id: "", record: { state: "done", updated_at: "2026-11-24T00:00:00Z" }, reason: "report" },
		},
	})
}

// Delivers what the streams emitted: the monitor reads them asynchronously.
async function deliver(): Promise<void> {
	for (let i = 0; i < 10; i++) await Promise.resolve()
}

async function connected() {
	streams.at(-1)!.emit(programStatus("block:other"))
	await deliver()
}

beforeEach(async () => {
	vi.useFakeTimers()
	savedSession = process.env.REX_SESSION
	savedBlock = process.env.REX_BLOCK
	Reflect.deleteProperty(process.env, "REX_SESSION")
	process.env.REX_BLOCK = "block:parent"
	resolvedSession = "session:test"
	lookupFailure = false
	waitForLookup = undefined
	queries = 0
	alive = true
	failure = false
	changed = 0
	duringQuery = undefined
	streams = []
	monitor = new RexLiveness(inspect, events, blockSession)
	await monitor.start(() => changed++)
})

afterEach(() => {
	monitor.stop()
	vi.useRealTimers()

	if (savedSession === undefined) Reflect.deleteProperty(process.env, "REX_SESSION")
	else process.env.REX_SESSION = savedSession

	if (savedBlock === undefined) Reflect.deleteProperty(process.env, "REX_BLOCK")
	else process.env.REX_BLOCK = savedBlock
})

test("healthy event delivery replaces repeated process queries, with bounded reconciliation", async () => {
	await connected()
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: true })

	for (let i = 0; i < 29; i++) {
		vi.advanceTimersByTime(1000)
		await monitor.read("block:child")
	}

	expect(queries).toBe(1)
	alive = false // Simulate a missed exit during subscription startup.
	vi.advanceTimersByTime(1000)
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: false })
	expect(queries).toBe(2)
})

test("child exit and block closure take effect immediately without another query", async () => {
	await connected()
	await monitor.read("block:child")
	streams[0]!.emit(exited())
	await deliver()
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: false })
	streams[0]!.emit(closed())
	await deliver()
	expect(await monitor.read("block:child")).toEqual({ exists: false, alive: false })
	expect(queries).toBe(1)
	expect(changed).toBe(2)
})

test("foreground changes invalidate liveness rather than infer a process exit", async () => {
	await connected()
	await monitor.read("block:child")
	streams[0]!.emit(processChanged())
	await deliver()
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: true })
	expect(queries).toBe(2)
})

test("unrelated, OSC lifecycle, and undescribed events cannot change tracked liveness", async () => {
	await connected()
	await monitor.read("block:child")

	for (const event of [
		closed("block:other"),
		closed("block:child", "session:other"),
		programStatus("block:child"),
		{ type: "unknown", payload: { type: "block_closed_v2", payload: { block_id: "block:child" } } },
		sessionEvent({
			type: "unknown",
			payload: {
				type: "block_event",
				payload: { block_id: "block:child", creator_name: "com.example", name: "child_exited" },
			},
		}),
	] satisfies RexEvent[]) {
		streams[0]!.emit(event)
	}

	await deliver()
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: true })
	expect(changed).toBe(0)
	expect(queries).toBe(1)
})

test("an exit delivered during a process query wins over the query's stale result", async () => {
	await connected()
	duringQuery = () => streams[0]!.emit(closed())
	expect(await monitor.read("block:child")).toEqual({ exists: false, alive: false })
	expect(queries).toBe(1)
})

test("a disconnect clears cached liveness, falls back to queries, and reconnects", async () => {
	await connected()
	await monitor.read("block:child")
	streams[0]!.end()
	await deliver()
	expect(streams[0]!.stopped).toBe(true)
	failure = true
	await expect(monitor.read("block:child")).rejects.toThrow("Rex unavailable")
	failure = false
	alive = false
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: false })
	vi.advanceTimersByTime(1000)
	await deliver()
	expect(streams).toHaveLength(2)
	await connected()
	alive = true
	await monitor.read("block:child")
	streams[0]!.emit(closed()) // Delayed data from the old subscriber.
	await deliver()
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: true })
	expect(queries).toBe(4)
})

test("no events means fresh queries, not an indefinitely optimistic connection", async () => {
	await monitor.read("block:child")
	alive = false
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: false })
	expect(queries).toBe(2)
})

test("query failures are never cached as exits", async () => {
	await connected()
	failure = true
	await expect(monitor.read("block:child")).rejects.toThrow("Rex unavailable")
	failure = false
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: true })
})

test("stopping cancels reconnects and restarting discards the previous session's cache", async () => {
	await connected()
	await monitor.read("block:child")
	streams[0]!.end()
	await deliver()
	monitor.stop()
	vi.advanceTimersByTime(60_000)
	expect(streams).toHaveLength(1)
	await monitor.start(() => changed++)
	await connected()
	alive = false
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: false })
	monitor.stop()
	expect(streams[1]!.stopped).toBe(true)
	const count = changed
	streams[1]!.emit(closed())
	await deliver()
	expect(changed).toBe(count)
})

test("ignores a stale REX_SESSION and follows the session Rex reports for the block", async () => {
	process.env.REX_SESSION = "session:stale"
	resolvedSession = "session:moved"
	await monitor.start(() => changed++)
	await monitor.read("block:child")
	streams.at(-1)!.emit(closed("block:child", "session:stale"))
	await deliver()
	expect(changed).toBe(0)
	streams.at(-1)!.emit(closed("block:child", "session:moved"))
	await deliver()
	expect(await monitor.read("block:child")).toEqual({ exists: false, alive: false })
	expect(changed).toBe(1)
})

test("reconnect looks up the pane's session again", async () => {
	streams[0]!.end()
	await deliver()
	resolvedSession = "session:moved"
	vi.advanceTimersByTime(1000)
	await deliver()
	expect(streams).toHaveLength(2)
	await monitor.read("block:child")
	streams[1]!.emit(closed("block:child", "session:test"))
	await deliver()
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: true })
	streams[1]!.emit(closed("block:child", "session:moved"))
	await deliver()
	expect(await monitor.read("block:child")).toEqual({ exists: false, alive: false })
})

test("a failed session lookup retries without subscribing to any other session", async () => {
	lookupFailure = true
	await monitor.start(() => changed++)
	expect(streams).toHaveLength(1)
	expect(await monitor.read("block:child")).toEqual({ exists: true, alive: true })
	lookupFailure = false
	vi.advanceTimersByTime(1000)
	await deliver()
	expect(streams).toHaveLength(2)
})

test("stopping during the session lookup cannot open a late subscription", async () => {
	let release!: () => void
	waitForLookup = new Promise<void>((resolve) => {
		release = resolve
	})
	const starting = monitor.start(() => changed++)
	monitor.stop()
	release()
	await starting
	expect(streams).toHaveLength(1)
	expect(streams[0]!.stopped).toBe(true)
})

test("without REX_BLOCK it never subscribes, even with an inherited REX_SESSION", async () => {
	Reflect.deleteProperty(process.env, "REX_BLOCK")
	process.env.REX_SESSION = "session:stale"
	await monitor.start(() => changed++)
	expect(streams).toHaveLength(1)
	expect(streams[0]!.stopped).toBe(true)
})

test("a cached observation still honors cancellation", async () => {
	await connected()
	await monitor.read("block:child")
	const controller = new AbortController()
	controller.abort()
	await expect(monitor.read("block:child", controller.signal)).rejects.toThrow()
})
