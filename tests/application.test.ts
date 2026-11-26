// @ts-nocheck -- this file was an untyped .mjs script. Its logic is kept as is; add types before you remove this line.
/**
 * Application-service suite — the host-free orchestration layer.
 *
 * Runs against `createContextManagement()` directly, so the decisions the
 * extension makes are tested without a Pi process, while `extension.test.mjs`
 * keeps covering the adapter's host bindings.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createContextManagement } from "../extensions/application.ts";
import { safeKey } from "../extensions/archive/store.ts";
import { CONFIG_PATH } from "../extensions/config.ts";
import { dispatchCtxCommand, applyPanelSetting } from "../extensions/commands.ts";

const CONFIG_DIR = join(homedir(), ".pi", "agent", "context-saver");
let pass = 0;
let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
  ok ? pass++ : fail++;
};

const obs = (sessionId, extra = {}) => ({
  sessionId,
  lineageId: extra.lineageId,
  model: extra.model ?? { id: "qwen3.8-27b", provider: "desktop", api: "openai-completions" },
  usage: extra.usage ?? { percent: 80, tokens: 160000, contextWindow: 200000 },
  notify: extra.notify,
});

const thinking = (text, ts) => ({ role: "assistant", content: [{ type: "thinking", thinking: text }], timestamp: ts, model: "qwen3.8-27b" });
const user = (text, ts) => ({ role: "user", content: text, timestamp: ts });

const app = createContextManagement();
app.boot();

// --- thinking retirement is deterministic and journal-backed --------------
app.settings.thinking.mode = "offload";
app.settings.soft.enabled = false;
const messagesA = [user("one", 1), thinking("secret scratch reasoning alpha", 2), user("two", 3)];
const outA = app.transformOutgoingContext(obs("app-offload"), messagesA);
check("offload strips thinking from the wire copy", !!outA && !JSON.stringify(outA).includes("secret scratch reasoning alpha"));
check("offload appends a deterministic tombstone", !!outA && /\[thinking archived → .*\]/.test(JSON.stringify(outA)));
const journalA = join(CONFIG_DIR, "thinking-app-offload.md");
check("offload journals the exact content", existsSync(journalA) && readFileSync(journalA, "utf8").includes("secret scratch reasoning alpha"));
check("ledger counted the offload", app.state.stats.thinkingBlocksPruned === 1);
const tombstoneBefore = JSON.stringify(messagesA);
const reTransform = app.transformOutgoingContext(obs("app-offload"), messagesA);
check("re-transform mutates nothing (byte-stable wire)", reTransform === null && JSON.stringify(messagesA) === tombstoneBefore);

// --- sessions never share journals, frontiers, or dedupe sets ------------
const messagesB = [user("x", 10), thinking("beta session reasoning", 11), user("y", 12)];
const outB = app.transformOutgoingContext(obs("app-other"), messagesB);
check("second session gets its own journal", existsSync(join(CONFIG_DIR, "thinking-app-other.md")));
check("second session tombstone names its own journal", JSON.stringify(outB).includes("thinking-app-other.md"));
check("first session journal is untouched by the second", !readFileSync(journalA, "utf8").includes("beta session reasoning"));
check("runtime state tracks both sessions separately", app.state.sessions.size === 2 && app.state.sessions.get("app-other").journaledKeys.size === 1);

// --- pressure gate and disable switch --------------------------------------
app.settings.enabled = false;
check("disabled extension changes nothing on the wire", app.transformOutgoingContext(obs("app-offload"), [user("q", 1)]) === null);
app.settings.enabled = true;

// --- immediate sandbox: default off, explicit on, fail open -------------
app.settings.immediate.enabled = false;
check("immediate sandbox is off by default", app.archiveFreshToolResult(obs("app-arch"), { toolName: "bash", text: "x".repeat(20000), isError: false, size: 20000 }) === null);
app.settings.immediate.enabled = true;
const archived = app.archiveFreshToolResult(obs("app-arch"), { toolName: "bash", text: "y".repeat(20000), isError: false, toolCallId: "call-1", size: 20000 });
check("enabled immediate sandbox returns a pointer", !!archived?.pointer && archived.pointer.includes("Archive-ID:"));
check("recall tool output is never re-sandboxed", app.archiveFreshToolResult(obs("app-arch"), { toolName: "ctx_read_sandbox", text: "z".repeat(20000), isError: false, size: 20000 }) === null);
const recalled = app.recall({ archive_id: archived.pointer.match(/Archive-ID: (\S+)/)[1] }, obs("app-arch"));
check("archived content recalls exactly", recalled.text === "y".repeat(20000));
check("recall reports verified integrity", recalled.details.integrity === "verified");

// --- recall containment fails closed ---------------------------------------
const containment = [
  ["relative traversal", "../../../etc/passwd"],
  ["absolute outside root", "/etc/passwd"],
  ["sibling prefix", `${CONFIG_DIR}-evil/secret.txt`],
  ["dot segments inside", `${CONFIG_DIR}/../../etc/passwd`],
];
for (const [label, path] of containment) {
  let code = null;
  try {
    app.recall({ path }, obs("app-arch"));
  } catch (error) {
    code = String(error.message);
  }
  check(`recall rejects ${label}`, code !== null && /archive_access_denied/.test(code), code ?? "no error thrown");
}

// A legacy absolute path inside the root still recalls (upstream compatibility).
mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
const legacyFile = join(CONFIG_DIR, "sandbox-bash-1754000000000.txt");
writeFileSync(legacyFile, "legacy sandbox body", { mode: 0o600 });
const legacyRecall = app.recall({ path: legacyFile }, obs("app-arch"));
check("legacy absolute path inside root recalls", legacyRecall.text === "legacy sandbox body");
check("legacy recall is labelled unverified", legacyRecall.details.integrity === "legacy-unverified");

// Path recall scope (tightened 2026-09-03 for cross-session containment):
// own session directory, the shared legacy/ tree, and root-level flat
// `sandbox-*.txt` upstream journals. Everything else fails closed, including
// symlinks, with one uniform error code so nothing leaks what exists.
const linkDir = join(CONFIG_DIR, "escapes");
mkdirSync(linkDir, { recursive: true, mode: 0o700 });
const scopedDir = join(CONFIG_DIR, "sessions", safeKey("app-arch"));
mkdirSync(scopedDir, { recursive: true, mode: 0o700 });
const ownTarget = join(scopedDir, "own-body.txt");
writeFileSync(ownTarget, "own session body", { mode: 0o600 });
const ownSymlink = join(scopedDir, "own-link.txt");
try {
  rmSync(ownSymlink, { force: true });
  symlinkSync(ownTarget, ownSymlink);
} catch {
  /* ignore */
}
const viaOwnLink = app.recall({ path: ownSymlink }, obs("app-arch"));
check("symlink inside the caller's own session scope recalls", viaOwnLink.text === "own session body", viaOwnLink.text);
const rootFlat = join(CONFIG_DIR, "sandbox-bash-1754000000001.txt");
writeFileSync(rootFlat, "flat journal body", { mode: 0o600 });
check("root-level flat upstream journal recalls", app.recall({ path: rootFlat }, obs("app-arch")).text === "flat journal body");
const deniedPaths = [join(linkDir, "escape.txt"), join(CONFIG_DIR, "config.json"), join(CONFIG_DIR, "stats.json"), join(CONFIG_DIR, "access.log")];
const allDenied = deniedPaths.every((p) => {
  try {
    app.recall({ path: p }, obs("app-arch"));
    return false;
  } catch (error) {
    return /archive_access_denied/.test(String(error));
  }
});
check("arbitrary subdirectory and operational files are denied with one code", allDenied);
const outsideLink = join(linkDir, "outside.txt");
try {
  rmSync(outsideLink, { force: true });
  symlinkSync("/etc/hosts", outsideLink);
} catch {
  /* ignore */
}
let outsideDenied = false;
try {
  app.recall({ path: outsideLink }, obs("app-arch"));
} catch (error) {
  outsideDenied = /archive_access_denied/.test(String(error));
}
check("symlink escaping the root is denied", outsideDenied);

// --- command layer --------------------------------------------------------
app.settings.enabled = true;
const target = app.commandTarget(obs("app-cmd"));
const help = dispatchCtxCommand("nonsense", target, "print");
check("unknown argument returns usage at error severity", help.length === 1 && help[0].kind === "message" && help[0].level === "error");
const bare = dispatchCtxCommand("", target, "tui");
check("bare /ctx requests the panel", bare[0].kind === "panel" && bare[0].initialKey === undefined);
const softPanel = dispatchCtxCommand("soft", target, "tui");
check("/ctx soft focuses the soft section", softPanel[0].kind === "panel" && softPanel[0].initialKey === "soft.enabled");
const unprefixed = dispatchCtxCommand("cleanup apply", target, "print");
check("retention apply without confirm is refused", !unprefixed[0].text.startsWith("Retention applied"));
const epochUnconfirmed = dispatchCtxCommand("epoch-reset", target, "print");
check("epoch reset requires confirm", epochUnconfirmed[0].level === "warning");
const epochConfirmed = dispatchCtxCommand("epoch-reset confirm", target, "print");
check("confirmed epoch reset reports the new epoch", /Wire epoch reset to \d+/.test(epochConfirmed[0].text), epochConfirmed[0].text);
const rollbackUnconfirmed = dispatchCtxCommand("rollback", target, "print");
check("rollback requires confirm", rollbackUnconfirmed[0].level === "warning");
const resetUnconfirmed = dispatchCtxCommand("reset", target, "print");
check(
  "reset without confirm changes nothing and explains itself",
  resetUnconfirmed[0].level === "warning" && /\/ctx reset confirm/.test(resetUnconfirmed[0].text),
  resetUnconfirmed[0].text,
);
const resetConfirmed = dispatchCtxCommand("reset confirm", target, "print");
check("confirmed reset reports statistics reset", /Statistics reset/.test(resetConfirmed[0].text), resetConfirmed[0].text);
const statusLine = dispatchCtxCommand("status", target, "print")[0].text;
check(
  "status carries the loaded-version provenance line",
  /version: v\d+\.\d+\.\d+ \(loaded at session start; \/reload picks up newer installs\)/.test(statusLine),
  statusLine,
);
const pathsLine = dispatchCtxCommand("paths", target, "print")[0].text;
check("paths prints CONFIG_PATH", pathsLine.includes(`Config: ${CONFIG_PATH}`) && CONFIG_PATH === join(CONFIG_DIR, "config.json"), pathsLine);
target.settings.thinking.enabled = false;
check(
  "stats renders the thinking-pruning disabled state as the word off",
  /Thinking pruning: off/.test(target.statsText()) && !/Thinking pruning: ❌/.test(target.statsText()),
  target.statsText(),
);

// --- panel edits persist --------------------------------------------------
app.settings.soft.atPercent = 70;
const editError = applyPanelSetting(target, "soft.at", "55");
check("panel edit accepted", editError === null && app.settings.soft.atPercent === 55);
const persisted = JSON.parse(readFileSync(join(CONFIG_DIR, "config.json"), "utf8"));
check("panel edit persisted to disk", persisted.softCompact.atPercent === 55);
check("panel rejects out-of-range trigger", typeof applyPanelSetting(target, "soft.at", "99") === "string");

// --- shutdown housekeeping keeps journals -------------------------------
app.shutdown(obs("app-offload"));
check("shutdown keeps thinking journals", existsSync(journalA) && existsSync(join(CONFIG_DIR, "thinking-app-other.md")));

rmSync(join(CONFIG_DIR, "sessions"), { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
