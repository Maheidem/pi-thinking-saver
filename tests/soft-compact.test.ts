// @ts-nocheck -- this file was an untyped .mjs script. Its logic is kept as is; add types before you remove this line.
import mod from "../extensions/index.ts";
import { readFileSync, readdirSync, rmSync, existsSync, mkdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";

const DIR = join(homedir(), ".pi", "agent", "context-saver");
mkdirSync(DIR, { recursive: true });
const SID = "softtest";
for (const f of readdirSync(DIR)) if (f.includes(SID)) rmSync(join(DIR, f));
rmSync(join(DIR, "config.json"), { force: true });

const H = {}, CMDS = {};
let TOOL = null;
mod({ on: (e, h) => (H[e] = h), registerCommand: (n, o) => (CMDS[n] = o), registerTool: (t) => (TOOL = t) });

const J = JSON.stringify, fresh = (x) => JSON.parse(J(x));
let PERCENT = 10;
const mkctx = (ui = false) => ({
  hasUI: ui, ui: { notify: () => {} },
  sessionManager: { getSessionId: () => SID },
  model: { id: "qwen3.8-flash", provider: "mac-m3", api: "openai-completions" },
  cwd: process.cwd(),
  getContextUsage: () => ({ tokens: PERCENT * 1000, percent: PERCENT, contextWindow: 100000 }),
});
const trs = (ms) => ms.filter((m) => m.role === "toolResult");
const trimmed = (m) => !!m && Array.isArray(m.content) && m.content.length === 1 &&
  typeof m.content[0].text === "string" && (m.content[0].text.includes("tool output archived") || m.content[0].text.includes("[archived tool_result]"));
const find = (ms, id) => trs(ms).find((m) => m.toolCallId === id);
const out = async (msgs, ctx) => { const r = await H.context({ type: "context", messages: msgs }, ctx); return r ? r.messages : msgs; };
let pass = 0, fail = 0;
const chk = (n, ok) => { console.log((ok ? "PASS " : "FAIL ") + n); ok ? pass++ : fail++; };

function build(spec) {
  let ts = 1000;
  const ms = [{ role: "user", content: "T1", timestamp: ts++ }];
  for (const [id, o = {}] of spec) {
    ms.push({ role: "assistant", content: [{ type: "thinking", thinking: `think-${id} ${"y".repeat(800)}` },
      { type: "toolCall", id, name: o.tool || "bash", arguments: {} }], timestamp: ts++, model: "qwen3.8-flash" });
    ms.push({ role: "toolResult", toolCallId: id, toolName: o.tool || "bash",
      content: [{ type: "text", text: `RESULT-${id}-` + "x".repeat(o.n ?? 1500) }], isError: !!o.err, timestamp: ts++ });
  }
  return ms;
}
const BASE = [["c1"], ["c2"], ["c3", { err: true }], ["c4"], ["c5", { tool: "WebFetch" }], ["c6"], ["c7"]];

// 0 boot defaults written to disk
let cfg = JSON.parse(readFileSync(join(DIR, "config.json"), "utf-8"));
chk("0a boot writes config", existsSync(join(DIR, "config.json")));
chk("0b shipped defaults govern", cfg.softCompact.enabled === true && cfg.softCompact.atPercent === 70 && cfg.softCompact.keepToolResults === 10 && cfg.softCompact.batchBytes === 131072 && cfg.softCompact.minBytes === 8192);

await CMDS["ctx"].handler("soft at 50", mkctx());
await CMDS["ctx"].handler("soft keep 2", mkctx());
await CMDS["ctx"].handler("soft batch 4KB", mkctx());
await CMDS["ctx"].handler("soft min 1KB", mkctx());
await CMDS["ctx"].handler("soft exclude add WebFetch", mkctx());

// 1 pressure gate off
PERCENT = 20;
let r = await out(fresh(build(BASE)), mkctx());
chk("1 below gate: zero trims", trs(r).every((m) => !trimmed(m)));

// 2 eligibility at gate
PERCENT = 60;
const a = await out(fresh(build(BASE)), mkctx());
const got = trs(a).filter(trimmed).map((m) => m.toolCallId).sort();
chk("2a trims exactly eligible c1,c2,c4", J(got) === J(["c1", "c2", "c4"]), got);
chk("2b keep(2) newest intact", !trimmed(find(a, "c6")) && !trimmed(find(a, "c7")));
chk("2c error result spared", !trimmed(find(a, "c3")));
chk("2d excluded tool spared (case-insensitive)", !trimmed(find(a, "c5")));
chk("2e pointer archive-id+hash+hint", (() => { const x = trs(a).find(trimmed).content[0].text;
  return x.includes("Archive-ID: ") && x.includes("Integrity: sha256-verified") && x.includes("ctx_read_sandbox"); })());
chk("2f unknown local profile preserves thinking", a.some((m) => m.role === "assistant" && m.content.some((b) => b.type === "thinking")));

// 3 wire stability
const b = await out(fresh(build(BASE)), mkctx());
chk("3 wire byte-identical across calls", J(a) === J(b));

// 4 append-only growth
const GROWN = BASE.concat([["c8", { n: 1200 }]]);
const g = await out(fresh(build(GROWN)), mkctx());
chk("4a earlier wire region unchanged", J(g.slice(0, a.length)) === J(a));
chk("4b c8 not trimmed yet", !trimmed(find(g, "c8")));

// 5 lossless structured archive
const sessionRoot = join(DIR, "sessions");
const sessionDir = existsSync(sessionRoot) ? join(sessionRoot, readdirSync(sessionRoot)[0]) : "";
const manifest = sessionDir ? JSON.parse(readFileSync(join(sessionDir, "manifest.json"), "utf-8")) : null;
const archivedText = manifest ? manifest.records.map((r) => readFileSync(join(sessionDir, r.relativePath), "utf-8")).join("\n") : "";
chk("5a manifest exists", !!manifest);
chk("5b records per trimmed", manifest.records.some((r) => r.toolCallId === "c1") && manifest.records.some((r) => r.toolCallId === "c2") && manifest.records.some((r) => r.toolCallId === "c4"));
chk("5c full text preserved", archivedText.includes("RESULT-c1-") && archivedText.includes("RESULT-c4-") && archivedText.length > 4000);
chk("5d spares never archived", !manifest.records.some((r) => ["c3","c5","c6"].includes(r.toolCallId)));
const thjf = join(DIR, `thinking-${SID}.md`);
chk("5e unknown profile creates no thinking journal", !existsSync(thjf));

// 6 recall + fence
const rec = await TOOL.execute("tc", { archive_id: manifest.records[0].archiveId, limit: 3 }, null, null, mkctx());
chk("6a recall reads verified archive", rec.content[0].text.includes("RESULT-") && rec.details.integrity === "verified");
let denied = false;
try { await TOOL.execute("tc", { path: "/etc/passwd" }, null, null, mkctx()); } catch { denied = true; }
chk("6b path fence holds", denied);

// 7 persistence
cfg = JSON.parse(readFileSync(join(DIR, "config.json"), "utf-8"));
chk("7a atPercent", cfg.softCompact.atPercent === 50);
chk("7b keepToolResults", cfg.softCompact.keepToolResults === 2);
chk("7c batchBytes", cfg.softCompact.batchBytes === 4096);
chk("7d minBytes", cfg.softCompact.minBytes === 1024);
chk("7e excludeTools lowercased", cfg.excludeTools.map((s) => String(s).toLowerCase()).includes("webfetch"));

// 8 keep lowered -> frontier advances; spared stay spared; wire stable
PERCENT = 70;
await CMDS["ctx"].handler("soft keep 0", mkctx());
const G2 = GROWN.concat([["c9", { n: 5000 }]]);
const h2 = fresh(build(G2));
const s1 = await out(fresh(h2), mkctx());
const s2 = await out(fresh(h2), mkctx());
chk("8a excluded still spared", !trimmed(find(s1, "c5")));
chk("8b error still spared", !trimmed(find(s1, "c3")));
chk("8c absolute newest intact", !trimmed(trs(s1)[trs(s1).length - 1]));
chk("8d c6 advanced into trimmed", trimmed(find(s1, "c6")));
chk("8e wire stable at new frontier", J(s1) === J(s2));

// 9 disabled
await CMDS["ctx"].handler("soft off", mkctx());
PERCENT = 95;
const G3 = G2.concat([["c10", { n: 6000 }]]);
const d9 = await out(fresh(build(G3)), mkctx());
chk("9 disabled: c10 untouched", !trimmed(find(d9, "c10")));

// 10 UI surfaces
let shown = "";
const uictx = { ...mkctx(true), ui: { notify: (m) => { shown = m; } } };
await CMDS["ctx"].handler("soft status", uictx);
chk("10a status text", /Soft compact: disabled/.test(shown) && /≥ 50%/.test(shown) && /Journal:/.test(shown));
shown = ""; await CMDS["ctx"].handler("stats", uictx);
chk("10b stats soft ledger", /Soft compact/.test(shown) && /Results archived: [1-9]/.test(shown));
shown = ""; await CMDS["ctx"].handler("soft bogus", uictx);
chk("10c unknown -> usage", /Usage: \/ctx soft/.test(shown));
shown = ""; await CMDS["ctx"].handler("soft at 200", uictx);
chk("10d out-of-range rejected", /Usage: \/ctx soft at/.test(shown));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
