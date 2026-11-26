import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

export interface ArchiveRecord {
  schemaVersion: 1; archiveId: string; sessionId: string; lineageId?: string;
  kind: "tool_result" | "thinking" | "immediate_tool_result";
  sourceIdentity: string; sourceContentSha256: string; relativePath: string;
  byteLength: number; lineCount: number; createdAt: string; toolCallId?: string;
  toolName?: string; messageTimestamp?: number; messageIndexHint?: number;
  blockIndex?: number; isError?: boolean; mediaTypes: string[]; retirementEpoch: number;
}
export interface SessionManifest { schemaVersion: 1; sessionId: string; safeSessionKey: string; createdAt: string; updatedAt: string; retirementEpoch: number; records: ArchiveRecord[]; retiredSourceIdentities: string[]; thinkingFrontierRevision: number; toolFrontierRevision: number }
export class ArchiveError extends Error { code: string; constructor(code: string, message: string) { super(message); this.code = code; } }
export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
export const safeKey = (s: string) => `${s.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64) || "session"}-${sha256(s).slice(0, 12)}`;
export type AtomicFaultPoint = "before_temp" | "during_write" | "after_write" | "before_rename" | "after_rename" | "during_backup";
export type FaultInjector = (point: AtomicFaultPoint) => void;
export function atomicJson(path: string, value: unknown, inject?: FaultInjector) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  inject?.("before_temp");
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`);
  try {
    inject?.("during_write");
    writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    inject?.("after_write");
    if (existsSync(path)) { inject?.("during_backup"); writeFileSync(`${path}.bak`, readFileSync(path), { mode: 0o600 }); }
    inject?.("before_rename"); renameSync(tmp, path); inject?.("after_rename");
  } catch (error) { try { if (existsSync(tmp)) unlinkSync(tmp); } catch {} throw error; }
}
export function withManifestFileLock<T>(manifestPath: string, action: () => T): T {
  const dir = dirname(manifestPath); mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = join(dir, ".manifest.lock"); const deadline = Date.now() + 15_000;
  while (true) {
    try { mkdirSync(lock, { mode: 0o700 }); writeFileSync(join(lock, "owner"), `${process.pid}\n`, { mode: 0o600 }); break; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
      // Reclaim only locks whose recorded process is definitely gone. Age alone is unsafe.
      try { const pid = Number(readFileSync(join(lock, "owner"), "utf8").trim()); if (Number.isInteger(pid) && pid > 0) { try { process.kill(pid, 0); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ESRCH") { unlinkSync(join(lock, "owner")); rmdirSync(lock); continue; } } } } catch {}
      if (Date.now() >= deadline) throw new ArchiveError("manifest_lock_timeout", "Timed out waiting for session manifest lock");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try { return action(); } finally { try { unlinkSync(join(lock, "owner")); } catch {} try { rmdirSync(lock); } catch {} }
}
export class ArchiveStore {
  root: string;
  private inject?: FaultInjector;
  constructor(root: string, inject?: FaultInjector) { this.root = root; this.inject = inject; mkdirSync(root, { recursive: true, mode: 0o700 }); }
  private dir(sessionId: string) { return join(this.root, "sessions", safeKey(sessionId)); }
  private manifestPath(sessionId: string) { return join(this.dir(sessionId), "manifest.json"); }
  private withManifestLock<T>(sessionId: string, action: () => T): T {
    return withManifestFileLock(this.manifestPath(sessionId), action);
  }
  load(sessionId: string): SessionManifest {
    const path = this.manifestPath(sessionId);
    if (existsSync(path)) { const m = JSON.parse(readFileSync(path, "utf8")); if (m.schemaVersion !== 1 || m.sessionId !== sessionId) throw new ArchiveError("manifest_invalid", "Invalid session manifest"); return m; }
    const now = new Date().toISOString();
    return { schemaVersion: 1, sessionId, safeSessionKey: safeKey(sessionId), createdAt: now, updatedAt: now, retirementEpoch: 1, records: [], retiredSourceIdentities: [], thinkingFrontierRevision: 0, toolFrontierRevision: 0 };
  }
  put(input: { sessionId: string; lineageId?: string; kind: ArchiveRecord["kind"]; sourceIdentity: string; content: string; toolCallId?: string; toolName?: string; messageTimestamp?: number; messageIndexHint?: number; blockIndex?: number; isError?: boolean }): ArchiveRecord {
    return this.withManifestLock(input.sessionId, () => {
    const hash = sha256(input.content); const manifest = this.load(input.sessionId);
    const identity = input.sourceIdentity.endsWith(hash) ? input.sourceIdentity : `${input.sourceIdentity}:${hash}`;
    const prior = manifest.records.find(r => r.sourceIdentity === identity);
    if (prior) { this.verify(prior, input.sessionId); return prior; }
    const archiveId = `${input.kind.slice(0, 4)}-${hash.slice(0, 20)}-${randomBytes(8).toString("hex")}`;
    const kindDir = join(this.dir(input.sessionId), input.kind === "tool_result" ? "tools" : input.kind === "thinking" ? "thinking" : "immediate");
    mkdirSync(kindDir, { recursive: true, mode: 0o700 });
    const file = join(kindDir, `${archiveId}.txt`); const fd = openSync(file, "wx", 0o600);
    try { writeFileSync(fd, input.content, "utf8"); } finally { closeSync(fd); }
    if (sha256(readFileSync(file, "utf8")) !== hash) throw new ArchiveError("archive_integrity_failed", "Archive verification failed");
    const now = new Date().toISOString();
    const record: ArchiveRecord = { schemaVersion: 1, archiveId, sessionId: input.sessionId, lineageId: input.lineageId, kind: input.kind, sourceIdentity: identity, sourceContentSha256: hash, relativePath: relative(this.dir(input.sessionId), file), byteLength: Buffer.byteLength(input.content), lineCount: input.content.split("\n").length, createdAt: now, toolCallId: input.toolCallId, toolName: input.toolName, messageTimestamp: input.messageTimestamp, messageIndexHint: input.messageIndexHint, blockIndex: input.blockIndex, isError: input.isError, mediaTypes: [], retirementEpoch: manifest.retirementEpoch };
    manifest.records.push(record); manifest.retiredSourceIdentities.push(identity); manifest.toolFrontierRevision++; manifest.updatedAt = now;
    try { atomicJson(this.manifestPath(input.sessionId), manifest, this.inject); } catch (e) { try { /* dangling immutable file is harmless and never pointed to */ } finally { throw new ArchiveError("archive_write_failed", `Manifest commit failed: ${String(e)}`); } }
    return record;
    });
  }
  verify(record: ArchiveRecord, sessionId: string) { const text = this.readRecordFile(record, sessionId); if (sha256(text) !== record.sourceContentSha256) throw new ArchiveError("archive_integrity_failed", "Archive SHA-256 mismatch"); return text; }
  getById(sessionId: string, archiveId: string) { const record = this.load(sessionId).records.find(r => r.archiveId === archiveId); if (!record) throw new ArchiveError("archive_not_found", "Archive not found"); return { record, content: this.verify(record, sessionId) }; }
  private secureRead(basePath: string, candidatePath: string) {
    let base: string;
    let real: string;
    try {
      base = realpathSync(basePath);
      real = realpathSync(candidatePath);
    } catch {
      // Fail closed with a stable code: never surface a raw ENOENT that
      // leaks resolved filesystem layout, and never read outside the root.
      throw new ArchiveError("archive_access_denied", "Path unavailable or outside the archive root");
    }
    const rel = relative(base, real);
    if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || rel.startsWith(sep)) throw new ArchiveError("archive_access_denied", "Access denied");
    let fd: number | undefined;
    try {
      fd = openSync(real, constants.O_RDONLY | constants.O_NOFOLLOW);
      const byPath = statSync(real);
      const byHandle = fstatSync(fd);
      if (byPath.dev !== byHandle.dev || byPath.ino !== byHandle.ino || byHandle.isDirectory()) throw new ArchiveError("archive_access_denied", "Archive changed during access");
      return readFileSync(fd, "utf8");
    } finally { if (fd !== undefined) closeSync(fd); }
  }
  private readRecordFile(record: ArchiveRecord, sessionId: string) { return this.secureRead(this.dir(sessionId), resolve(this.dir(sessionId), record.relativePath)); }
  /**
   * Path recall for pointers that embed a sandbox path (upstream behaviour).
   *
   * Resolution is session-scoped: a caller may only read inside its own session
   * directory, or the shared `legacy/` tree that upstream wrote before this
   * extension existed. Anchoring at the archive root alone let one session read
   * another session's archived output and root-level operational files
   * (`config.json`, `stats.json`, `access.log`) through this entry point, which
   * takes no session id of its own — a cross-session confidentiality leak.
   * Everything else fails closed with the same stable code, so no oracle for
   * file existence or layout is exposed.
   */
  readLegacy(sessionId: string, path: string) {
    const sessionDir = resolve(this.dir(sessionId));
    const legacyDir = resolve(join(this.root, "legacy"));
    const rootDir = resolve(this.root);
    const candidate = resolve(this.root, path);
    if (candidate === sessionDir || candidate.startsWith(sessionDir + sep)) return this.secureRead(sessionDir, candidate);
    if (candidate === legacyDir || candidate.startsWith(legacyDir + sep)) return this.secureRead(legacyDir, candidate);
    // Upstream wrote flat `sandbox-*.txt` journals directly in the config
    // directory, so those stay recallable. Thinking journals are flat too
    // (`thinking-<sessionId>.md`) and the offload tombstone points at them, so
    // a session must be able to read its OWN — but never another session's.
    // Nothing else at root level is readable through this entry point.
    if (dirname(candidate) === rootDir) {
      const name = basename(candidate);
      if (/^sandbox-.*\.txt$/.test(name)) return this.secureRead(rootDir, candidate);
      if (name === `thinking-${basename(sessionId)}.md`) return this.secureRead(rootDir, candidate);
    }
    throw new ArchiveError("archive_access_denied", "Path unavailable or outside the archive root");
  }
  resetEpoch(sessionId: string) { return this.withManifestLock(sessionId, () => { const m = this.load(sessionId); m.retirementEpoch++; m.retiredSourceIdentities = []; m.toolFrontierRevision++; m.updatedAt = new Date().toISOString(); atomicJson(this.manifestPath(sessionId), m, this.inject); return m.retirementEpoch; }); }
}
