import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { getCurrentSystemPrompt } from "@earendil-works/pi-ai"
import { loadSkills, parseFrontmatter } from "@earendil-works/pi-coding-agent"
import manifest from "../../package.json"
import poteto from "./index"
import { sdk, testDirectory } from "../session-messages/fixtures/sdk"

const pstackDir = resolve("extensions/poteto/vendor/pstack")

const autoInvocable = ["blast-radius", "deslop", "how", "typescript-best-practices", "unslop"]

async function harness() {
	return sdk({
		extension: poteto,
		defaultPrompt: true,
		selection: { noTools: undefined, tools: ["read"] },
	})
}

test("the package registers the extension without also statically discovering its vendor skills", () => {
	const root = testDirectory()

	const { skills } = loadSkills({
		cwd: root,
		agentDir: root,
		skillPaths: manifest.pi.skills.map((path) => resolve(path)),
		includeDefaults: false,
	})

	expect(manifest.pi.extensions).toContain("./extensions/poteto/index.ts")
	expect(skills.some((skill) => skill.filePath.startsWith(pstackDir))).toBe(false)
})

test("registers the skill pack at startup and after reload, without a toggle command", async () => {
	const h = await harness()

	for (let pass = 0; pass < 2; pass++) {
		const skills = h.session.resourceLoader.getSkills().skills
		expect(skills.map((skill) => skill.name)).toContain("poteto-mode")
		expect(skills.map((skill) => skill.name)).toContain("swarm")
		expect(new Set(skills.map((skill) => skill.name)).size).toBe(skills.length)
		expect(skills.flatMap((skill) => (skill.disableModelInvocation ? [] : [skill.name])).sort()).toEqual(autoInvocable)
		expect(h.session.extensionRunner.getCommand("poteto")).toBeUndefined()

		if (pass === 0) await h.session.reload()
	}

	expect(h.errors).toEqual([])
})

test("advertises only auto-invocable skills without injecting mode instructions or persisting state", async () => {
	const h = await harness()
	const adapter = readFileSync(`${pstackDir}/ADAPTER.md`, "utf8").trim()
	const body = parseFrontmatter(readFileSync(`${pstackDir}/skills/poteto-mode/SKILL.md`, "utf8")).body.trim()

	for (let task = 0; task < 2; task++) {
		h.steps.push({})
		await h.session.prompt("A test task")
		const request = h.requests.at(-1)

		if (!request) throw new Error("Expected a provider request")
		const prompt = getCurrentSystemPrompt(request.messages)

		for (const name of autoInvocable) expect(prompt).toContain(`${pstackDir}/skills/${name}/SKILL.md`)
		expect(prompt).not.toContain(`${pstackDir}/skills/poteto-mode/SKILL.md`)
		expect(prompt).not.toContain("<poteto-mode>")
		expect(prompt).not.toContain(adapter)
		expect(prompt).not.toContain(body)
	}

	expect(
		h.session.sessionManager
			.getEntries()
			.some((entry) => entry.type === "custom" && entry.customType === "poteto-mode"),
	).toBe(false)
	expect(h.errors).toEqual([])
})

test("manual skill invocation uses native expansion without restarting other extensions", async () => {
	let instances = 0
	let starts = 0
	let shutdowns = 0
	let remembered: string | undefined

	const h = await sdk({
		extension: poteto,
		extensions: [
			(pi) => {
				instances++
				let value = "unset"
				pi.on("session_start", () => {
					starts++
				})
				pi.on("session_shutdown", () => {
					shutdowns++
				})
				pi.registerCommand("remember", {
					handler: async () => {
						value = "agent-session-handle"
					},
				})
				pi.on("before_agent_start", () => {
					remembered = value
				})
			},
		],
	})

	await h.session.prompt("/remember")
	h.steps.push({})
	await h.session.prompt("/skill:how explain this code")
	const body = parseFrontmatter(readFileSync(`${pstackDir}/skills/how/SKILL.md`, "utf8")).body.trim()
	expect(JSON.stringify(h.requests[0]?.messages)).toContain(JSON.stringify(body).slice(1, -1))
	expect(remembered).toBe("agent-session-handle")
	expect(instances).toBe(1)
	expect(starts).toBe(1)
	expect(shutdowns).toBe(0)
	expect(h.errors).toEqual([])
})
