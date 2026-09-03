import { existsSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { atomicJson, withManifestFileLock, type ArchiveRecord, type SessionManifest } from "./store.ts";

export interface RetentionRequest { maxAgeDays?: number; maxTotalBytes?: number; now?: number; apply?: boolean; protectedArchiveIds?: ReadonlySet<string> }
export interface RetentionReport { candidates: ArchiveRecord[]; protected: ArchiveRecord[]; reclaimedBytes: number; totalBytesBefore: number; totalBytesAfter: number; applied: boolean }

/**
 * Deterministic oldest-first retention.
 *
 * Current-epoch retired records are protected, and that protection is
 * deliberately NOT overridden by the byte quota. Every archived record is
 * tracked in `retiredSourceIdentities`, so the planner cannot tell which
 * current-epoch record a live pointer still references; deleting one would turn
 * a future recall into a permanent integrity failure, which is a worse failure
 * than disk growth (invariant: never lose content the model can still be
 * pointed at).
 *
 * Consequence, stated plainly rather than hidden: inside a single long retirement
 * epoch `maxTotalBytes` cannot bound growth. It bounds cross-epoch growth, while
 * the age rule bounds one epoch. To reclaim space inside a live epoch, advance
 * the epoch first (`/ctx reset`) or lower `maxAgeDays`.
 */
export function planRetention(manifest: SessionManifest, request: RetentionRequest): RetentionReport {
  const now = request.now ?? Date.now();
  const explicit = request.protectedArchiveIds ?? new Set<string>();
  const protectedRecords = manifest.records.filter(r => explicit.has(r.archiveId) || (r.retirementEpoch === manifest.retirementEpoch && manifest.retiredSourceIdentities.includes(r.sourceIdentity)));
  const protectedIds = new Set(protectedRecords.map(r => r.archiveId));
  const available = manifest.records.filter(r => !protectedIds.has(r.archiveId)).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.archiveId.localeCompare(b.archiveId));
  const selected = new Set<string>();
  if (request.maxAgeDays !== undefined) {
    const cutoff = now - Math.max(0, request.maxAgeDays) * 86400000;
    for (const r of available) if (Date.parse(r.createdAt) < cutoff) selected.add(r.archiveId);
  }
  let remaining = manifest.records.reduce((n, r) => n + r.byteLength, 0) - available.filter(r => selected.has(r.archiveId)).reduce((n, r) => n + r.byteLength, 0);
  if (request.maxTotalBytes !== undefined) for (const r of available) {
    if (remaining <= Math.max(0, request.maxTotalBytes)) break;
    if (!selected.has(r.archiveId)) { selected.add(r.archiveId); remaining -= r.byteLength; }
  }
  const candidates = available.filter(r => selected.has(r.archiveId));
  const totalBytesBefore = manifest.records.reduce((n, r) => n + r.byteLength, 0);
  const reclaimedBytes = candidates.reduce((n, r) => n + r.byteLength, 0);
  return { candidates, protected: protectedRecords, reclaimedBytes, totalBytesBefore, totalBytesAfter: totalBytesBefore - reclaimedBytes, applied: false };
}

export function applyRetention(root: string, manifestPath: string, manifest: SessionManifest, report: RetentionReport): RetentionReport {
  const requestedIds = new Set(report.candidates.map(r => r.archiveId));
  return withManifestFileLock(manifestPath, () => {
    // Re-read under the same cross-process lock used by archive writes and epoch resets.
    // A retention plan may be stale by the time it commits; never replace concurrent records.
    const current: SessionManifest = existsSync(manifestPath)
      ? JSON.parse(readFileSync(manifestPath, "utf8"))
      : manifest;
    if (current.schemaVersion !== 1 || current.sessionId !== manifest.sessionId) throw new Error("Invalid session manifest during retention");
    const candidates = current.records.filter(r => requestedIds.has(r.archiveId));
    const ids = new Set(candidates.map(r => r.archiveId));
    // Commit the index first: interruption can leave harmless orphan files, never dangling records.
    const next = { ...current, records: current.records.filter(r => !ids.has(r.archiveId)), updatedAt: new Date().toISOString() };
    atomicJson(manifestPath, next);
    for (const r of candidates) { const p = join(root, "sessions", current.safeSessionKey, r.relativePath); if (existsSync(p) && statSync(p).isFile()) unlinkSync(p); }
    const totalBytesBefore = current.records.reduce((n, r) => n + r.byteLength, 0);
    const reclaimedBytes = candidates.reduce((n, r) => n + r.byteLength, 0);
    return { ...report, candidates, reclaimedBytes, totalBytesBefore, totalBytesAfter: totalBytesBefore - reclaimedBytes, applied: true };
  });
}
