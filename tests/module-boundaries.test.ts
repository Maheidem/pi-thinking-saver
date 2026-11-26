// @ts-nocheck -- this file was an untyped .mjs script. Its logic is kept as is; add types before you remove this line.
/**
 * Architecture boundary suite.
 *
 * Phase 1 requires a thin Pi adapter over pure modules — not a renamed
 * monolith. These checks fail the build if the Pi host dependency escapes
 * `adapter.ts`, if the composition root starts doing work, if a module reaches
 * upward into a higher layer, or if any module grows back into a monolith.
 *
 * Assertions run against the authored TypeScript sources in `extensions/`,
 * because a compiled build drops type-only imports, which would make the
 * same checks vacuous.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sources = join(import.meta.dirname, "..", "extensions");
const src = (...parts) => readFileSync(join(sources, ...parts), "utf8");
const lines = (text) => text.trimEnd().split("\n").length;
/** Module specifiers actually written in the source, e.g. "./config.ts". */
const imports = (text) => [...text.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
const importsFrom = (text, name) => imports(text).some((spec) => new RegExp(`/(?:.*/)?${name}\\.ts$`).test(spec));

const failures = [];
const check = (name, ok, detail = "") => {
  if (!ok) failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
};

const root = src("index.ts");
const adapter = src("adapter.ts");
const application = src("application.ts");
const commands = src("commands.ts");
const transforms = src("transforms.ts");
const config = src("config.ts");
const state = src("state.ts");
const reports = src("reports.ts");

// --- composition root: wiring only -------------------------------------------
check("composition root is <=25 lines", lines(root) <= 25, `${lines(root)} lines`);
check("composition root delegates to the application service", importsFrom(root, "application"));
check("composition root delegates to the Pi adapter", importsFrom(root, "adapter"));
check("composition root performs no host registrations", !/registerCommand|registerTool|\.on\(/.test(root));

// --- the Pi host dependency lives in exactly one module ------------------
// The Pi host dependency may appear in exactly three places: the typed entry
// point (type-only, no behaviour), the adapter (all bindings) and config.ts
// (getAgentDir() only, for CONFIG_PATH).
const HOST = "@earendil-works/pi-coding-agent";
const hostAllowed = new Set(["index.ts", "adapter.ts", "config.ts"]);
const hostImporters = {
  "index.ts": imports(root).includes(HOST),
  "adapter.ts": imports(adapter).includes(HOST),
  "application.ts": imports(application).includes(HOST),
  "commands.ts": imports(commands).includes(HOST),
  "transforms.ts": imports(transforms).includes(HOST),
  "reports.ts": imports(reports).includes(HOST),
  "config.ts": imports(config).includes(HOST),
  "state.ts": imports(state).includes(HOST),
  "policies/soft-compact.ts": imports(src("policies", "soft-compact.ts")).includes(HOST),
  "policies/immediate-sandbox.ts": imports(src("policies", "immediate-sandbox.ts")).includes(HOST),
  "providers/profiles.ts": imports(src("providers", "profiles.ts")).includes(HOST),
  "archive/store.ts": imports(src("archive", "store.ts")).includes(HOST),
  "archive/recall.ts": imports(src("archive", "recall.ts")).includes(HOST),
  "archive/retention.ts": imports(src("archive", "retention.ts")).includes(HOST),
  "archive/legacy.ts": imports(src("archive", "legacy.ts")).includes(HOST),
};
for (const [name, usesHost] of Object.entries(hostImporters)) {
  check(`${name} host dependency is ${hostAllowed.has(name) ? "present" : "absent"}`, usesHost === hostAllowed.has(name));
}
check(
  "config.ts takes only getAgentDir from the host",
  /^import \{ getAgentDir \} from "@earendil-works\/pi-coding-agent";$/m.test(config) && config.split(HOST).length === 2,
);
check("entry point imports the host type-only", /^import type \{[^}]*\} from "@earendil-works\/pi-coding-agent"/m.test(root));
check("entry point never calls host methods directly", !/pi\.\w+\(/.test(root));
check(
  "adapter owns the single public command",
  /registerCommand\(\s*COMMAND_NAME\b/.test(adapter) && /^export const COMMAND_NAME = "ctx";$/m.test(src("metadata.ts")),
);
check("adapter keeps ctx_read_sandbox backward compatible", adapter.includes('"ctx_read_sandbox"'));
check("adapter composes the application service", importsFrom(adapter, "application"));
check("adapter composes the command layer", importsFrom(adapter, "commands"));

// --- one-way layering ----------------------------------------------------
for (const boundary of ["config", "state", "transforms", "reports", "commands", "archive/store", "archive/recall", "archive/retention"]) {
  check(`application composes ${boundary}`, importsFrom(application, boundary.split("/").pop()));
}
for (const boundary of ["soft-compact", "immediate-sandbox"]) {
  check(`transforms composes policy ${boundary}`, importsFrom(transforms, boundary));
}
check("transforms composes the archive store", importsFrom(transforms, "store"));
check("config composes provider profiles", importsFrom(config, "profiles"));
check("commands composes reports", importsFrom(commands, "reports"));
check("commands does not import the adapter", !importsFrom(commands, "adapter"));
check("application does not import the adapter", !importsFrom(application, "adapter"));
check("transforms does not import application or adapter", !importsFrom(transforms, "application") && !importsFrom(transforms, "adapter"));
check("config/state do not import higher layers", !importsFrom(config, "application") && !importsFrom(state, "application") && !importsFrom(config, "transforms") && !importsFrom(state, "transforms"));

// --- no monoliths again --------------------------------------------------
const caps = {
  "index.ts": 25,
  "adapter.ts": 220,
  "application.ts": 400,
  "commands.ts": 450,
  "transforms.ts": 450,
  "reports.ts": 400,
  "config.ts": 300,
  "state.ts": 260,
};
for (const [name, cap] of Object.entries(caps)) {
  const text = name.includes("/") ? src(...name.split("/")) : src(name);
  check(`${name} <= ${cap} lines`, lines(text) <= cap, `${lines(text)} lines`);
}

// --- session isolation is structural, not convention -------------------
check("runtime state is keyed per session", /sessions:\s*new Map/.test(state) && /export function sessionRuntime/.test(state));
check("journal paths are resolved per session", /export function openSessionJournal/.test(state));
check("no process-global ledger, frontier, or journal globals", !/let wireEvictedCount|let stats\b|journalRef:/.test(`${application}${state}${transforms}`));
check("soft retirement lives in the manifest, not an eligibility cache", /retiredSourceIdentities/.test(transforms));

if (failures.length) {
  console.log(failures.join("\n"));
  process.exit(1);
}
console.log(
  `PASS architecture: ${lines(root)}-line root, host bindings in adapter.ts (config.ts: getAgentDir only), ${Object.keys(caps).length} capped modules, per-session runtime`,
);
