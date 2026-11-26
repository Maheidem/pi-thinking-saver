// @ts-nocheck -- this file was an untyped .mjs script. Its logic is kept as is; add types before you remove this line.
/**
 * Panel parity suite — every panel action/setting key must have a nested
 * `/ctx` command verb and a headless path (workbench §12 pattern, shape
 * adopted from delegate/tests/parity.test.ts). Catches "the panel hides a
 * command" / "the command hides the panel" drift in either direction.
 */
import { buildCtxPanelSnapshot, CTX_EXCLUDED_ADD_KEY, CTX_EXCLUDED_REMOVE_PREFIX, CTX_RESET_KEY } from "../extensions/ui/ctx-snapshot.ts";
import { panelSnapshot, CTX_HELP } from "../extensions/reports.ts";
import { defaultSettings } from "../extensions/config.ts";
import { createRuntimeState } from "../extensions/state.ts";
import { dispatchCtxCommand } from "../extensions/commands.ts";

let passed = 0;
let failed = 0;
function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

// The parity table: panel key ⇄ nested command verb. Every panel key MUST
// have a verb — gaps are not recorded here, they fail.
const PARITY = [
  { panelKey: "extension.enabled", verb: "off" },
  { panelKey: "soft.enabled", verb: "soft off" },
  { panelKey: "soft.at", verb: "soft at 60" },
  { panelKey: "soft.keep", verb: "soft keep 3" },
  { panelKey: "soft.batch", verb: "soft batch 64KB" },
  { panelKey: "soft.min", verb: "soft min 4KB" },
  { panelKey: "soft.exclude.add", verb: "soft exclude add bash" },
  { panelKey: "soft.exclude.remove:*", verb: "soft exclude remove bash" },
  { panelKey: "thinking.enabled", verb: "thinking off" },
  { panelKey: "thinking.mode", verb: "thinking mode offload" },
  { panelKey: "thinking.keep", verb: "thinking keep 2" },
  { panelKey: "thinking.batch", verb: "thinking batch 64KB" },
  { panelKey: "sandbox.enabled", verb: "sandbox off" },
  { panelKey: "sandbox.general", verb: "sandbox general 10KB" },
  { panelKey: "sandbox.read", verb: "sandbox read 50KB" },
  { panelKey: "stats", verb: "stats" },
  { panelKey: "doctor", verb: "doctor" },
  { panelKey: "paths", verb: "paths" },
  { panelKey: CTX_RESET_KEY, verb: "reset confirm" },
];

// Minimal host-free command target for headless dispatch.
function makeTarget() {
  const settings = defaultSettings();
  const state = createRuntimeState();
  const text = () => "text";
  return {
    settings,
    state,
    save() {},
    statusText: text,
    statsText: text,
    doctorText: text,
    pathsText: text,
    thinkingStatusText: text,
    softStatusText: text,
    currentThinkingMode: () => "offload",
    thinkingJournalPath: text,
    toolJournalPath: text,
    resetThinkingJournalCache() {},
    retentionPreviewText: text,
    retentionApplyText: text,
    exportDiagnosticsPath: text,
    rollbackConfigFile: text,
    resetStatsLedger() {},
    resetWireEpoch: () => 1,
  };
}

// Every panel key the snapshot can produce (settings rows from the real
// reports.ts builder, plus the dynamic excluded rows and shortcuts).
const view = panelSnapshot(defaultSettings(), createRuntimeState(), { sessionId: "s", model: undefined, usage: undefined });
const snapshot = buildCtxPanelSnapshot({ ...view, excludedTools: ["bash", "read"] });
const panelKeys = new Set();
for (const section of snapshot.sections) {
  for (const row of section.rows) {
    if (row.kind === "info") continue;
    panelKeys.add(row.key.startsWith(CTX_EXCLUDED_REMOVE_PREFIX) ? "soft.exclude.remove:*" : row.key);
  }
}
for (const shortcut of snapshot.shortcuts ?? []) panelKeys.add(shortcut.action === CTX_RESET_KEY ? CTX_RESET_KEY : shortcut.action);

for (const entry of PARITY) {
  check(`panel key "${entry.panelKey}" exists in the snapshot`, panelKeys.has(entry.panelKey), [...panelKeys].join(", "));
  check(`verb for "${entry.panelKey}" appears in /ctx help`, CTX_HELP.includes(entry.verb.split(" ")[0]), entry.verb);
  const outcomes = dispatchCtxCommand(entry.verb, makeTarget(), "print");
  check(
    `verb "${entry.verb}" dispatches headless to a message`,
    outcomes.length >= 1 && outcomes.every((outcome) => outcome.kind === "message"),
    JSON.stringify(outcomes),
  );
}

// And the reverse direction: every parity panel key is actually present.
for (const key of panelKeys) {
  check(`snapshot key "${key}" is in the parity table`, PARITY.some((entry) => entry.panelKey === key), key);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
