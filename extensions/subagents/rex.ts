import { type Rex, RexError } from "../lib/rex/client"
import type { RunMetadata } from "./runs"

export const runStates = ["starting", "busy", "idle", "exited", "error", "suspended", "stopped", "unknown"] as const

export type RunState = (typeof runStates)[number]

export type ProcessReader = (blockId: string, signal?: AbortSignal) => ReturnType<typeof readProcess>

// The bridge owns lifecycle state. Rex only tells us whether its process still exists.
export async function effectiveRunState(
	rex: Rex,
	run: Pick<RunMetadata, "blockId" | "suspended" | "stoppedAt" | "state">,
	signal?: AbortSignal,
	inspect: ProcessReader = (blockId, signal) => readProcess(rex, blockId, signal),
): Promise<RunState> {
	if (run.stoppedAt) return "stopped"

	if (run.state === "error") return "error"

	if (run.suspended) return "suspended"

	if (run.state === "exited") return "exited"
	const { alive } = await inspect(run.blockId, signal)

	return alive ? (run.state ?? "starting") : "exited"
}

// Rex no longer sets REX_SESSION, and a pane can move between sessions: ask Rex where Pi's pane is.
function session(rex: Rex, signal?: AbortSignal): Promise<string> {
	const block = process.env.REX_BLOCK?.trim()

	if (!block) throw new Error("REX_BLOCK is required")

	return rex.blockSession(block, signal)
}

export async function newBlock(
	rex: Rex,
	cwd: string,
	name: string,
	command: string[],
	signal?: AbortSignal,
): Promise<string> {
	const parentBlock = process.env.REX_BLOCK?.trim()

	if (!parentBlock) throw new Error("REX_BLOCK is required to place subagents in Pi's window")
	const session_id = await rex.blockSession(parentBlock, signal)
	const { window } = await placement(rex, session_id, parentBlock, signal)

	const created = await rex.call(
		"session.new_layer",
		{
			session_id,
			window_id: window.window_id,
			bounds: [0.1, 0.1, 0.8, 0.8],
			focus: false,
			layout: {
				block: {
					flavor: "com.superlogical.terminal.shell",
					label: `subagent ${name}`,
					options: { cwd, command },
				},
			},
		},
		signal,
	)

	const blockId = created.block_ids?.[0]

	if (!blockId) throw new Error("Rex created no subagent block")

	try {
		await rex.call("session.set_layer_state", { session_id, layer_id: created.layer_id, state: "minimized" }, signal)
	} catch (error) {
		// Creation succeeded: don't orphan a running child if minimizing fails or is cancelled.
		try {
			await rex.call("block.close", { session_id, block_id: blockId })
		} catch (cleanupError) {
			throw new AggregateError([error, cleanupError], `Could not minimize or close subagent block ${blockId}`)
		}

		throw error
	}

	return blockId
}

async function placement(rex: Rex, session_id: string, blockId: string, signal?: AbortSignal) {
	const view = await rex.call("session.view", { session_id }, signal)

	for (const window of view.windows ?? []) {
		for (const layer of window.layers ?? []) {
			if (layer.blocks?.some((block) => block.block_id === blockId)) return { window, layer }
		}
	}

	throw new Error(`Rex block ${blockId} is not placed in a window`)
}

export async function showBlock(rex: Rex, blockId: string): Promise<void> {
	const session_id = await session(rex)
	// Resolve the current layer: the user may have moved or docked the terminal.
	const { layer } = await placement(rex, session_id, blockId)

	if (layer.kind === "floating") {
		await rex.call("session.set_layer_state", {
			session_id,
			layer_id: layer.layer_id,
			state: "normal",
			focus: true,
		})
	}

	await rex.call("session.focus_block", { session_id, block_id: blockId })
}

export async function setBlockName(rex: Rex, blockId: string, name: string, signal?: AbortSignal): Promise<void> {
	await rex.call(
		"session.set_block_label",
		{ session_id: await session(rex, signal), block_id: blockId, label: `subagent ${name}` },
		signal,
	)
}

export async function closeBlock(rex: Rex, blockId: string, signal?: AbortSignal): Promise<void> {
	await rex.call("block.close", { session_id: await session(rex, signal), block_id: blockId }, signal)
}

export async function readProcess(
	rex: Rex,
	blockId: string,
	signal?: AbortSignal,
): Promise<{ exists: boolean; alive: boolean }> {
	try {
		const info = await rex.callBlock("com.superlogical.terminal.process", { block_id: blockId, args: {} }, signal)

		return { exists: true, alive: info.last_exit === null }
	} catch (error) {
		if (error instanceof RexError && error.code === "not_found") return { exists: false, alive: false }
		throw error
	}
}
