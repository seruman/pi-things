import { fileURLToPath } from "node:url"
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent"

const skillDir = fileURLToPath(new URL("./vendor/pstack/skills/", import.meta.url))

export default function poteto(pi: ExtensionAPI) {
	pi.on("resources_discover", () => ({ skillPaths: [skillDir] }))
}
