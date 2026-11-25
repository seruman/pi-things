// A typed client for the Rex CLI. Methods and events come from generated.ts; run
// `bun run sync:rex` to refresh them from the running Rex server.

import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { z } from "zod/v4"
import {
	type BlockEvent,
	type BlockMethods,
	type Json,
	type Methods,
	type ServerEvent,
	type SessionEvent,
	blockMethods,
	json,
	methodResults,
	parseBlockEvent,
	parseServerEvent,
	parseSessionEvent,
} from "./generated"

/** Runs a command to completion, as Pi's `pi.exec` does. */
export interface Host {
	exec(
		command: string,
		args: string[],
		options?: { signal?: AbortSignal },
	): Promise<{ stdout: string; stderr: string; code: number }>
}

/** An event this client's snapshot of the Rex API does not describe, exactly as Rex sent it. */
interface UnknownEvent {
	type: "unknown"
	payload: Json
}

export type RexEvent =
	| ServerEvent
	| { type: "session_event"; payload: { session_id: string; event: RexSessionEvent } }
	| UnknownEvent

type RexSessionEvent = SessionEvent | { type: "block_event"; payload: BlockEvent } | UnknownEvent

/** A failed Rex command. `code` is Rex's error code, such as not_found, when Rex reported one. */
export class RexError extends Error {
	readonly code: string | undefined
	readonly status: number | undefined

	constructor(message: string, code?: string, status?: number) {
		super(message)
		this.name = "RexError"
		this.code = code
		this.status = status
	}
}

// The CLI prints API failures as `... (status=404 code=not_found)`, and targets it can't
// resolve, such as `rex block call -b`'s block, as `... target "block:..." not found`.
function failure(stderr: string, stdout: string, fallback: string): RexError {
	const message = stderr.trim() || stdout.trim() || fallback
	const api = /\(status=(\d+) code=([a-z_]+)\)/.exec(message)

	if (api) return new RexError(message, api[2], Number(api[1]))

	return new RexError(message, / target "[^"]+" not found$/.test(message) ? "not_found" : undefined)
}

const envelope = z.object({ type: z.string(), payload: json.optional() })

const sessionEnvelope = z.object({ session_id: z.string(), event: envelope })

const blockEnvelope = z.object({
	block_id: z.string(),
	creator_name: z.string().optional(),
	name: z.string(),
	payload: json.optional(),
})

function parseEvent(raw: Json): RexEvent {
	const event = envelope.parse(raw)

	if (event.type !== "session_event") {
		return parseServerEvent(event.type, event.payload) ?? { type: "unknown", payload: raw }
	}

	const { session_id, event: inner } = sessionEnvelope.parse(event.payload)
	const unknown: UnknownEvent = { type: "unknown", payload: inner }
	let parsed: RexSessionEvent | undefined

	if (inner.type === "block_event") {
		const block = blockEnvelope.parse(inner.payload)
		const known = parseBlockEvent(block.block_id, block.creator_name, block.name, block.payload)
		parsed = known && { type: "block_event", payload: known }
	} else {
		parsed = parseSessionEvent(inner.type, inner.payload)
	}

	return { type: "session_event", payload: { session_id, event: parsed ?? unknown } }
}

interface EventOptions {
	/** Follow one session, including its blocks' events. */
	session?: string
	/** Follow every server event, including clients joining and leaving. */
	all?: boolean
	signal?: AbortSignal
}

export interface Rex {
	/** Calls a server method. Session methods name their session in `session_id`. */
	call<M extends keyof Methods>(
		method: M,
		args: Methods[M]["args"],
		signal?: AbortSignal,
	): Promise<Methods[M]["result"]>
	/** Calls a block's method with `rex block call`, which finds the block in `session`, else in
	 * REX_SESSION, else in any session. */
	callBlock<M extends keyof BlockMethods>(
		method: M,
		target: { block_id: string; session?: string; args: BlockMethods[M]["args"] },
		signal?: AbortSignal,
	): Promise<BlockMethods[M]["result"]>
	/** Streams `rex events` until the signal aborts, the consumer stops, or Rex ends the stream. */
	events(options?: EventOptions): AsyncIterable<RexEvent>
	/** Looks up the session a block is in now. Blocks can move between sessions, so ask Rex each time. */
	blockSession(block: string, signal?: AbortSignal): Promise<string>
	/** Waits with `rex wait` and resolves with its exit status: a terminal's child exit status, else 0. */
	wait(target: string, options?: { session?: string; signal?: AbortSignal }): Promise<number>
}

export function createRex(host: Host): Rex {
	const run = async (args: string[], signal: AbortSignal | undefined) => {
		const result = await host.exec("rex", args, signal ? { signal } : {})

		if (result.code !== 0) throw failure(result.stderr, result.stdout, `rex ${args.slice(0, 3).join(" ")} failed`)

		return result.stdout
	}

	return {
		async call(method, args, signal) {
			const stdout = await run(["api", "call", method, JSON.stringify(args)], signal)

			return methodResults[method].parse(JSON.parse(stdout))
		},

		async callBlock(method, target, signal) {
			const { method: name, result } = blockMethods[method]
			const session = target.session ? ["-s", target.session] : []
			const args = ["block", "call", "-b", target.block_id, ...session, name, JSON.stringify(target.args)]

			return result.parse(JSON.parse(await run(args, signal)))
		},

		async blockSession(block, signal) {
			signal?.throwIfAborted()

			if (!/^block:\S+$/.test(block)) throw new Error("REX_BLOCK must be a full Rex block ID")
			const stdout = await run(["block", "inspect", block, "--json"], signal)
			signal?.throwIfAborted()

			return z
				.object({ session_id: z.string().regex(/^session:\S+$/), block: z.object({ block_id: z.literal(block) }) })
				.parse(JSON.parse(stdout)).session_id
		},

		events(options = {}) {
			return streamEvents(options)
		},

		async wait(target, options = {}) {
			const args = ["wait", "--json", ...(options.session ? ["-s", options.session] : []), target]
			const result = await host.exec("rex", args, options.signal ? { signal: options.signal } : {})

			// The payload that ended the wait marks a finished wait; its exit status is the child's.
			if (!result.stdout.trim()) throw failure(result.stderr, result.stdout, `rex wait ${target} failed`)

			return result.code
		},
	}
}

// Pi's exec collects output until the command exits, so the endless `rex events` stream runs here.
async function* streamEvents(options: EventOptions): AsyncGenerator<RexEvent> {
	const args = ["events", "--json"]

	if (options.session) args.push("-s", options.session)

	if (options.all) args.push("--all")
	options.signal?.throwIfAborted()
	const child = spawn("rex", args, { stdio: ["ignore", "pipe", "pipe"] })
	let stderr = ""
	child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk))
	const abort = () => child.kill()
	options.signal?.addEventListener("abort", abort, { once: true })

	const exited = new Promise<{ code: number | null; error?: Error }>((resolve) => {
		child.once("error", (error) => resolve({ code: null, error }))
		child.once("close", (code) => resolve({ code }))
	})

	try {
		for await (const line of createInterface({ input: child.stdout })) {
			const raw: Json = JSON.parse(line)
			yield parseEvent(raw)
		}

		const { code, error } = await exited
		options.signal?.throwIfAborted()

		if (error) throw error

		if (code !== 0) throw failure(stderr, "", `rex events exited with status ${code}`)
	} finally {
		options.signal?.removeEventListener("abort", abort)
		child.kill()
		await exited
	}
}
