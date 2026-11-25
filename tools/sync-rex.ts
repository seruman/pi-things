#!/usr/bin/env bun
// Generates the typed Rex client contract in extensions/lib/rex from the Rex server's own descriptions.
// `bun tools/sync-rex.ts` reads the running server into api.json, then writes generated.ts.
// `bun tools/sync-rex.ts --snapshot` only regenerates generated.ts from the committed api.json.

import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { z } from "zod"

const ROOT = join(import.meta.dir, "..")

const DEST = join(ROOT, "extensions", "lib", "rex")

const SNAPSHOT = join(DEST, "api.json")

const GENERATED = join(DEST, "generated.ts")

interface Schema {
	type?: string | string[]
	description?: string
	properties?: Record<string, Schema>
	required?: string[]
	additionalProperties?: boolean | Schema
	items?: Schema
	minItems?: number
	maxItems?: number
	enum?: string[]
	anyOf?: Schema[]
	$anchor?: string
	$ref?: string
}

const schema: z.ZodType<Schema> = z.lazy(() =>
	z
		.object({
			type: z.union([z.string(), z.array(z.string())]).optional(),
			description: z.string().optional(),
			properties: z.record(schema).optional(),
			required: z.array(z.string()).optional(),
			additionalProperties: z.union([z.boolean(), schema]).optional(),
			items: schema.optional(),
			minItems: z.number().optional(),
			maxItems: z.number().optional(),
			enum: z.array(z.string()).optional(),
			anyOf: z.array(schema).optional(),
			$anchor: z.string().optional(),
			$ref: z.string().optional(),
		})
		.passthrough(),
)

// A method without a schema takes no arguments, or returns JSON that no schema describes.
const method = z.object({
	description: z.string(),
	input_schema: schema.default({ type: "object", properties: {} }),
	output_schema: schema.default({}),
})

const snapshot = z.object({
	rex: z.object({ version: z.string(), api_revision: z.number() }),
	methods: z.array(method.extend({ name: z.string() })),
	creators: z.array(
		z.object({
			name: z.string(),
			methods: z.record(method),
			events: z.record(schema),
		}),
	),
	events: z.array(
		z.object({
			name: z.string(),
			description: z.string(),
			scope: z.enum(["server", "session"]),
			schema,
		}),
	),
})

type Snapshot = z.infer<typeof snapshot>

function rex(args: string[]): string {
	return execFileSync("rex", args, { encoding: "utf8" })
}

// The event reference exists only as Markdown in llms.txt: `- \`name\` (type[, required]): description`,
// nested two spaces per level. Anything outside that grammar fails the sync.
function eventSchema(lines: string[]): Schema {
	const root: Schema = { type: "object", properties: {}, required: [] }
	const stack: { indent: number; node: Schema }[] = [{ indent: -1, node: root }]

	for (const line of lines) {
		const match = /^( *)- `([a-z_]+)` \(([^)]+)\): (.*)$/.exec(line)

		if (!match) throw new Error(`Unexpected event field line: ${line}`)
		const [, spaces, name, spec, description] = match
		const indent = spaces!.length

		while (stack.at(-1)!.indent >= indent) stack.pop()
		const parent = stack.at(-1)!.node
		const [kind, ...flags] = spec!.split(", ")
		const field = fieldSchema(kind!)
		field.description = description
		parent.properties![name!] = field

		if (flags.includes("required")) parent.required!.push(name!)

		const container = field.items?.properties ? field.items : field

		if (container.properties) stack.push({ indent, node: container })
	}

	return root
}

function fieldSchema(kind: string): Schema {
	const nullable = kind.endsWith(" or null")
	const base = nullable ? kind.slice(0, -" or null".length) : kind
	const types = (type: string) => (nullable ? [type, "null"] : type)

	switch (base) {
		case "string":
		case "integer":
		case "boolean":
		case "number":
			return { type: types(base) }
		case "object":
			return { type: types("object"), properties: {}, required: [] }
		case "array of strings":
			return { type: types("array"), items: { type: "string" } }
		case "array of objects":
			return { type: types("array"), items: { type: "object", properties: {}, required: [] } }
		case "any":
			return {}
		default:
			throw new Error(`Unexpected event field type: ${kind}`)
	}
}

function events(llms: string): Snapshot["events"] {
	const start = llms.indexOf("\n## Event Reference\n")
	const end = llms.indexOf("\n## Method Reference\n")

	if (start < 0 || end < start) throw new Error("llms.txt has no Event Reference section")

	return llms
		.slice(start, end)
		.split("\n### ")
		.slice(1)
		.map((section) => {
			const [heading, ...body] = section.trim().split("\n")
			const name = /^`([a-z_]+)`$/.exec(heading!)?.[1]

			if (!name) throw new Error(`Unexpected event heading: ${heading}`)
			const fields = body.filter((line) => /^ *- `/.test(line))
			const description = body.find((line) => line.startsWith("Sent "))

			if (!description) throw new Error(`Event ${name} has no description`)

			return {
				name,
				description,
				scope: description.includes("This is a session event.") ? "session" : "server",
				schema: eventSchema(fields),
			}
		})
}

async function sync(): Promise<Snapshot> {
	const help = z
		.object({ methods: z.array(method.extend({ name: z.string() }).passthrough()) })
		.parse(JSON.parse(rex(["api", "list", "--json"])))

	const creators = z
		.object({
			creators: z.array(
				z.object({
					name: z.string(),
					api: z.object({ methods: z.record(method.passthrough()), events: z.record(schema).optional() }),
				}),
			),
		})
		.parse(JSON.parse(rex(["api", "call", "block_creator.list"])))

	const version = z
		.object({ rex_version: z.string(), api_revision: z.number() })
		.parse(JSON.parse(rex(["api", "call", "server.version"])))

	const endpoint = z.object({ endpoint: z.string() }).parse(JSON.parse(rex(["whoami", "--json"]))).endpoint

	if (!endpoint.startsWith("unix://")) throw new Error(`Only a local unix socket server is supported: ${endpoint}`)
	const llms = await fetch("http://rex/llms.txt", { unix: endpoint.slice("unix://".length) })

	if (!llms.ok) throw new Error(`llms.txt: HTTP ${llms.status}`)

	return {
		rex: { version: version.rex_version, api_revision: version.api_revision },
		methods: help.methods.map(({ name, description, input_schema, output_schema }) => ({
			name,
			description,
			input_schema,
			output_schema,
		})),
		creators: creators.creators.map((creator) => ({
			name: creator.name,
			methods: Object.fromEntries(
				Object.entries(creator.api.methods).map(([name, { description, input_schema, output_schema }]) => [
					name,
					{ description, input_schema, output_schema },
				]),
			),
			events: creator.api.events ?? {},
		})),
		events: events(await llms.text()),
	}
}

function pascal(name: string): string {
	return name
		.split(/[._]/)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join("")
}

function camel(name: string): string {
	const value = pascal(name)

	return value.charAt(0).toLowerCase() + value.slice(1)
}

function creatorName(creator: string): string {
	return pascal(creator.split(".").at(-1)!)
}

function key(name: string): string {
	return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name)
}

function doc(description: string | undefined, indent = ""): string {
	if (!description) return ""

	return `${indent}/** ${description.replaceAll("*/", "*\\/")} */\n`
}

function anchorName(ref: string): string {
	return camel(ref.replace(/^#/, "").replaceAll("-", "_"))
}

function types(node: Schema): string[] {
	if (node.type === undefined) return []

	return Array.isArray(node.type) ? node.type : [node.type]
}

function fixedLength(node: Schema): number | undefined {
	return node.minItems !== undefined && node.minItems === node.maxItems && node.minItems <= 8
		? node.minItems
		: undefined
}

// Arguments are only typed: nothing checks them at runtime, so they need no schema.
function argsType(node: Schema, indent = ""): string {
	if (node.$ref || node.$anchor) throw new Error("Recursive argument schemas are not supported")

	if (node.anyOf) return node.anyOf.map((option) => argsType(option, indent)).join(" | ")
	const alternatives = types(node)

	if (alternatives.length === 0) return "Json"

	return alternatives
		.map((type) => {
			switch (type) {
				case "null":
					return "null"
				case "string":
					return node.enum ? node.enum.map((value) => JSON.stringify(value)).join(" | ") : "string"
				case "integer":
				case "number":
					return "number"
				case "boolean":
					return "boolean"
				case "array": {
					const item = node.items ? argsType(node.items, indent) : "Json"
					const length = fixedLength(node)

					return length === undefined ? `(${item})[]` : `[${Array.from({ length }, () => item).join(", ")}]`
				}

				case "object": {
					if (!node.properties) {
						const value =
							node.additionalProperties && node.additionalProperties !== true
								? argsType(node.additionalProperties, indent)
								: "Json"

						return `{ [key: string]: ${value} }`
					}

					const inner = `${indent}\t`
					const required = new Set(node.required ?? [])

					const fields = Object.entries(node.properties).map(
						([name, child]) =>
							`${doc(child.description, inner)}${inner}${key(name)}${required.has(name) ? "" : "?"}: ${argsType(child, inner)}`,
					)

					return fields.length === 0 ? "Record<string, never>" : `{\n${fields.join("\n")}\n${indent}}`
				}

				default:
					throw new Error(`Unsupported schema type: ${type}`)
			}
		})
		.join(" | ")
}

// Results and events are zod schemas; their types come from z.infer. A schema that refers to
// itself is a named const that its own fields reach through getters, so zod can infer it:
// https://zod.dev/api#recursive-objects
class Parsers {
	readonly anchors = new Map<string, string>()

	schema(node: Schema): string {
		if (node.$anchor) {
			const name = anchorName(node.$anchor)

			if (!this.anchors.has(node.$anchor)) {
				this.anchors.set(node.$anchor, "")
				this.anchors.set(node.$anchor, this.schema({ ...node, $anchor: undefined, description: undefined }))
			}

			return name
		}

		if (node.$ref) return anchorName(node.$ref)

		if (node.anyOf) return `z.union([${node.anyOf.map((option) => this.schema(option)).join(", ")}])`
		const alternatives = types(node)

		if (alternatives.length === 0) return "json"
		const rest = alternatives.filter((type) => type !== "null")

		if (rest.length === 0) return "z.null()"

		const base =
			rest.length === 1
				? this.schemaOf(rest[0]!, node)
				: `z.union([${rest.map((type) => this.schemaOf(type, node)).join(", ")}])`

		return alternatives.includes("null") ? `${base}.nullable()` : base
	}

	private schemaOf(type: string, node: Schema): string {
		switch (type) {
			case "string":
				return "z.string()"
			case "integer":
				return "z.number().int()"
			case "number":
				return "z.number()"
			case "boolean":
				return "z.boolean()"
			case "array": {
				const item = node.items ? this.schema(node.items) : "json"
				const length = fixedLength(node)

				return length === undefined ? `z.array(${item})` : `z.tuple([${Array.from({ length }, () => item).join(", ")}])`
			}

			case "object": {
				if (!node.properties) {
					const value =
						node.additionalProperties && node.additionalProperties !== true
							? this.schema(node.additionalProperties)
							: "json"

					return `z.record(z.string(), ${value})`
				}

				const required = new Set(node.required ?? [])

				const fields = Object.entries(node.properties).map(([name, child]) => {
					if (child.$ref) {
						if (!required.has(name)) throw new Error(`Optional recursive field ${name} is not supported`)

						return `${doc(child.description)}get ${key(name)}() { return ${this.schema(child)} },`
					}

					return `${doc(child.description)}${key(name)}: ${this.schema(child)}${required.has(name) ? "" : ".optional()"},`
				})

				return `z.object({\n${fields.join("\n")}\n})`
			}

			default:
				throw new Error(`Unsupported schema type: ${type}`)
		}
	}
}

function generate(api: Snapshot): string {
	const parsers = new Parsers()
	const out: string[] = []

	const args = (name: string, node: Schema, description: string) =>
		out.push(`${doc(description)}export type ${name} = ${argsType(node)}`)

	const parsed = (typeName: string, node: Schema, description?: string) =>
		out.push(
			`const ${camel(typeName)} = ${parsers.schema(node)}\n\n${doc(description)}export type ${typeName} = z.infer<typeof ${camel(typeName)}>`,
		)

	for (const m of api.methods) {
		const name = pascal(m.name)
		args(`${name}Args`, m.input_schema, m.description)
		parsed(`${name}Result`, m.output_schema)
	}

	const blockMethods = api.creators.flatMap((creator) =>
		Object.entries(creator.methods).map(([short, m]) => ({ creator: creator.name, short, ...m })),
	)

	for (const m of blockMethods) {
		const name = `${creatorName(m.creator)}${pascal(m.short)}`
		args(`${name}Args`, m.input_schema, m.description)
		parsed(`${name}Result`, m.output_schema)
	}

	for (const event of api.events) {
		if (event.name === "block_event") continue
		parsed(pascal(event.name), event.schema, event.description)
	}

	const blockEvents = api.creators.flatMap((creator) =>
		Object.entries(creator.events).map(([name, schema]) => ({
			creator: creator.name,
			name,
			schema,
			typeName: `${creatorName(creator.name)}${pascal(name)}`,
		})),
	)

	for (const event of blockEvents) parsed(event.typeName, event.schema, event.schema.description)

	const methodEntries = api.methods.map(
		(m) =>
			`${doc(m.description, "\t")}\t${JSON.stringify(m.name)}: { args: ${pascal(m.name)}Args; result: ${pascal(m.name)}Result }`,
	)

	out.push(`/** Every server method, by name. */\nexport interface Methods {\n${methodEntries.join("\n")}\n}`)
	out.push(
		`/** The result parser of every server method. */\nexport type MethodResults = { [M in keyof Methods]: z.ZodType<Methods[M]["result"]> }`,
	)
	out.push(
		`export const methodResults: MethodResults = {\n${api.methods
			.map((m) => `\t${JSON.stringify(m.name)}: ${camel(`${pascal(m.name)}Result`)},`)
			.join("\n")}\n}`,
	)

	const blockEntries = blockMethods.map((m) => {
		const name = `${creatorName(m.creator)}${pascal(m.short)}`

		return `${doc(m.description, "\t")}\t${JSON.stringify(`${m.creator}.${m.short}`)}: { args: ${name}Args; result: ${name}Result }`
	})

	out.push(
		`/** Every block method, by creator and short name. */\nexport interface BlockMethods {\n${blockEntries.join("\n")}\n}`,
	)
	out.push(
		`/** The short name and result parser of every block method. */\nexport type BlockMethodCalls = { [M in keyof BlockMethods]: { method: string; result: z.ZodType<BlockMethods[M]["result"]> } }`,
	)
	out.push(
		`export const blockMethods: BlockMethodCalls = {\n${blockMethods
			.map(
				(m) =>
					`\t${JSON.stringify(`${m.creator}.${m.short}`)}: { method: ${JSON.stringify(m.short)}, result: ${camel(`${creatorName(m.creator)}${pascal(m.short)}Result`)} },`,
			)
			.join("\n")}\n}`,
	)

	for (const scope of ["server", "session"] as const) {
		const scoped = api.events.filter((event) => event.scope === scope && event.name !== "block_event")
		const name = `${pascal(scope)}Event`
		out.push(
			`/** A ${scope} event described by the Rex event reference. */\nexport type ${name} =\n${scoped
				.map((event) => `\t| { type: ${JSON.stringify(event.name)}; payload: ${pascal(event.name)} }`)
				.join("\n")}`,
		)
		out.push(
			`export function parse${name}(type: string, payload: Json | undefined): ${name} | undefined {\n\tswitch (type) {\n${scoped
				.map(
					(event) =>
						`\t\tcase ${JSON.stringify(event.name)}:\n\t\t\treturn { type: ${JSON.stringify(event.name)}, payload: ${camel(event.name)}.parse(payload ?? {}) }`,
				)
				.join("\n")}\n\t\tdefault:\n\t\t\treturn undefined\n\t}\n}`,
		)
	}

	out.push(
		`/** A block event that a creator describes in block_creator.list. */\nexport type BlockEvent =\n${blockEvents
			.map(
				(event) =>
					`\t| { block_id: string; creator_name: ${JSON.stringify(event.creator)}; name: ${JSON.stringify(event.name)}; payload: ${event.typeName} }`,
			)
			.join("\n")}`,
	)

	const byCreator = api.creators.map(
		(creator) =>
			`\t\tcase ${JSON.stringify(creator.name)}:\n\t\t\tswitch (name) {\n${Object.keys(creator.events)
				.map(
					(name) =>
						`\t\t\t\tcase ${JSON.stringify(name)}:\n\t\t\t\t\treturn { block_id, creator_name: ${JSON.stringify(creator.name)}, name: ${JSON.stringify(name)}, payload: ${camel(`${creatorName(creator.name)}${pascal(name)}`)}.parse(payload ?? {}) }`,
				)
				.join("\n")}\n\t\t\t\tdefault:\n\t\t\t\t\treturn undefined\n\t\t\t}`,
	)

	out.push(
		`export function parseBlockEvent(block_id: string, creator: string | undefined, name: string, payload: Json | undefined): BlockEvent | undefined {\n\tswitch (creator) {\n${byCreator.join("\n\n")}\n\n\t\tdefault:\n\t\t\treturn undefined\n\t}\n}`,
	)

	// Each schema is a const, so one that refers to itself must come before every use.
	const anchors = [...parsers.anchors].map(
		([anchor, schema]) =>
			`const ${anchorName(anchor)} = ${schema}\n\nexport type ${pascal(anchorName(anchor))} = z.infer<typeof ${anchorName(anchor)}>`,
	)

	return [
		`// Generated by tools/sync-rex.ts from api.json (rex ${api.rex.version}, API revision ${api.rex.api_revision}). Do not edit.`,
		`import { z } from "zod/v4"`,
		"export const json = z.json()",
		"/** Any JSON value. */\nexport type Json = z.infer<typeof json>",
		...anchors,
		...out,
	].join("\n\n")
}

const { values } = parseArgs({ options: { snapshot: { type: "boolean", default: false } } })

if (!values.snapshot) writeFileSync(SNAPSHOT, `${JSON.stringify(await sync(), null, 2)}\n`)

const api = snapshot.parse(JSON.parse(readFileSync(SNAPSHOT, "utf8")))

writeFileSync(GENERATED, `${generate(api)}\n`)

execFileSync(join(ROOT, "node_modules", ".bin", "oxfmt"), ["--write", SNAPSHOT, GENERATED], { stdio: "inherit" })
