# Context Management v1 — implementation plan

## 1. Delivery strategy

Implement in small, reversible slices. Do not combine UI redesign, persistence migration, context-policy changes, and default changes in one patch. The canonical Pi transcript is the rollback boundary: every phase must preserve it.

Recommended sequence:

1. Freeze and characterize current behavior.
2. Extract pure domain modules without changing behavior.
3. Build secure archive storage and session state.
4. Migrate recall and pointers.
5. Correct soft compact and make retirement monotonic.
6. Redesign immediate sandboxing and disable it by default.
7. Introduce local provider profiles and completed-turn thinking policy.
8. Add metrics, retention, diagnostics, and UI.
9. Run local-provider ablations and choose defaults.
10. Roll out behind migration and rollback controls.

Every phase has an explicit exit criterion below.

---

## 2. Target source layout

```text
custom-extensions/pi-thinking-saver/
  extensions/
    index.ts                         # thin Pi adapter only
    application.ts                   # action orchestration shared by TUI/commands
    config.ts                        # schema, defaults, normalization, migration
    types.ts                         # closed domain types
    archive/
      store.ts                       # transactional exact-content store
      manifest.ts                    # schema and session manifest operations
      identity.ts                    # source/archive IDs and hashes
      containment.ts                 # realpath/path.relative security
      retention.ts                   # quota, age, dry-run and apply cleanup
      legacy.ts                      # old journal/path compatibility
    policies/
      soft-compact.ts                # pure historical tool retirement
      immediate-sandbox.ts           # pure head/tail preview policy
      thinking.ts                    # pure completed-turn retirement
      tool-policy.ts                 # canonical tool matching/policy table
    providers/
      profiles.ts                    # validated local profile registry
      resolve-profile.ts             # model/api/template matching
      wire-inspection.ts             # optional test/diagnostic capture helpers
    state/
      session-state.ts               # state keyed by session/lineage/epoch
      wire-frontier.ts               # monotonic retired baseline
      stats.ts                       # typed honest metrics/events
    recall-tool.ts                   # archive-ID and legacy-path recall adapter
    commands.ts                      # nested `/ctx` command parser/actions
    ui/
      ctx-panel.ts
      panel-model.ts
  tests/
    unit/
    integration/
    lifecycle/
    security/
    provider/
    fixtures/
    benchmark/
  docs/context-management-v1/
```

The exact names may change, but these boundaries must remain:

- Pi event registration must not own business logic.
- TUI must not mutate globals directly.
- persistence must not depend on Markdown parsing;
- policy functions must be testable with explicit messages/config/state;
- provider profile resolution must be separate from retirement mechanics.

---

## 3. Core interfaces

### 3.1 Archive store

```ts
interface ArchiveStore {
  initializeSession(input: SessionDescriptor): Promise<SessionArchive>;
  put(input: PutArchiveInput): Promise<ArchiveRecord>;
  getById(session: SessionDescriptor, archiveId: string): Promise<VerifiedArchive>;
  getLegacyPath(path: string): Promise<VerifiedOrLegacyArchive>;
  hasSource(session: SessionDescriptor, sourceIdentity: string): Promise<boolean>;
  commitFrontier(input: FrontierCommit): Promise<FrontierSnapshot>;
  getFrontier(session: SessionDescriptor): Promise<FrontierSnapshot>;
  cleanup(input: CleanupRequest): Promise<CleanupReport>;
  diagnose(session?: SessionDescriptor): Promise<ArchiveDiagnostics>;
}
```

`put()` must be idempotent by source identity plus content hash. If the same nominal source identity appears with different bytes, it must create a distinct record and report an identity collision rather than overwrite.

### 3.2 Policy result

```ts
interface PolicyTransformResult {
  messages: ContextMessage[];
  changed: boolean;
  proposedArchives: ProposedArchive[];
  proposedFrontier: FrontierDelta;
  diagnostics: PolicyDiagnostic[];
  measurements: TransformationMeasurement;
}
```

Use a two-stage operation:

1. Policy proposes selected content and replacement pointers.
2. Application persists and verifies archives, commits the frontier, then applies replacements.

If any required archive fails, preserve the corresponding original content.

### 3.3 Provider profile

```ts
interface ProviderProfileResolver {
  resolve(model: PiModelDescriptor): ResolvedProfile;
}

type ResolvedProfile =
  | { state: "validated"; profile: LocalReasoningProfile }
  | { state: "experimental"; profile: LocalReasoningProfile; warning: string }
  | { state: "unknown"; fallback: "preserve-thinking"; reason: string };
```

### 3.4 Settings action layer

Panel and command handlers must call one action surface:

```ts
interface ContextSaverActions {
  getSnapshot(ctx: ActionContext): Promise<ControlPanelSnapshot>;
  updateSetting(input: UpdateSetting): Promise<ActionResult>;
  resetStatistics(input: ConfirmedAction): Promise<ActionResult>;
  resetWireEpoch(input: ConfirmedAction): Promise<ActionResult>;
  cleanup(input: CleanupAction): Promise<ActionResult>;
  doctor(ctx: ActionContext): Promise<DoctorReport>;
}
```

---

## 4. Phase plan

## Phase 0 — Baseline freeze and characterization

### Work

- Record hashes and package version from `REVIEW-EVIDENCE.md`.
- Preserve current tests as legacy behavior tests.
- Add golden fixtures for:
  - current immediate sandbox summary;
  - current soft pointer;
  - offload tombstone;
  - pace tombstone;
  - existing config and stats files.
- Capture actual outbound OpenAI-compatible request bodies from Pi for the active oMLX model.
- Record current behavior for `/new`, `/resume`, branch navigation, model switching, and restart.

### Exit

- Existing behavior is reproducible without reading implementation internals.
- Known failures are captured as expected-failing regression tests, not normalized as correct behavior.

## Phase 1 — Pure-module extraction

### Work

- Move config, stats, sizing, serialization, policy selection, and panel-model construction into modules.
- Preserve public `/ctx` and `ctx_read_sandbox` behavior.
- Eliminate module-global mutable policy variables in favor of an application state object.
- Keep current defaults during this phase.

### Exit

- Existing tests pass unchanged.
- New pure-unit tests cover message selection and formatting.
- `extensions/index.ts` is a thin registration adapter.

## Phase 2 — Secure archive store

### Work

- Implement safe archive root creation with `0700`.
- Implement collision-safe files with `0600`.
- Implement SHA-256, byte length, line count, and immutable archive records.
- Implement atomic manifest/config/stats persistence.
- Implement canonical containment with `realpath` and `path.relative`.
- Add archive-ID reads and bounded output.
- Add fault injection points for tests.

### Exit

- TEST-SEC and TEST-STORE suites pass.
- No content replacement occurs before durable verification.
- Existing path pointers remain readable through legacy mode.

## Phase 3 — Session state and migration

### Work

- Key state by session ID and lineage where available.
- Add retirement epochs and monotonic frontiers.
- Implement legacy file discovery/indexing.
- Treat old `## Turn @` records as identity-unknown.
- Migrate config atomically and issue one-time report.
- Set immediate sandboxing off for migrated installations unless explicitly opted in under the chosen migration policy.

### Exit

- `/new`, resume, restart, and branch tests pass.
- Two simultaneous logical sessions cannot share retirement state.
- Migration and rollback rehearsal passes on a copied legacy directory.

## Phase 4 — Soft-compact correction

### Work

- Reimplement selection as a pure policy.
- Compute keep window with documented semantics over all relevant results.
- Archive and verify all selected records before committing a frontier.
- Reapply retired baseline independently of current eligibility settings.
- Add explicit confirmed epoch reset.
- Introduce per-tool policies.
- Improve pointers to include archive ID, hash, head/tail excerpt, line count, and direct recall.

### Exit

- All TEST-SOFT, TEST-WIRE, and TEST-LIFECYCLE cases pass.
- Increasing keep/exclusion/minimum thresholds does not resurrect retired content.
- Identical input and state produce byte-identical output.

## Phase 5 — Immediate sandbox redesign

### Work

- Create separate config and UI section.
- Default off.
- Implement head/tail preview and available error/exit metadata.
- Preserve errors by default.
- Apply archive-before-replace transaction.
- Replace hard-coded heavy-tool allowlist with explicit tool policy table.

### Exit

- Tail-only diagnostics remain visible in fixtures.
- Archive failure returns the original result.
- Immediate mode cannot be mistaken for historical soft compact in UI or stats.

## Phase 6 — Local thinking profiles

### Work

- Replace Anthropic/non-Anthropic binary policy with local profile registry.
- Conservative unknown fallback: preserve thinking.
- Preserve active tool-loop thinking by default.
- Retire only completed turns for validated profiles.
- Persist block identities/frontier in manifest.
- Capture transformed messages through Pi's real OpenAI serializer.
- Create initial profiles only after test evidence for:
  - oMLX + the currently used Qwen model/config;
  - llama.cpp + one Qwen thinking template;
  - llama.cpp + gpt-oss or another signed-reasoning model if used.

### Exit

- TEST-PROVIDER passes for every profile marked validated.
- No unknown profile auto-retires thinking.
- Restart/model-switch tests preserve baseline and protocol validity.

## Phase 7 — Retention, metrics, diagnostics, UX

### Work

- Add quotas, age policy, dry-run cleanup, manual session deletion.
- Prevent deletion of active pointer targets.
- Add honest event metrics and provider-observed fields.
- Add exact doctor checks.
- Add confirmations for destructive actions.
- Add first-use privacy notice.
- Expose active profile, epoch, disk usage, integrity, and last error.
- Update README terminology.

### Exit

- TEST-OPS and TEST-UX pass in TUI and print/RPC modes.
- No UI label calls byte counts tokens or measured latency.

## Phase 8 — Local-provider validation and default selection

### Work

Run the complete ablation matrix from `TEST-AND-VALIDATION-PLAN.md`:

1. baseline extension disabled;
2. soft compact only;
3. completed-turn thinking only;
4. immediate sandbox only;
5. proposed combination.

Collect warm and cold cache measurements and coding-task results. Adjust thresholds based on evidence. Do not tune solely for synthetic large-output fixtures.

### Exit

- Release gates R-1 through R-6 pass.
- Final defaults and validated profiles are recorded with evidence artifact paths.

## Phase 9 — Rollout

### Work

- Publish a prerelease first.
- Enable migration report and reversible master switch.
- Keep archive reader available when transformations are disabled.
- Monitor integrity, persistence errors, autonomous recall, and context/performance metrics.
- Promote only after real-session soak testing.

### Exit

- At least five substantial local coding sessions complete without archive, lifecycle, or protocol error.
- Rollback is rehearsed without losing canonical session data or recall access.

---

## 5. Detailed algorithm guidance

## 5.1 Context transformation transaction

For each `context` event:

1. Resolve session and lineage.
2. Load validated config and session frontier.
3. Resolve local provider profile.
4. Deep-clone or rely on Pi's documented context copy, but never mutate canonical objects outside the event.
5. Reapply baseline pointers from persisted retired identities.
6. Ask each enabled policy for new candidates.
7. Archive new candidates using idempotent immutable writes.
8. Verify hashes.
9. Commit frontier atomically.
10. Apply new pointers.
11. Emit metrics and warnings.
12. Return transformed messages only if changed.

If steps 7–9 fail for an item, leave that item original. A partial batch may either:

- fail entirely and preserve all new candidates; or
- commit verified items only if the frontier format explicitly supports partial success.

Atomic whole-batch behavior is preferred for predictable cache epochs.

## 5.2 Pointer stability

Pointer bytes must depend only on immutable archive record fields. They must not contain:

- current date/time;
- boot ID;
- changing statistics;
- mutable absolute root when archive ID is sufficient;
- context percentage;
- current config values.

## 5.3 Keep-window semantics

Recommended sequence:

1. Collect all tool results in wire order.
2. Mark the absolute newest result protected.
3. Mark the newest configured N results protected.
4. Mark errors/media/exclusions/active-loop results protected.
5. Apply size threshold to remaining candidates.
6. Reapply all historical baseline retirements first, even if settings now protect them.
7. Consider only never-retired candidates for frontier advancement.

The UI must say “newest tool results,” not “newest eligible large results.”

## 5.4 Epoch reset

An epoch reset intentionally allows a different historical wire representation. It must:

- show how many pointers/content regions will change;
- preserve archives;
- increment `retirementEpoch`;
- clear frontier only after confirmation;
- log the action;
- warn that the next provider request may require broad prefill.

## 5.5 Cleanup

Cleanup runs against immutable records and references:

1. inventory archive records and actual files;
2. identify active manifests and pointer targets;
3. mark candidates by age/quota;
4. protect active references;
5. show dry-run summary;
6. delete atomically where possible;
7. update manifest/tombstone status;
8. report reclaimed disk bytes separately from context metrics.

---

## 6. UI changes

Recommended panel sections:

```text
Context Saver
  Runtime
    master transformations
    active session
    wire epoch
    local provider profile
    context estimate

  Historical tool retirement
    enabled
    trigger
    keep newest
    batch
    minimum
    tool policies

  Completed-turn thinking
    enabled
    profile policy
    completed turns kept
    batch
    unknown-profile fallback

  Immediate fresh-result sandbox
    enabled [Experimental]
    general threshold
    read threshold
    head lines
    tail lines

  Storage
    archive path
    disk use / quota
    retention
    integrity
    cleanup

  Evidence
    source bytes archived
    pointers emitted
    recalls / failures
    provider cache metrics
    benchmark profile/version
```

The panel should remain one command, `/ctx`. Nested commands should map to the same action layer.

---

## 7. Configuration schema and migration

Use an explicit schema version:

```json
{
  "schemaVersion": 2,
  "enabled": true,
  "softCompact": {
    "enabled": true,
    "atPercent": 70,
    "keepToolResults": 10,
    "batchBytes": 131072,
    "minBytes": 8192
  },
  "thinking": {
    "enabled": true,
    "mode": "profile",
    "keepCompletedTurns": 1,
    "batchBytes": 131072,
    "unknownProfile": "preserve"
  },
  "immediateSandbox": {
    "enabled": false,
    "generalThresholdBytes": 10240,
    "readThresholdBytes": 51200,
    "headLines": 8,
    "tailLines": 12,
    "preserveErrors": true
  },
  "storage": {
    "maxAgeDays": 30,
    "maxTotalBytes": 2147483648,
    "maxRecallBytes": 262144
  },
  "toolPolicies": []
}
```

The listed numerical values are candidates until benchmark promotion.

---

## 8. Rollout and rollback

## Rollout

1. Tag the pre-migration release.
2. Back up representative live archive/config directories.
3. Release as a prerelease version.
4. Run migration in inspect/dry-run mode where possible.
5. Install and `/reload` only after tests pass.
6. Run `/ctx doctor` and one exact recall.
7. Run one short local model session with transformations disabled.
8. Enable soft compact only.
9. Enable validated thinking profile after observing wire capture.
10. Leave immediate sandboxing off unless explicitly testing it.

## Rollback

1. `/ctx off` to stop new transformations.
2. Keep recall tool loaded while active transcripts contain pointers.
3. Export doctor/migration report.
4. Restore previous config only after backing up schema-v2 state.
5. Do not delete new archives during rollback.
6. If reverting the package, install a compatibility reader or wait until no active session relies on archive-ID pointers.

---

## 9. Definition of done

Implementation is done only when:

- all normative acceptance criteria are linked in `TRACEABILITY.md`;
- all required test groups pass;
- release-gate evidence is persisted under a dated validation-results folder;
- README and `/ctx` agree with actual defaults;
- package typecheck, tests, dry-run pack, and real Pi/Jiti load pass;
- migration and rollback are demonstrated;
- no high-severity finding remains unresolved;
- final local provider profiles and defaults cite measured evidence.
