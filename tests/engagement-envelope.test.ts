// @ts-nocheck -- this file was an untyped .mjs script. Its logic is kept as is; add types before you remove this line.
/**
 * Default-engagement envelope suite.
 *
 * The live measurement in `validation-results/2026-09-03-0.1.1-live-r5/` showed
 * that forcing soft compact to engage early (low pressure threshold, small
 * batch) multiplies newly-processed tokens and latency, while the shipped
 * defaults stay inert in short sessions. This suite pins the envelope in code
 * so the shipped defaults are justified by executable evidence rather than
 * narrative: they must NOT fire before their thresholds, must protect the
 * newest results/errors/media, must re-apply an already-retired baseline, and
 * must deliver the ≥30% token reduction the release gate requires in the long
 * multi-result sessions they are tuned for.
 */
import assert from "node:assert/strict";
import { selectSoftCandidates, sourceIdentity } from "../extensions/policies/soft-compact.ts";

let pass = 0;
let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
  ok ? pass++ : fail++;
};

// Shipped defaults, read from the same numbers config.ts publishes.
const SHIPPED = { enabled: true, atPercent: 70, keepToolResults: 10, batchBytes: 128 * 1024, minBytes: 8 * 1024, excluded: new Set() };

const result = (index, bytes, extra = {}) => ({ index, id: `call-${index}`, name: "bash", text: "x".repeat(bytes), bytes, isError: false, hasMedia: false, ...extra });
const series = (count, bytes) => Array.from({ length: count }, (_, i) => result(i + 1, bytes));
const select = (all, policy, pressure, retired = new Set()) => selectSoftCandidates(all, policy, pressure, retired, "sess-eng");

// --- shipped defaults stay inert below their thresholds -------------------
{
  const short = series(6, 12 * 1024);
  const lowPressure = select(short, SHIPPED, 21);
  check("short session below 70% pressure trims nothing", lowPressure.fresh.length === 0 && !lowPressure.advance);

  const noUnknownPressure = select(short, SHIPPED, null);
  check("unknown context pressure trims nothing", noUnknownPressure.fresh.length === 0 && !noUnknownPressure.advance);

  const underBatch = select(series(12, 9000), SHIPPED, 75);
  const staleBytes = 2 * 9000; // newest 10 are protected
  check("pressure alone without the batch floor trims nothing", underBatch.fresh.length === 0 && !underBatch.advance && staleBytes < SHIPPED.batchBytes, `stale=${staleBytes}`);
}

// --- the session shape the defaults are tuned for -------------------------
{
  // Results must clear minBytes (8 KiB shipped) to be eligible at all, so the
  // tuned shape is many >=8 KiB results, with at least 11 of them present.
  const tiny = series(40, 5000);
  const tinyChoice = select(tiny, SHIPPED, 90);
  check("results below minBytes never retire no matter how many exist", tinyChoice.fresh.length === 0 && !tinyChoice.advance, `fresh=${tinyChoice.fresh.length}`);

  const long = series(30, 9000);
  const totalBytes = long.reduce((sum, c) => sum + c.bytes, 0);
  const chosen = select(long, SHIPPED, 73);
  const trimmedBytes = chosen.fresh.reduce((sum, c) => sum + c.bytes, 0);
  check("long multi-result session advances", chosen.advance && chosen.fresh.length === 20, `fresh=${chosen.fresh.length}`);
  check("newest keepToolResults results are never trimmed", !chosen.fresh.some((c) => c.index > 20));
  check("retirement removes at least 30% of tool-result bytes", trimmedBytes / totalBytes >= 0.3, `${Math.round((trimmedBytes / totalBytes) * 100)}%`);
  check("batch floor is satisfied by the trimmed set", trimmedBytes >= SHIPPED.batchBytes, `${trimmedBytes}`);
}

// --- protected classes hold even when pressure and batch are satisfied ----
{
  const long = series(30, 9000);
  long[0] = { ...long[0], isError: true };
  long[1] = { ...long[1], hasMedia: true };
  long[2] = { ...long[2], name: "web_search", };
  long[3] = { ...long[3], bytes: 1024, text: "z".repeat(1024) };
  const policy = { ...SHIPPED, excluded: new Set(["web_search"]) };
  const chosen = select(long, policy, 90);
  const indexes = new Set(chosen.fresh.map((c) => c.index));
  check("error results are never retired", !indexes.has(1));
  check("media results are never retired", !indexes.has(2));
  check("excluded tools are never retired", !indexes.has(3));
  check("results below minBytes are never retired in the eligible shape", !indexes.has(4));
  check("eligible shape advances with protections", chosen.fresh.length === 16, `fresh=${chosen.fresh.length}`);
}

// --- no resurrection of retired content --------------------------------------
{
  const long = series(30, 9000);
  const retiredIdentities = new Set(long.slice(0, 3).map((c) => sourceIdentity("sess-eng", undefined, c)));
  const raisedKeep = select(long, { ...SHIPPED, keepToolResults: 20 }, 90, retiredIdentities);
  check("already-retired identities stay retired (baseline re-applied)", raisedKeep.baseline.length === 3 && raisedKeep.baseline.every((c) => c.index <= 3));
  check("raising keep count does not resurrect retired results", !raisedKeep.fresh.some((c) => c.index <= 3));
}

// --- degenerate keep counts still protect the newest result --------------
{
  const chosen = select(series(20, 9000), { ...SHIPPED, keepToolResults: 0, batchBytes: 1024 }, 90);
  check("keepToolResults=0 still protects the newest result", chosen.fresh.length === 19 && !chosen.fresh.some((c) => c.index === 20), `fresh=${chosen.fresh.length}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
