import { sha256, type ArchiveRecord } from "../archive/store.ts";
export interface ToolCandidate { index: number; id?: string; name: string; text: string; bytes: number; isError: boolean; hasMedia: boolean }
export interface SoftPolicy { enabled: boolean; atPercent: number; keepToolResults: number; batchBytes: number; minBytes: number; excluded: Set<string> }
export function sourceIdentity(sessionId: string, lineageId: string | undefined, c: ToolCandidate) { return `tool:${sessionId}:${lineageId ?? "root"}:${c.id ?? "missing"}:${sha256(c.text)}`; }
export function selectSoftCandidates(all: ToolCandidate[], policy: SoftPolicy, pressure: number | null, retired: Set<string>, sessionId: string, lineageId?: string) {
  const protectedIndexes = new Set(all.slice(-Math.max(1, policy.keepToolResults)).map(c => c.index));
  // Split the retired index once instead of scanning it per candidate: the
  // suffix-tolerant match used to be `[...retired].some(startsWith)`, which
  // was O(candidates x retired) and dominated transform cost in long sessions
  // (p95 6.03 ms at 1,200 retired identities). Identity is
  // `tool:session:lineage:toolCallId:sha`, so a stored entry that carries an
  // extra field is the same source at block level; keying on the first five
  // fields reproduces that match in O(1) without text scanning.
  const core = (identity: string) => identity.split(":").slice(0, 5).join(":");
  const retiredCores = new Set<string>();
  for (const entry of retired) retiredCores.add(core(entry));
  const isRetired = (identity: string) => retiredCores.has(core(identity));
  const baseline: ToolCandidate[] = []; const fresh: ToolCandidate[] = [];
  for (const c of all) {
    const identity = sourceIdentity(sessionId, lineageId, c);
    if (isRetired(identity)) { baseline.push(c); continue; }
    if (protectedIndexes.has(c.index) || c.isError || c.hasMedia || policy.excluded.has(c.name.toLowerCase()) || c.bytes < policy.minBytes) continue;
    fresh.push(c);
  }
  const advance = policy.enabled && pressure !== null && pressure >= policy.atPercent && fresh.reduce((n,c)=>n+c.bytes,0) >= policy.batchBytes;
  return { baseline, fresh: advance ? fresh : [], advance };
}
export function pointer(record: ArchiveRecord, text: string) {
  const lines = text.split("\n"); const clip = (s:string) => s.length > 160 ? `${s.slice(0,160)}…` : s;
  // Put preserved content before opaque integrity metadata. Some local models
  // otherwise treat the digest as the archived answer even when the exact
  // value remains in the preview. The digest and recall path remain intact.
  return `[archived tool_result]\nPreserved-Content-Head: ${clip(lines[0] ?? "")}\nArchive-ID: ${record.archiveId}\nSHA256: ${record.sourceContentSha256}\nTool/Source: ${record.toolName ?? "tool"}\nLines: ${record.lineCount}\nRecall: use ctx_read_sandbox with archive_id=${record.archiveId}\nPreserved-Content-Tail: ${clip(lines.at(-1) ?? "")}`;
}
