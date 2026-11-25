import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test"
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import {
	buildPiStartupInput,
	isRexSession,
	launchTerminalSplit,
	parseSplitForkArgs,
	resolveAppName,
	resolvePiInvocation,
} from "./split-fork.ts"
import {
	buildHandoffRequest,
	consumeHandoffManifestFile,
	createHandoffManifestFile,
	formatGitSnapshot,
} from "./split-handoff.ts"

const temporaryDirectories: string[] = []

afterEach(async () => {
	await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

async function createRawManifest(raw: string): Promise<{ directory: string; manifestFile: string }> {
	const directory = await mkdtemp(path.join(tmpdir(), "pi-split-handoff-"))
	temporaryDirectories.push(directory)
	const manifestFile = path.join(directory, "manifest.json")
	await writeFile(manifestFile, raw, { mode: 0o600 })

	return { directory, manifestFile }
}

describe("handoff request", () => {
	test("keeps the goal, conversation, and repository evidence in distinct sections", () => {
		const request = buildHandoffRequest("User: investigate auth", "implement the verified fix", {
			branch: "feature/auth",
			head: "abc123",
			status: " M src/auth.ts",
			diffStat: "src/auth.ts | 2 +-",
			stagedDiffStat: "src/config.ts | 1 +",
		})

		expect(request).toContain("<conversation_history>\nUser: investigate auth\n</conversation_history>")
		expect(request).toContain("Branch: feature/auth")
		expect(request).toContain("HEAD: abc123")
		expect(request).toContain("Unstaged diff stat:\nsrc/auth.ts | 2 +-")
		expect(request).toContain("Staged diff stat:\nsrc/config.ts | 1 +")
		expect(request).toContain("<next_goal>\nimplement the verified fix\n</next_goal>")
	})

	test("describes an empty status without inventing repository facts", () => {
		expect(formatGitSnapshot({})).toBe("Working tree: clean or unavailable")
	})
})

describe("command arguments", () => {
	test("parses a split direction and rejects an invalid one", () => {
		expect(parseSplitForkArgs("-d down continue the investigation")).toEqual({
			direction: "down",
			prompt: "continue the investigation",
		})
		expect(() => parseSplitForkArgs("-d sideways continue")).toThrow("Invalid direction")
	})
})

describe("Rex split launcher", () => {
	const envKeys = ["REX_SERVER", "REX_BLOCK", "REX_SESSION"] as const
	let originalEnv: (string | undefined)[]

	beforeEach(() => {
		originalEnv = envKeys.map((key) => process.env[key])
		process.env.REX_SERVER = "unix:///tmp/rex.sock"
		process.env.REX_BLOCK = "block:source"
		process.env.REX_SESSION = "session:stale"
	})

	afterEach(() => {
		for (const [index, key] of envKeys.entries()) {
			const value = originalEnv[index]

			if (value === undefined) Reflect.deleteProperty(process.env, key)
			else process.env[key] = value
		}
	})

	test("requires a nonblank Rex server and block", () => {
		expect(isRexSession()).toBe(true)
		process.env.REX_BLOCK = " "
		expect(isRexSession()).toBe(false)
		process.env.REX_BLOCK = "block:source"
		Reflect.deleteProperty(process.env, "REX_SERVER")
		expect(isRexSession()).toBe(false)
	})

	test.each([
		["right", "horizontal", "after"],
		["left", "horizontal", "before"],
		["up", "vertical", "before"],
		["down", "vertical", "after"],
	] as const)("launches %s as a %s split %s the block", async (direction, rexDirection, side) => {
		const exec = mock(async (_command: string, args: string[]) => ({
			code: 0,
			stdout: JSON.stringify(
				args[0] === "block"
					? { session_id: "session:source", block: { block_id: "block:source" } }
					: { anchor_id: "block:source", block_ids: ["block:new"], split_ids: ["split:a"], revision: 4 },
			),
			stderr: "",
			killed: false,
			truncated: false,
		}))

		const startupInput = "'pi' '--session' '/tmp/a b.jsonl' 'literal $(whoami)'\n"

		const result = await launchTerminalSplit({ exec }, { cwd: "/tmp/project with spaces" }, startupInput, direction)

		expect(result).toEqual({ ok: true, terminalName: "Rex" })
		expect(exec).toHaveBeenCalledTimes(2)
		expect(exec.mock.calls[0]).toEqual(["rex", ["block", "inspect", "block:source", "--json"], {}])
		const [command, args] = exec.mock.calls[1]!
		expect([command, ...args.slice(0, 3)]).toEqual(["rex", "api", "call", "session.new_split"])
		expect(JSON.parse(args[3]!)).toEqual({
			session_id: "session:source",
			anchor_id: "block:source",
			direction: rexDirection,
			side,
			focus: true,
			layout: {
				block: {
					flavor: "com.superlogical.terminal.shell",
					options: { cwd: "/tmp/project with spaces", command: ["sh", "-c", startupInput] },
				},
			},
		})
	})

	test("reports a failed session lookup without splitting", async () => {
		const exec = mock(async () => ({
			code: 3,
			stdout: "",
			stderr: 'Error: block target "block:source" not found\n',
			killed: false,
			truncated: false,
		}))

		expect(await launchTerminalSplit({ exec }, { cwd: "/tmp" }, "'pi'\n", "right")).toEqual({
			ok: false,
			terminalName: "Rex",
			reason: 'Error: block target "block:source" not found',
		})
		expect(exec).toHaveBeenCalledTimes(1)
	})

	test.each([
		[" server unavailable\n", "", "server unavailable"],
		["", " failed\n", "failed"],
		["", "", "rex api call session.new_split failed"],
	])("reports Rex errors without falling back to another terminal", async (stderr, stdout, reason) => {
		const exec = mock(async (_command: string, args: string[]) =>
			args[0] === "block"
				? {
						code: 0,
						stdout: JSON.stringify({ session_id: "session:source", block: { block_id: "block:source" } }),
						stderr: "",
						killed: false,
						truncated: false,
					}
				: { code: 1, stdout, stderr, killed: false, truncated: false },
		)

		expect(await launchTerminalSplit({ exec }, { cwd: "/tmp" }, "'pi'\n", "right")).toEqual({
			ok: false,
			terminalName: "Rex",
			reason,
		})
		expect(exec).toHaveBeenCalledTimes(2)
	})
})

describe("Pi child startup", () => {
	test("does not pass Bun's virtual script path to a standalone Pi executable", () => {
		expect(resolvePiInvocation("/nix/store/example/bin/pi", "/$bunfs/root/pi", true)).toEqual([
			"/nix/store/example/bin/pi",
		])
	})

	test.each(["/usr/bin/node", "/usr/bin/bun"])("reuses %s and the current Pi script", (runtime) => {
		expect(resolvePiInvocation(runtime, "/opt/pi/cli.js", true)).toEqual([runtime, "/opt/pi/cli.js"])
	})

	test("falls back to pi only when the generic runtime has no usable script", () => {
		expect(resolvePiInvocation("/usr/bin/node", undefined, false)).toEqual(["pi"])
		expect(resolvePiInvocation("/usr/bin/bun", "/missing/cli.js", false)).toEqual(["pi"])
	})

	test("spawns a rebranded Pi by name so the new pane goes through its wrapper", () => {
		expect(resolvePiInvocation("/nix/store/example/lib/pi/pi", "/$bunfs/root/pi", true, "piw")).toEqual(["piw"])
	})

	test("reads the app name from the package directory, defaulting to pi", async () => {
		const directory = await mkdtemp(path.join(tmpdir(), "pi-app-name-"))
		temporaryDirectories.push(directory)

		expect(resolveAppName(directory)).toBe("pi")

		await writeFile(path.join(directory, "package.json"), JSON.stringify({ piConfig: { configDir: ".pi" } }))
		expect(resolveAppName(directory)).toBe("pi")

		await writeFile(path.join(directory, "package.json"), JSON.stringify({ piConfig: { name: "piw" } }))
		expect(resolveAppName(directory)).toBe("piw")

		await writeFile(path.join(directory, "package.json"), "not json")
		expect(resolveAppName(directory)).toBe("pi")
	})

	test("keeps handoff text out of argv", async () => {
		const handoff = "Sensitive-looking shell text: $(touch /tmp/should-not-run) `whoami`"

		const manifestFile = await createHandoffManifestFile({
			goal: "continue safely",
			handoff,
			parentSession: "/tmp/source.jsonl",
		})

		const directory = path.dirname(manifestFile)
		temporaryDirectories.push(directory)

		expect((await stat(manifestFile)).mode & 0o777).toBe(0o600)
		const startupInput = buildPiStartupInput(undefined, `/split-handoff --receive ${manifestFile}`)
		expect(startupInput).toContain(manifestFile)
		expect(startupInput).not.toContain("'-e'")
		expect(startupInput).not.toContain(handoff)
		expect(startupInput).not.toContain("/$bunfs/root/pi")
		expect(startupInput).not.toContain(" '--' ")

		const manifest = await consumeHandoffManifestFile(manifestFile)
		expect(manifest.handoff).toBe(handoff)
		expect((await stat(manifestFile)).isFile()).toBe(true)
	})

	test("accepts a manifest beneath a wrapped temp directory", async () => {
		const wrapper = await mkdtemp(path.join(tmpdir(), "nix-shell."))
		temporaryDirectories.push(wrapper)
		const directory = await mkdtemp(path.join(wrapper, "pi-split-handoff-"))
		const manifestFile = path.join(directory, "manifest.json")
		await writeFile(
			manifestFile,
			JSON.stringify({ version: 1, goal: "continue", handoff: "handoff", parentSession: "/tmp/source.jsonl" }),
			{ mode: 0o600 },
		)

		expect(await consumeHandoffManifestFile(manifestFile)).toEqual({
			version: 1,
			goal: "continue",
			handoff: "handoff",
			parentSession: "/tmp/source.jsonl",
		})
		expect((await stat(manifestFile)).isFile()).toBe(true)
	})

	test("rejects an invalid manifest and leaves it for cleanup", async () => {
		const { manifestFile } = await createRawManifest("null")

		await expect(consumeHandoffManifestFile(manifestFile)).rejects.toThrow("Invalid split-handoff manifest")
		expect((await stat(manifestFile)).isFile()).toBe(true)
	})

	test("rejects an oversized manifest and leaves it for cleanup", async () => {
		const { manifestFile } = await createRawManifest("x".repeat(1024 * 1024 + 1))

		await expect(consumeHandoffManifestFile(manifestFile)).rejects.toThrow("Split-handoff manifest is too large")
		expect((await stat(manifestFile)).isFile()).toBe(true)
	})
})
