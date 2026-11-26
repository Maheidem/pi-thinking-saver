/**
 * pi-thinking-saver — loaded-version provenance.
 *
 * A running Pi session keeps whatever extension code it loaded at startup;
 * newer npm-store installs only apply after /reload. Status, doctor, and the
 * /ctx panel therefore carry the version actually executing, so a stale copy
 * in this process is self-evident instead of mysterious.
 *
 * Thin wrapper over `extensionVersion` from @maheidem/pi-panel-kit. The package.json path is
 * resolved from THIS module's URL (one level up, at the package root).
 */

import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { extensionVersion } from "@maheidem/pi-panel-kit";

export function thinkingSaverVersion(): string {
	return extensionVersion({
		packageJsonPath: path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json"),
	});
}
