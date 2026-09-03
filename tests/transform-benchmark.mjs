import { performance } from "node:perf_hooks";
import os from "node:os";
import { selectSoftCandidates } from "../extensions/policies/soft-compact.js";

const repetitions = Number(process.env.REPETITIONS ?? 200);
const content = "x".repeat(400_000); // documented 4 UTF-8 chars/token equivalence
const candidates = Array.from({ length: 100 }, (_, index) => ({ index, name: "read", id: `b${index}`, text: content.slice(index * 4000, (index + 1) * 4000), bytes: 4000, isError: false, hasMedia: false }));
const policy = { enabled: true, atPercent: 70, keepToolResults: 10, batchBytes: 131072, minBytes: 8192, excluded: new Set() };
for (let i = 0; i < 20; i++) selectSoftCandidates(candidates, policy, 0, new Set(), "bench");
const samples = [];
for (let i = 0; i < repetitions; i++) {
  const start = performance.now();
  const result = selectSoftCandidates(candidates, policy, 0, new Set(), "bench");
  if (result.baseline.length || result.advance.length) throw new Error("no-eligible benchmark selected candidates");
  samples.push(performance.now() - start);
}
samples.sort((a,b)=>a-b);
const percentile = p => samples[Math.ceil(samples.length*p)-1];
console.log(JSON.stringify({ schema:"ctx-transform-benchmark/v1", tokenEquivalent:100000, equivalence:"400000 ASCII bytes at 4 chars/token", workload:"pure soft-retirement transform; no eligible item; cleanup not due", repetitions, warmups:20, milliseconds:{min:samples[0],p50:percentile(.5),p95:percentile(.95),max:samples.at(-1)}, environment:{node:process.version,platform:process.platform,arch:process.arch,cpus:os.cpus()[0]?.model,totalMemoryBytes:os.totalmem()}}, null, 2));
