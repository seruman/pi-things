import { afterEach, beforeEach, expect, test } from "bun:test"
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Host, type RexEvent, RexError, createRex } from "./client"

let directory: string

let savedPath: string | undefined

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), "rex-client-"))
	savedPath = process.env.PATH
	process.env.PATH = `${directory}:${savedPath}`
})

afterEach(() => {
	process.env.PATH = savedPath
	rmSync(directory, { recursive: true, force: true })
})

// A `rex` on PATH that records its arguments and runs `body`.
function fakeRex(body: string): void {
	const file = join(directory, "rex")
	writeFileSync(file, `#!/bin/sh\necho "$@" > "${join(directory, "args")}"\n${body}\n`)
	chmodSync(file, 0o755)
}

function recordedArgs(): string {
	return readFileSync(join(directory, "args"), "utf8").trim()
}

function host(result: { stdout?: string; stderr?: string; code?: number }) {
	const calls: string[][] = []

	const exec: Host["exec"] = async (command, args) => {
		calls.push([command, ...args])

		return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", code: result.code ?? 0 }
	}

	return { calls, rex: createRex({ exec }) }
}

test("call runs the method through rex api call and parses its result", async () => {
	const { calls, rex } = host({ stdout: JSON.stringify({ block_id: "block:a", revision: 3, added: "later" }) })

	expect(await rex.call("block.close", { session_id: "session:s", block_id: "block:a" })).toEqual({
		block_id: "block:a",
		revision: 3,
	})
	expect(calls).toEqual([["rex", "api", "call", "block.close", '{"session_id":"session:s","block_id":"block:a"}']])
})

test("call rejects a result that breaks the method's schema", async () => {
	const { rex } = host({ stdout: JSON.stringify({ block_id: "block:a" }) })

	await expect(rex.call("block.close", { session_id: "session:s", block_id: "block:a" })).rejects.toThrow("revision")
})

test("a failed call carries Rex's error code and status", async () => {
	const stderr = 'Error: stream response "control-3" failed: block not found: block:a (status=404 code=not_found)\n'
	const { rex } = host({ code: 3, stderr })

	const error = await rex.call("block.close", { session_id: "session:s", block_id: "block:a" }).catch((e) => e)

	expect(error).toBeInstanceOf(RexError)
	expect(error).toMatchObject({ code: "not_found", status: 404, message: stderr.trim() })
})

test("a failure without a Rex error code still says what failed", async () => {
	const { rex } = host({ code: 1, stderr: "Error: no server\n" })

	const error = await rex.call("server.status", {}).catch((e) => e)

	expect(error).toMatchObject({ code: undefined, status: undefined, message: "Error: no server" })
})

test("callBlock runs rex block call with the method's short name and parses its result", async () => {
	const { calls, rex } = host({ stdout: JSON.stringify({ last_exit: null, child: null }) })

	expect(await rex.callBlock("com.superlogical.terminal.process", { block_id: "block:a", args: {} })).toEqual({
		last_exit: null,
		child: null,
	})
	expect(
		await rex.callBlock("com.superlogical.terminal.process", { block_id: "block:a", session: "session:s", args: {} }),
	).toEqual({ last_exit: null, child: null })
	expect(calls).toEqual([
		["rex", "block", "call", "-b", "block:a", "process", "{}"],
		["rex", "block", "call", "-b", "block:a", "-s", "session:s", "process", "{}"],
	])
})

test("a block the CLI can't find fails as not_found", async () => {
	const { rex } = host({ code: 3, stderr: 'Error: block target "block:a" not found\n' })

	const error = await rex
		.callBlock("com.superlogical.terminal.process", { block_id: "block:a", args: {} })
		.catch((e) => e)

	expect(error).toBeInstanceOf(RexError)
	expect(error).toMatchObject({ code: "not_found", status: undefined })
})

test("blockSession resolves the session by inspecting the block", async () => {
	const { calls, rex } = host({
		stdout: JSON.stringify({ session_id: "session:actual", block: { block_id: "block:parent" } }),
	})

	expect(await rex.blockSession("block:parent")).toBe("session:actual")
	expect(calls).toEqual([["rex", "block", "inspect", "block:parent", "--json"]])
})

test.each(["", "block:", "block: ", "parent", "session:parent"])(
	"blockSession refuses an invalid block: %j",
	async (block) => {
		const { calls, rex } = host({})

		await expect(rex.blockSession(block)).rejects.toThrow("full Rex block ID")
		expect(calls).toEqual([])
	},
)

test.each([
	{},
	{ session_id: null, block: { block_id: "block:parent" } },
	{ session_id: "session:", block: { block_id: "block:parent" } },
	{ session_id: "block:parent", block: { block_id: "block:parent" } },
	{ session_id: "session:actual", block: { block_id: "block:other" } },
])("blockSession refuses missing or mismatched location data: %j", async (response) => {
	await expect(host({ stdout: JSON.stringify(response) }).rex.blockSession("block:parent")).rejects.toThrow()
})

test("blockSession fails with the lookup error instead of guessing a session", async () => {
	const error = await host({ code: 3, stderr: 'Error: block target "block:parent" not found\n' })
		.rex.blockSession("block:parent")
		.catch((e) => e)

	expect(error).toMatchObject({ code: "not_found" })
})

test("blockSession honors cancellation before and during the lookup", async () => {
	const controller = new AbortController()
	let lookups = 0

	const rex = createRex({
		exec: async () => {
			lookups++
			controller.abort()

			return {
				code: 0,
				stderr: "",
				stdout: JSON.stringify({ session_id: "session:a", block: { block_id: "block:b" } }),
			}
		},
	})

	await expect(rex.blockSession("block:b", controller.signal)).rejects.toThrow()
	await expect(rex.blockSession("block:b", controller.signal)).rejects.toThrow()
	expect(lookups).toBe(1)
})

test("wait resolves with the exit status once rex wait reports what ended it", async () => {
	const { calls, rex } = host({ code: 127, stdout: '{"exit_code":127}\n' })

	expect(await rex.wait("block:a", { session: "session:s" })).toBe(127)
	expect(calls).toEqual([["rex", "wait", "--json", "-s", "session:s", "block:a"]])
})

test("wait rejects when rex wait could not watch the target", async () => {
	const { rex } = host({ code: 3, stderr: 'Error: block or window target "block:a" not found\n' })

	await expect(rex.wait("block:a")).rejects.toThrow('target "block:a" not found')
})

async function collect(events: AsyncIterable<RexEvent>): Promise<RexEvent[]> {
	const seen: RexEvent[] = []

	for await (const event of events) seen.push(event)

	return seen
}

test("events yields typed events and reports undescribed ones with what Rex sent", async () => {
	const lines = [
		{ type: "session_destroyed", payload: { session_id: "session:s" } },
		{
			type: "session_event",
			payload: { session_id: "session:s", event: { type: "block_closed", payload: { block_id: "block:a" } } },
		},
		{
			type: "session_event",
			payload: {
				session_id: "session:s",
				event: {
					type: "block_event",
					payload: {
						block_id: "block:a",
						creator_name: "com.superlogical.terminal",
						name: "child_exited",
						payload: { exit_code: 2 },
					},
				},
			},
		},
		{ type: "brand_new", payload: { x: 1 } },
		{
			type: "session_event",
			payload: { session_id: "session:s", event: { type: "layer_wobbled", payload: { y: 2 } } },
		},
		{
			type: "session_event",
			payload: {
				session_id: "session:s",
				event: {
					type: "block_event",
					payload: { block_id: "block:a", creator_name: "com.example.new", name: "pinged" },
				},
			},
		},
	]

	fakeRex(`cat <<'EOF'\n${lines.map((line) => JSON.stringify(line)).join("\n")}\nEOF`)

	expect(await collect(host({}).rex.events({ session: "session:s" }))).toEqual([
		{ type: "session_destroyed", payload: { session_id: "session:s" } },
		{
			type: "session_event",
			payload: { session_id: "session:s", event: { type: "block_closed", payload: { block_id: "block:a" } } },
		},
		{
			type: "session_event",
			payload: {
				session_id: "session:s",
				event: {
					type: "block_event",
					payload: {
						block_id: "block:a",
						creator_name: "com.superlogical.terminal",
						name: "child_exited",
						payload: { exit_code: 2 },
					},
				},
			},
		},
		{ type: "unknown", payload: { type: "brand_new", payload: { x: 1 } } },
		{
			type: "session_event",
			payload: {
				session_id: "session:s",
				event: { type: "unknown", payload: { type: "layer_wobbled", payload: { y: 2 } } },
			},
		},
		{
			type: "session_event",
			payload: {
				session_id: "session:s",
				event: {
					type: "unknown",
					payload: {
						type: "block_event",
						payload: { block_id: "block:a", creator_name: "com.example.new", name: "pinged" },
					},
				},
			},
		},
	])
	expect(recordedArgs()).toBe("events --json -s session:s")
})

test("events fails with Rex's error when the stream ends with a failure", async () => {
	fakeRex(`echo 'Error: session "session:s" not found (status=404 code=session_not_found)' >&2\nexit 3`)

	const error = await collect(host({}).rex.events({ session: "session:s", all: true })).catch((e) => e)

	expect(error).toBeInstanceOf(RexError)
	expect(error).toMatchObject({ code: "session_not_found", status: 404 })
	expect(recordedArgs()).toBe("events --json -s session:s --all")
})

test("events fails on output that is not a Rex event", async () => {
	fakeRex("echo 'not json'")

	await expect(collect(host({}).rex.events())).rejects.toThrow(SyntaxError)
})

test("events ends quietly when Rex closes the stream", async () => {
	fakeRex("exit 0")

	expect(await collect(host({}).rex.events())).toEqual([])
	expect(recordedArgs()).toBe("events --json")
})

test("aborting stops rex events and rejects the iteration", async () => {
	const pid = join(directory, "pid")
	fakeRex(`echo $$ > "${pid}"\necho '{"type":"session_destroyed","payload":{"session_id":"session:s"}}'\nexec sleep 30`)
	const controller = new AbortController()
	const seen: RexEvent[] = []

	const iteration = (async () => {
		for await (const event of host({}).rex.events({ signal: controller.signal })) {
			seen.push(event)
			controller.abort()
		}
	})()

	await expect(iteration).rejects.toThrow()
	expect(seen).toEqual([{ type: "session_destroyed", payload: { session_id: "session:s" } }])
	expect(() => process.kill(Number(readFileSync(pid, "utf8")), 0)).toThrow()
})

test("stopping iteration early stops rex events", async () => {
	const pid = join(directory, "pid")
	fakeRex(`echo $$ > "${pid}"\necho '{"type":"session_destroyed","payload":{"session_id":"session:s"}}'\nexec sleep 30`)

	for await (const _event of host({}).rex.events()) break

	expect(() => process.kill(Number(readFileSync(pid, "utf8")), 0)).toThrow()
})
