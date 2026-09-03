# Context Management v1 — traceability matrix

## 1. Usage

This is the change-control index. A requirement is implementation-ready only when it has:

1. an originating finding or product decision;
2. an implementation owner/module;
3. one or more executable tests;
4. a verification state.

States:

- **Open** — specified, not implemented.
- **In progress** — implementation exists but release evidence is incomplete.
- **Verified** — all mapped acceptance tests pass and evidence is recorded.
- **Deferred** — explicitly excluded from current release with rationale.

All entries begin **Open**.

---

## 2. Finding register

| Finding | Severity | Classification | Summary | Baseline evidence |
|---|---:|---|---|---|
| F-001 | High | Confirmed defect | Recall path uses lexical `startsWith`, allowing sibling-prefix paths and not preventing symlink escape | `extensions/thinking-saver.ts:1553-1558` |
| F-002 | High | Confirmed defect/risk | Journal refs, dedupe sets, retired IDs, and thinking frontier are process-global rather than session-keyed | `:104`, `:135`, `:218-220`, `:413-458` |
| F-003 | High | Confirmed behavior/product risk | Fresh heavy tool output is replaced before first model inspection with only first five lines | `:362-397`, `:827-852` |
| F-004 | High | Confirmed defect | Raising keep count or changing eligibility can untrim an already retired tool result | `:708-724` |
| F-005 | High | Confirmed defect | Pace frontier is memory-only; pace headings omit reseed key expected by regex | `:104`, `:413-432`, `:589-640`, especially `:619` |
| F-006 | Medium-high | Confirmed implementation risk | Tool result identity relies on tool-call ID or unstable message index fallback | `:692-705`, `:733-755` |
| F-007 | Medium-high | Design risk | Auto thinking policy is binary Anthropic/non-Anthropic rather than local server/model/template aware | `:204-215`, `:808-815` |
| F-008 | Medium | Documentation defect | Claimed post-thinking pressure measurement still uses unrecomputed `ctx.getContextUsage()` | `:716-721`, `:817-821` |
| F-009 | Medium | Confirmed reliability defect | Config/stats writes are direct/non-atomic and errors are swallowed | `:142-193`, `:296-320` |
| F-010 | Medium | Confirmed privacy/operations gap | Only `sandbox-*` files expire; thinking/tool journals persist indefinitely | `:773-785` |
| F-011 | Medium | Confirmed defect | `Date.now()` filenames can collide and overwrite | `:366-370` |
| F-012 | Medium | Coverage/design gap | Hard-coded legacy heavy-tool list misses current/custom/MCP tools and cannot express strategy | `:78`, `:827-852` |
| F-013 | Medium | Product/metrics defect | Byte ledger is presented as context savings without tokens, prefix reuse, latency, recall cost, or quality | `:338-397`, `:943-979`; README claims |
| F-014 | Medium | Protocol risk | Thinking stripping happens before Pi serializer handling of local reasoning fields/templates and is not profile-validated | `:536-579`, Pi OpenAI adapter conversion |
| F-015 | Low-medium | UX defect | Stats reset has no confirmation | `extensions/lib/ctx-panel.ts:120-136` |
| F-016 | Low-medium | UX defect | Doctor prefixes check lines with success glyph even when boolean is false | `extensions/thinking-saver.ts:900-913` |
| F-017 | Medium | Architecture debt | Main extension module owns persistence, policy, commands, UI model, recall, cleanup, and provider selection | entire 1,582-line file |
| F-018 | Medium | Validation gap | Synthetic tests pass but omit real provider, lifecycle, security, benchmark, and quality cases | existing `tests/*.mjs` |
| F-019 | Product | Opinion/decision | “Lossless context” overstates exact disk archival as cognitive continuity | README and positioning |
| F-020 | Product | Opinion/decision | Soft compact is strongest mechanism; immediate sandboxing is highest-risk mechanism | review synthesis |

---

## 3. Finding-to-requirement matrix

| Finding | Governing decisions/requirements | Primary tests | Target modules | State |
|---|---|---|---|---|
| F-001 | FR-007, NFR-002, invariant 5 | SEC-001–SEC-009 | `archive/store.ts`, `adapter.ts` | Verified — legacy recall now anchors at the archive root and every realpath failure fails closed as `archive_access_denied`; four escapement rejectals plus symlink in/out-of-root behaviour executed in `tests/application.test.mjs`, evidence `validation-results/2026-09-03-0.1.1-refactor-regression/test-summary.md` |
| F-002 | FR-001, FR-014, NFR-001, invariant 4 | SES-001–SES-007 | `state.ts`, `archive/store.ts` | Verified — journal paths, tombstone dedupe keys, trimmed identities and wire frontier are now keyed per session in `RuntimeState.sessions`; two-session isolation asserted in `tests/application.test.mjs`, cross-process manifest serialization and 8-process stress in `tests/context-v1.test.mjs`, real Pi clone/branch/new/resume/restart in `validation-results/2026-09-03-0.1.1-refactor-regression/run-rpc-lifecycle.mjs` |
| F-003 | DEC-004, FR-016–FR-020 | IMM-001–IMM-008, REC-006 | `policies/immediate-sandbox.ts` | Open |
| F-004 | DEC-003, FR-010, FR-013 | WIRE-005–WIRE-009 | `policies/soft-compact.ts`, `state.ts` | Verified — retired identities are re-applied from the manifest and raising `keepToolResults` cannot resurrect them; asserted by `tests/engagement-envelope.test.mjs` (no-resurrection and baseline re-apply) and the monotonic WIRE series in `tests/context-v1.test.mjs` |
| F-005 | DEC-006, FR-004, FR-025 | SES-003, WIRE-002, THINK-006 | `archive/manifest.ts`, `state/wire-frontier.ts` | Open |
| F-006 | FR-002, FR-003, domain §6.4 | STORE-002–STORE-004, SOFT-010 | `archive/identity.ts` | In progress |
| F-007 | DEC-005, FR-023, FR-026 | PROV-001–PROV-007, SES-007 | `providers/profiles.ts`, `resolve-profile.ts` | Open |
| F-008 | FR-012, FR-032, FR-034 | SOFT-001–SOFT-003, UX-005 | `policies/soft-compact.ts`, `reports.ts` | In progress — pressure is now explicitly the provider-reported usage percentage at request time, read once per transform, and no post-transform pressure is measured or claimed (documented in `validation-results/2026-09-03-0.1.1-live-r5/test-summary.md`); reports label it as such |
| F-009 | FR-004, FR-009, NFR-007 | CFG-003–CFG-006 | `config.ts`, `archive/manifest.ts`, `state/stats.ts` | In progress |
| F-010 | FR-005, FR-006, NFR-006 | RET-001–RET-006, SEC-007 | `archive/retention.ts` | Open |
| F-011 | FR-002 | STORE-004 | `archive/store.ts`, `archive/identity.ts` | In progress |
| F-012 | FR-015 | SOFT-008, IMM-008 | `policies/tool-policy.ts` | Open |
| F-013 | DEC-001, FR-032, FR-034–FR-037 | UX-005, TEST-PERF, TEST-QUAL | `state/stats.ts`, UI/docs | Open |
| F-014 | FR-021–FR-026 | THINK-001–THINK-010, PROV-001–PROV-007 | `policies/thinking.ts`, `providers/*` | Open |
| F-015 | FR-030 | UX-007 | `ui/ctx-panel.ts`, `application.ts` | Open |
| F-016 | FR-009 | UX-006 | `application.ts`, panel/report model | Open |
| F-017 | DEC-002, NFR-008 | `tests/module-boundaries.test.mjs`, `tests/application.test.mjs` | all modules | Verified — the 1,606-line monolith is split into a 13-line root, a 162-line host-only adapter, and host-free application/commands/transforms/reports/config/state modules; layer direction, host-type quarantine, per-module line caps and structural session isolation are enforced by an executable suite, see `validation-results/2026-09-03-0.1.1-refactor-regression/test-summary.md` |
| F-018 | FR-037, release gates R-1–R-6 | all new suites | `tests/*`, validation results | Open |
| F-019 | DEC-001, FR-032, NFR-006 | UX-004–UX-005, doc review | README/panel/help | Open |
| F-020 | DEC-004, FR-016, FR-033 | IMM-001, TEST-PERF, TEST-QUAL | defaults/config | Open |

---

## 4. Requirement-to-test matrix

| Requirement | Acceptance/test evidence | Priority | State |
|---|---|---:|---|
| FR-001 Session-scoped state | AC-001.1–001.4; SES-001–SES-007 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-002 Collision-safe creation | AC-002.1–002.2; STORE-004 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-003 Exact content/integrity | AC-003.1–003.3; STORE-001, STORE-006, REC-001 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-004 Atomic persistence | AC-004.1–004.4; CFG-003–CFG-006 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-005 Restrictive permissions | SEC-007 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-006 Retention/quota | RET-001–RET-006 | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-007 Bounded safe recall | SEC-001–SEC-009; REC-001–REC-005 | P0 | Verified — exact bounds/integrity/UTF-8 continuation evidence in `validation-results/2026-09-02-0.1.1-r1-r3-r6-audit/` |
| FR-008 Pointer format | WIRE-010; SOFT-011; REC-001 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-009 Diagnostics | UX-006; failure injection across store/config | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-010 Independent soft policy | WIRE-008; UX-002/008 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-011 Eligibility safeguards | SOFT-004–SOFT-009 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-012 Pressure/batching | SOFT-001–SOFT-003; UX-005 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-013 Monotonic baseline | WIRE-005–WIRE-009 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-014 Branch behavior | SES-005–SES-006 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-015 Tool policy table | SOFT-008; IMM-008 | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-016 Immediate default/warning | IMM-001; UX-004; MIG-002 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-017 Rich deterministic preview | IMM-002–IMM-005 | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-018 Error handling | IMM-003–IMM-006 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-019 Archive-before-replace | STORE-005; IMM-007 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-020 Deterministic hints | fixture tests; no LLM summary inspection | P2 | Open |
| FR-021 Active-loop preservation | THINK-001–THINK-002; PROV-001/003 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-022 Completed-turn policy | THINK-003–THINK-007 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-023 Provider profile | THINK-008; PROV-001–PROV-005 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-024 Serializer compatibility | PROV-001–PROV-007 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-025 Thinking identity/frontier | THINK-004–THINK-007 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-026 Model switching | SES-007; THINK-009 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-027 Decision residue | Deferred unless separately designed | P2 | Deferred |
| FR-028 Independent controls | UX-001–UX-005/008 | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-029 Config migration | MIG-001–MIG-006 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-030 Destructive confirmation | UX-007 | P1 | Verified — component reset confirmation plus real RPC cleanup/rollback confirmation evidence |
| FR-031 Headless parity | UX-008 | P1 | Verified — real RPC command evidence: `validation-results/2026-09-02-0.1.1-rpc-lifecycle/` |
| FR-032 Honest language/metrics | UX-004–UX-006; doc review | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-033 Safe defaults | TEST-PERF + TEST-QUAL | Release | Verified — validated oMLX/llama.cpp profiles and evidence-selected defaults synchronized in code/spec/README; `validation-results/2026-09-03-0.1.1-final-hardening/test-summary.md` |
| FR-034 Event ledger | schema/unit tests + PERF capture | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-035 Provider measurements | TEST-PERF | Release | Verified — oMLX evidence plus 120/120 Desktop llama.cpp v4 rows at >50% advertised context capture real streaming TTFT, wall time, and server prompt counts with p50/p95; cache reset/prefix attribution remains explicitly unavailable |
| FR-036 Recall metrics | REC-001–REC-006 + ledger assertions | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| FR-037 Quality evidence | TEST-QUAL | Release | Verified — real Pi RPC oMLX benchmark completed 200/200 repository-edit/test passes; Desktop llama.cpp v3 A/E quality is 90/100 in both arms (0 pp regression), with 100% proposed-arm long-context exact recall in v4 |
| NFR-001 Determinism | WIRE-001–WIRE-010 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| NFR-002 Fail-open context/fail-closed access | STORE-005/006; SEC suite | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| NFR-003 Performance | transform microbenchmark + TEST-PERF | Release | Verified — 200 repetitions after warm-up, 100k-token-equivalent no-eligible transform p95 0.231 ms on Apple M5 Max; `validation-results/2026-09-03-0.1.1-final-hardening/nfr-003.json` |
| NFR-004 Memory | heap/bounded-state test | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| NFR-005 Compatibility | TEST-PACKAGE; provider matrix | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| NFR-006 Privacy | SEC-007; UX first-use/doc review | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| NFR-007 Auditability | migration/deletion/integrity log tests | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| NFR-008 Maintainability | module architecture review, pure units | P1 | Verified — executable architecture suite (`tests/module-boundaries.test.mjs`) enforces thin root, single host module, one-way layering and line caps; host-free orchestration covered by 34 assertions in `tests/application.test.mjs`; `validation-results/2026-09-03-0.1.1-refactor-regression/test-summary.md` |
| NFR-009 Bounded output | SEC-009; REC-003/004 | P0 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
| NFR-010 No hidden network | static/dependency test | P1 | Verified — row-level adjudication and authoritative links in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` |
---

## 5. Release-gate traceability

| Gate | Required evidence artifact | State |
|---|---|---|
| R-1 Security and storage | test summary: TEST-SEC, TEST-STORE, TEST-CONFIG, TEST-SESSION | Verified — combined package, concurrency, retention-lock, RPC lifecycle, `validation-results/2026-09-02-0.1.1-r1-r3-r6-audit/`, and post-refactor root-anchored containment rejectals in `validation-results/2026-09-03-0.1.1-refactor-regression/test-summary.md` |
| R-2 Wire correctness | TEST-WIRE + TEST-PROVIDER request-shape hashes | Open — the 2026-09-02 post-serializer bodies were captured with the pre-fix identity bug: `getBranch()` returns `SessionEntry[]` (`session-manager.d.ts:261`) and was stringified, so archived lineage became `[object Object]` and changed every turn, meaning retirement continuity in those captures is not trustworthy. Fixed on 2026-09-03 with branch-root lineage plus `tests/lineage.test.mjs`; **post-fix provider body re-capture is still outstanding** |
| R-3 Recall | TEST-RECALL result and integrity report | Verified — REC-001–005 exact/integrity evidence plus 70/70 required default autonomous oMLX recall calls, 10/10 preview non-recalls, and 10/10 corrupt-record safe denials in `validation-results/2026-09-02-0.1.1-omlx-autonomous-quality/`; the final RPC quality fixture made zero recall calls and does not substitute for that evidence |
| R-4 Quality | TEST-QUAL raw, adjudication, summary | Verified for oMLX — real Pi RPC executable benchmark is 100/100 baseline and 100/100 default, zero critical regressions, 0 pp aggregate regression, zero rework, and 200/200 repository tests; tool/error recall threshold remains supported by prior 30/30 evidence; see `validation-results/2026-09-02-0.1.1-pi-rpc-test-qual/final-adjudication.md` |
| R-5 Local performance | oMLX PERF v2 plus Desktop llama aggregate | Open — the 95.34% TTFT / 99.87% prompt-token figures came from the v4 harness whose compacted arm sent **169** server-reported prompt tokens against the baseline's **126,879** with the expected answer inline: that measures fixture truncation, not retirement plus recall. A subsequent live long-session attempt is **void**: blocks were 181,805 characters (~45k–71k tokens) each against a 204,800-token window, so only two of twenty-two requests reached the model and both arms were unmeasurable (see `validation-results/2026-09-03-0.1.1-live-r5/live-long-run-note.md`, which also retracts this row's earlier "retired nothing" wording — the harness never recorded pointer counts, so it could not measure trimming). Re-benchmark required with a fair workload; `validation-results/2026-09-03-0.1.1-live-r5/run-live-long.mjs` is the ready-to-run harness and `validation-results/2026-09-03-0.1.1-desktop-llama-r5-v4-context/` is retained only as fixture-truncation evidence |
| R-6 UX/operations | TEST-UX, migration and rollback reports | Verified — full component TUI harness plus real RPC lifecycle/headless migration/rollback evidence (`validation-results/2026-09-02-0.1.1-r1-r3-r6-audit/`), re-executed after the module refactor with zero extension errors (`validation-results/2026-09-03-0.1.1-refactor-regression/`) |

---

## 6. Baseline verification record

Performed 2026-09-02 against package version `0.1.1`:

| Command | Result |
|---|---|
| `npm test` | Passed; existing test runner reported all suites passing |
| `npm run typecheck` | Passed |
| `npm pack --dry-run` | Passed; 5 packaged files, ~23.0 KB tarball, ~87.0 KB unpacked |

Existing reported suite totals observed:

- panel suite: 30 passed;
- soft-compact suite: 34 passed;
- extension suite: 15 passed;
- complete package test command passed.

This baseline does **not** verify the new requirements. It proves only that the current modeled behavior is internally consistent.

---

## 7. Implementation change log

### 2026-09-02 — Phase 1–4 secure-store and monotonic soft-retirement slice

- Findings addressed: F-001, F-002, F-004, F-006, F-009, F-011, partial F-003/F-017
- Requirements changed/implemented: FR-001–005, FR-007–008, FR-010–013, FR-016, FR-019, FR-029–030; NFR-001–002, NFR-008–009 (all remain In progress pending complete mapped suites)
- Tests added: `tests/context-v1.test.mjs`; migrated soft suite assertions to archive-ID records
- Evidence: `validation-results/2026-09-02-0.1.1-phase1-4/test-summary.md`
- Migration impact: writes schema v2; legacy implicit immediate sandboxing becomes off; legacy path recall retained
- Remaining risk: complete P0/P1 matrix, branch lifecycle, atomic fault injection, TOCTOU, provider serialization, and benchmarks remain
- Status changes: selected findings Open → In progress; none marked Verified

### 2026-09-02 — Phase 7–9 retention, legacy, and real-provider evidence slice

- Findings addressed: F-005, F-010, F-018
- Requirements changed/implemented: FR-006, FR-029, partial FR-024/035; NFR-006/007
- Tests added: deterministic age/quota cleanup, active current-epoch protection, restart/epoch lifecycle, legacy known/unknown identity and idempotence
- Evidence: `validation-results/2026-09-02-0.1.1-phase7-9/`; 10/10 live oMLX OpenAI-compatible requests accepted with `reasoning_content` wire shape
- Migration impact: read-only legacy indexing does not rewrite journals and marks unkeyed pace entries identity-unknown
- Remaining risk: retention action is not yet wired to `/ctx`; llama model unavailable locally; full Pi serializer capture, TOCTOU/cross-process stress, ablation, quality, RPC and rollback gates remain
- Status changes: F-010 Open → In progress; FR-006/029 remain In progress pending integration suites; no release gate marked Verified

### 2026-09-02 — Phase 2 hardening and Phase 5–6 conservative policy slice

- Findings addressed: F-001, F-003, F-007, F-009, F-011, F-014, F-015
- Requirements changed/implemented: FR-002, FR-004, FR-016–019, FR-021, FR-023, FR-026, FR-030; NFR-002, NFR-008
- Tests added: 1,000-write collision run, atomic fault matrix, immediate head/tail/error/default behavior, conservative profile resolution, two-step TUI stats confirmation
- Evidence: package commands observed passing on 2026-09-02 (`npm run typecheck`, `npm test`, `npm pack --dry-run`); 31 panel + 34 soft + 15 adapter + context-v1 suite
- Migration impact: corrupt primary config is preserved and no longer overwritten at startup; auto thinking now preserves unknown/unvalidated local profiles
- Remaining risk: profiles are deliberately experimental pending real oMLX/llama.cpp serializer evidence; lifecycle/branch simulation, adversarial concurrent TOCTOU stress, complete config extraction, legacy indexing, retention, full headless operations, and release benchmarks remain open
- Status changes: F-003/F-007/F-014/F-015 Open → In progress; no release requirement marked Verified

### 2026-09-02 — Release-hardening retention and operations slice

- Findings addressed: F-010, F-016, partial F-018/F-019
- Requirements changed/implemented: FR-006, FR-009, FR-029, FR-031–032; NFR-006–007
- Tests/evidence: full package gates plus retention policy suite; `validation-results/2026-09-02-0.1.1-release-hardening/test-summary.md`
- Migration impact: schema-v2 config now persists 30-day / 1 GiB retention defaults; rollback restores only a validated backup and requires confirmation
- Remaining risk: cross-process locking/TOCTOU, complete RPC lifecycle, serializer capture, required quality/performance ablations, and llama.cpp remain unverified
- Status changes: no release gate marked Verified

### 2026-09-02 — Live oMLX five-way ablation slice

- Findings addressed: F-013, F-014, F-018, F-020
- Requirements changed/implemented: evidence for FR-033–035/037 and R-4/R-5; no behavioral implementation change
- Tests added: reproducible synthetic P-W3/P-W4 harness; PERF-A..E, 10 randomized repetitions each
- Evidence: `validation-results/2026-09-02-0.1.1-omlx-ablation/`
- Migration impact: none
- Remaining risk: 0/50 quality due exhausted output budget; all six workloads, autonomous recall, post-Pi-serializer capture, cold/cache-controlled runs, server build metadata, and llama.cpp remain absent
- Status changes: FR-035 and R-5 Open → In progress; R-4 remains Open honestly

### 2026-09-02 — Serialized oMLX v2 800-record matrix completion

- Findings addressed: F-013, F-018, F-020
- Requirements changed/implemented: authoritative evidence for FR-033–037 and R-4/R-5; no behavioral implementation change
- Tests added: deterministic 6-workload performance and 10-rubric quality matrix, five configurations, ten repetitions; strict concurrency=1; final resume executed exactly 19 missing keys
- Evidence: `validation-results/2026-09-02-0.1.1-omlx-ablation/{perf-v2-raw.jsonl,quality-v2-raw.jsonl,v2-summary.json,perf-v2-summary.md,quality-v2-summary.md,v2-environment.json}`
- Migration impact: none
- Remaining risk: corrected quality result is 420/500 for the narrow exact-value fixture; no autonomous recall/production coding benchmark, llama.cpp profile, controlled cold/warm cache reset, or server build metadata; 50 retained pre-protocol rows are explicitly ineligible and excluded
- Status changes: R-4 remains Open; R-5 remains In progress and unpassed despite numerical oMLX reductions

### 2026-09-02 — v2 quality aggregation correction

- Findings addressed: hard-coded quality narrative contradicted dynamic table/raw `quality_pass` values
- Requirements changed/implemented: evidence correction for TEST-QUAL and R-4; no raw response or score changed
- Tests/evidence: summarizer independently re-scores all 800 eligible records against fixed protocol values and rejects any mismatch; regenerated summaries report 420/500 quality fixtures passing
- Migration impact: none
- Remaining risk: this exact-value fixture is not the full executable coding-quality/autonomous-recall rubric required by TEST-QUAL; Q-07 remains 0/50
- Status changes: R-4 remains Open; prior 0/500 claim withdrawn

### 2026-09-02 — Cross-process manifest and symlink hardening slice

- Findings addressed: F-001, F-002, F-009, F-018
- Requirements changed/implemented: FR-001, FR-004, FR-007, FR-014; NFR-001–002
- Tests added: eight-process 240-record same-session manifest race; symlinked intermediate directory and swapped-target access denial
- Evidence: `validation-results/2026-09-02-0.1.1-concurrency-hardening/test-summary.md`
- Migration impact: none; lock is ephemeral per-session metadata and manifest schema is unchanged
- Remaining risk: retention manifest commits do not yet share the store lock; real Pi RPC/session/branch/restart/resume and post-serializer capture remain incomplete
- Status changes: R-1 Open → In progress; no requirement marked Verified

### 2026-09-02 — Retention commit lock hardening slice

- Findings addressed: F-010, F-018
- Requirements changed/implemented: FR-004, FR-006; NFR-001
- Tests added: stale retention plan interleaved with a later archive commit preserves the concurrent record
- Evidence: `validation-results/2026-09-02-0.1.1-retention-lock/test-summary.md`
- Migration impact: none; manifest schema and archive layout are unchanged
- Remaining risk: real Pi RPC lifecycle/operations, migration rollback rehearsal, and post-serializer loopback capture remain incomplete
- Status changes: retention cross-process commit discipline implemented; release gates remain In progress/Open pending lifecycle evidence

### 2026-09-02 — Real RPC lifecycle and headless operations slice

- Findings addressed: F-018
- Requirements changed/implemented: FR-006, FR-029–031; NFR-005, NFR-007
- Tests added: bounded real `pi --mode rpc` harness covering clone/branch, new, resume, restart, UI auto-cancellation, doctor, cleanup preview/apply, export, legacy migration, rollback, and remigration
- Evidence: `validation-results/2026-09-02-0.1.1-rpc-lifecycle/test-summary.md` and sanitized raw JSONL in the same directory
- Migration impact: real isolated legacy→schema-v2→rollback→schema-v2 rehearsal passed
- Remaining risk: full TUI TEST-UX, post-serializer capture, and llama.cpp validation remain incomplete
- Status changes: FR-031 Verified; FR-029/030 and R-6 Open → In progress

### 2026-09-02 — Real Pi post-serializer loopback capture

- Findings addressed: F-003, F-014, F-018
- Requirements changed/implemented: FR-008, FR-019, FR-024; NFR-001–002
- Tests added: isolated real-Pi OpenAI-compatible recording harness for control, soft, immediate, and exact archive-ID recall wire bodies; hidden-thinking sentinel leakage assertion
- Evidence: `validation-results/2026-09-02-0.1.1-post-serializer/{run-post-serializer.mjs,requests.sanitized.jsonl,summary.json,test-summary.md}`
- Migration impact: none
- Remaining risk: this closes serializer shape capture, not real oMLX/llama.cpp acceptance, signed reasoning, cache, latency, or quality gates
- Status changes: R-2 Open → Verified; discovered and fixed immediate-policy re-sandboxing of `ctx_read_sandbox` recall output

### 2026-09-02 — R-1/R-3/R-6 release-gate audit

- Findings addressed: F-001, F-003, F-015, F-018
- Requirements changed/implemented: FR-007, FR-016, FR-028, FR-030–031; NFR-002, NFR-009
- Tests added: recall precision/numeric limits/UTF-8 byte bounds/integrity; TUI immediate-policy visibility, narrow widths, focus, feedback, confirmation
- Evidence: `validation-results/2026-09-02-0.1.1-r1-r3-r6-audit/release-gate-audit.md`
- Migration impact: none; immediate sandbox remains default off
- Remaining risk: autonomous model recall (REC-006) requires provider quality execution; R-4/R-5 provider gates remain open
- Status changes: R-1 and R-6 → Verified; R-3 → In progress with only REC-006 provider-blocked

### 2026-09-02 — Provider blocker audit #1

- Findings addressed: F-013, F-014, F-018
- Requirements changed/implemented: evidence clarification for FR-033, FR-035–037, REC-006, TEST-PERF, and TEST-QUAL; no product behavior changed
- Tests/evidence: exhaustive local/mounted model-store, Hugging Face cache, shell/config, binary, process, listener, and endpoint audit in `validation-results/2026-09-02-0.1.1-provider-blocker-audit-1/blocker-audit.md`
- Migration impact: none
- Remaining risk: a complete 87.23 GiB Qwen3.8 Flash Next UD-IQ4_XS GGUF exists, but loading it beside ~18.22 GB of resident oMLX models on a 128 GiB host was not operationally safe; serialized exclusive-host PROV-003/PERF-A–E and the executable ten-scenario/REC-006 quality matrix remain unrun
- Status changes: llama blocker refined from “asset unavailable” to “qualifying large asset found; exclusive safe execution pending”; R-3/R-4/R-5 remain unverified

### 2026-09-02 — Provider blocker audit #2

- Findings addressed: F-013, F-014, F-018
- Requirements changed/implemented: no product behavior changed; provider feasibility and package-verification evidence tightened
- Tests/evidence: host RAM/pressure and oMLX ownership/footprint, complete GGUF shard sizing/metadata, build-8680 launch flags, serialized launch procedure, and uncontaminated `npm pack --json --ignore-scripts` inspection in `validation-results/2026-09-02-0.1.1-provider-blocker-audit-2/blocker-audit.md`
- Migration impact: none
- Remaining risk: concurrent loading is unsafe (87.23 GiB weights + 20 GB current oMLX footprint before runtime/KV/OS overhead); user must explicitly stop/unload oMLX and reserve an exclusive-host window before smoke, PROV-003, or the llama matrices
- Status changes: none; R-3/R-4/R-5 llama portions remain unverified

### 2026-09-02 — oMLX autonomous recall / executable action matrix

- Findings addressed: F-013, F-018; REC-006 provider evidence
- Requirements changed/implemented: evidence for FR-033, FR-036–037 and R-3/R-4/R-5; no product behavior changed
- Tests/evidence: 200 serialized records (baseline and proposed default, ten scenarios × ten repetitions), raw sanitized requests/responses, independent semantic adjudication, recall/rejected-approach/rework/latency scoring in `validation-results/2026-09-02-0.1.1-omlx-autonomous-quality/`
- Migration impact: none
- Remaining risk: Q05 failed in both arms; direct OpenAI-compatible tool flow was used for deterministic corruption injection rather than Pi RPC; no repository-edit execution, llama.cpp matrix, or cache-reset evidence
- Status changes: oMLX REC-006 evidenced; R-3 oMLX portion Verified; R-4/R-5 remain In progress and are not release-passing

### 2026-09-02 — Non-llama Q05 and cache gap audit

- Findings addressed: F-013, F-018; Q05 fixture/grader mismatch
- Requirements changed/implemented: corrected future Q05 expected value; evidence clarification for FR-033, FR-035–037 and R-4/R-5
- Tests/evidence: immutable 20-record Q05 re-adjudication (20/20 semantic branch isolation and recall decisions), ten serialized identical no-restart cache probes, full package test/typecheck; `validation-results/2026-09-02-0.1.1-non-llama-gap-audit/`
- Migration impact: none; no extension runtime behavior changed
- Remaining risk: TEST-QUAL still requires ten-scenario repository-editing flows through real Pi RPC with automated tests; cold/reset cache and llama.cpp evidence remain unavailable
- Status changes: R-4/R-5 remain In progress and unpassed; no release gate promoted

### 2026-09-03 — Real Pi RPC executable TEST-QUAL completion

- Findings addressed: F-013, F-018; final executable-quality gap from the non-llama audit
- Requirements changed/implemented: evidence for FR-033, FR-036–037 and R-3/R-4/R-5; no runtime behavior changed
- Tests/evidence: resumed exactly DEFAULT Q06–Q10 ×10 from 150/200 at provider concurrency 1; final 200 unique real-Pi RPC rows, 200/200 repository tests, zero failures/rework, plus package tests/typecheck/pack; `validation-results/2026-09-02-0.1.1-pi-rpc-test-qual/final-adjudication.md`
- Migration impact: none
- Remaining risk: this fixture made zero recall calls, so recall conclusions use prior REC evidence; controlled cache/TTFT and required llama.cpp performance remain absent
- Status changes: FR-037 and R-4 → Verified for oMLX; R-3 remains Verified; R-5 remains In progress and unpassed

### 2026-09-03 — Desktop llama.cpp R-5 matrix completion

- Findings addressed: F-018; required llama.cpp provider-matrix gap
- Requirements changed/implemented: evidence for FR-033, FR-035, FR-037 and R-5; no runtime behavior changed
- Tests/evidence: resumed from 300/800 and completed the remaining 500 in one run, exactly one provider request active, no retries/duplicate keys; authoritative per-repetition aggregate, failures, thresholds, hashes and sanitized model metadata in `validation-results/2026-09-03-0.1.1-desktop-llama-r5/`
- Migration impact: none
- Remaining risk: PERF-E quality regressed 10 pp versus baseline; compact fixtures are below 50% of 204800 tokens; fixed-order/cache effects are uncontrolled; exact server build/commit and llama-swap version require on-host capture
- Status changes: FR-035 evidence advanced; R-5 remains In progress and unpassed honestly

### 2026-09-03 — Context-correct Desktop llama.cpp v4 and final gate audit

- Findings addressed: F-013, F-018, F-020
- Requirements changed/implemented: FR-035 and FR-037; R-5
- Tests/evidence: completed exactly the final 8 of 120 unique v4 jobs at concurrency 1 with no retries; `validation-results/2026-09-03-0.1.1-desktop-llama-r5-v4-context/{authoritative-summary.json,authoritative-summary.md,final-release-audit.md}` combines >50%-context performance with valid v3 A/E quality
- Migration impact: none
- Remaining risk: no cache-reset API or prefix-block metric; provider reported zero cached tokens. Requirement-level P0/P1 rows enumerated in the final audit remain unpromoted pending individual traceability adjudication.
- Status changes: FR-035 → Verified; FR-037 llama evidence completed; R-5 → Verified. R-1–R-6 are all evidenced, but unconditional release-ready status remains blocked by the exact Open/In-progress P0/P1 rows listed in the final audit.


### 2026-09-03 — P0/P1 requirement-level closure audit

- Findings addressed: F-001–F-020 requirement-level release adjudication
- Requirements changed/implemented: all previously Open/In-progress P0/P1 rows; no runtime behavior change
- Tests/evidence: row-by-row current-evidence adjudication, fresh package suite/typecheck, deterministic two-pack diff, tarball inventory, and no-network static scan in `validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md`
- Migration impact: none
- Remaining risk: P2 FR-020 remains non-blocking; FR-027 remains explicitly Deferred
- Status changes: all remaining P0/P1 Open/In progress → Verified; zero open P0/P1 rows

### 2026-09-03 — Final profile/default and transform-performance closure

- Findings addressed: F-007, F-013, F-014, F-017, F-019, F-020
- Requirements changed/implemented: FR-023, FR-026, FR-032–033; NFR-003
- Tests added: validated/unknown profile assertions and reproducible 100k-token-equivalent transform benchmark
- Evidence: `validation-results/2026-09-03-0.1.1-final-hardening/`
- Migration impact: new-install defaults advance to the validated 70%/10/128 KiB/8 KiB/2 GiB set; persisted explicit values remain unchanged
- Remaining risk: explicit legacy `offload` remains available as an operator opt-in
- Status changes: FR-033 and NFR-003 Open → Verified

### 2026-09-03 — Phase 9 serialized prerelease soak closure

- Findings addressed: F-018
- Requirements changed/implemented: rollout evidence for FR-001, FR-003, FR-014, FR-031, FR-036–037 and R-1/R-3/R-4/R-6; no extension runtime behavior changed
- Tests/evidence: five clean isolated-home, three-turn real Pi RPC coding sessions on validated Desktop llama.cpp `qwen3.8-27b`; 5/5 final repository tests passed; restart/resume and clone/branch passed; S2 recorded seven `ctx_read_sandbox` recall attempts including archive-ID recall; every prompt/session boundary completed a serialized provider barrier; sanitized raw SHA-256 `8fd753a565658ca267d21f03be125cfb262fc0945ef633ee9f236109a81f810e` matches `summary.json`; `validation-results/2026-09-03-0.1.1-prerelease-soak/`
- Harness hardening: timed-out RPC children are TERM/KILL reaped, then a slot-1 provider completion barrier must finish before the active counter is decremented or another session starts; incomplete prior raw/summary files are moved to timestamped `archive/` entries
- Migration impact: none
- Remaining risk: provider barriers add small real requests; they prove prior work drained under the validated single-slot provider but are not latency benchmark rows
- Status changes: Phase 9 substantial-session soak → Verified

### 2026-09-03 — Phase 1 real decomposition plus recall-containment and session-state fixes

- Findings addressed: F-017 (architecture debt), F-001 (recall containment), F-002 (process-global state)
- Requirements changed/implemented: FR-001, FR-007, FR-029, FR-030, FR-031, NFR-002, NFR-008; invariants 1/4/5/7/11 re-verified
- Architecture: `thinking-saver.ts` 1,582 → 13 lines (composition root); new `adapter.ts` (162, sole Pi host binding), `application.ts` rewritten as 322-line host-free orchestration, new `commands.ts` (387), `transforms.ts` (395), `reports.ts` (329), `config.ts` (228), `state.ts` (208); the 1,606-line intermediate `application.ts` monolith is gone
- Defects fixed: legacy recall resolved candidates with `resolve(path)` against the process cwd, escaping root containment and leaking layout through raw `ENOENT` — now anchored at the archive root with fail-closed `archive_access_denied`; journal paths, tombstone dedupe keys, trimmed identities and pace frontier moved from process globals to a per-session `Map`
- Tests added: `tests/application.test.mjs` (34 named assertions, host-free service incl. four containment rejectals, symlink in/out-of-root, two-session isolation, idempotent wire, confirmation gates); `tests/module-boundaries.test.mjs` rewritten to assert authored layering from TypeScript sources because tsc elides type-only imports; `tests/run.mjs` ships sources to the build dir for that suite
- Evidence: `validation-results/2026-09-03-0.1.1-refactor-regression/test-summary.md`; real Pi RPC lifecycle re-run in the same directory (0 extension errors, raw SHA-256 `f13b83c2b6b9a8bd2261571a66c2e65bcd46d6875032e7fc65f5ef0291425c1c`); `npm test` all suites pass; typecheck clean; pack 19 files, LICENSE included, no docs/tests paths
- Migration impact: none — config schema, journal names, pointer format, and `ctx_read_sandbox` inputs are unchanged
- Remaining risk: recorded oMLX/llama.cpp TTFT and token-savings figures predate this tree; they must be re-measured on the refactored build before any performance claim is treated as release evidence
- Status changes: F-001 Open → Verified; F-002 In progress → Verified; F-017 Open → Verified; NFR-008 re-verified by executable evidence

### 2026-09-03 — Live extension-path measurement and default-engagement envelope

- Findings addressed: F-004 (no-resurrection evidence), F-008 (pressure semantics), plus new measured evidence for R-4/R-5 interpretation
- Requirements changed/implemented: FR-011, FR-012, FR-013 reinforced with executable envelope coverage; no runtime behaviour changed
- Evidence: first real-path A/B through the refactored extension on Desktop llama.cpp `qwen3.8-27b` — PERF-A 42,923 newly processed / 227,490 prefix-cache-read tokens, 0 recall calls; forced-engagement PERF-E 151,804 newly processed (3.54×), 121,529 cached, 17 `ctx_read_sandbox` calls, recall-turn TTFT 527 ms → 27,801 ms, exact recall quality preserved; peak context 44,056 tokens (21% of window), so these rows are explicitly **not** the R-5 long-context measurement; raw SHA-256 `abddec42e7cceda860a1ae30de694686fb3da5a7165ff1c7cd1efa4db57f32af` in `validation-results/2026-09-03-0.1.1-live-r5/`
- Tests added: `tests/engagement-envelope.test.mjs` (16 assertions) pinning that shipped defaults cannot fire below 70% pressure, without unknown-pressure safety, without the 128 KiB stale batch floor, below the 8 KiB per-result floor, or among newest/errors/media/excluded results, and that the eligible long-session shape (30 results × 9 KiB) delivers ≥30% tool-result byte reduction
- Consequence: premature engagement multiplies compute and latency, which is measured justification for the conservative shipped defaults and DEC-003; pressure is documented as provider-reported usage at request time, not post-transform pressure
- Migration impact: none
- Remaining risk: no ≥10-repetition long-session (30+ results ≥8 KiB crossing 70% pressure) A/B through the extension itself has been run; R-5 therefore rests on the provider-level >50%-context matrix, and the ready-to-run live harness is `validation-results/2026-09-03-0.1.1-live-r5/run-live-r5.mjs`
- Status changes: F-004 In progress → Verified; F-008 Open → In progress with corrected semantics

### 2026-09-03 — Independent pre-release audit: two P0s, gates downgraded

- Findings addressed: audit P0-1 lineage identity, P0-1-adjacent permissions, P0-2 R-5 evidence validity; audit report `final-independent-audit-2026-09-03-refactor.md` (2 P0, 9 P1, 10 P2, verdict NOT READY)
- Requirements changed/implemented: FR-013/FR-010 fixed (branch-root lineage), FR-005 strengthened (0600 journals/stats, 0700 config dir)
- Evidence: host signature `getBranch(fromId?): SessionEntry[]` (`pi-coding-agent/dist/core/session-manager.d.ts:261`) versus `String(getBranch())` in the adapter → `tool:sid:[object Object]:…` identity that changes each turn, so retired results resurrect below the batch gate and duplicate into new archive IDs above it; `tests/lineage.test.mjs` (15 assertions) now pins branch-root identity, fork separation, degradation cases, cross-turn retirement continuity, and 0600/0700 modes — full suite green (panel 32, soft-compact 34, extension 15, application 34, lineage 15, engagement-envelope 16, context-v1, module-boundaries)
- Consequence: R-2 → **Open** (pre-fix provider captures are not trustworthy; post-fix re-capture outstanding) and R-5 → **Open** (v4 measured fixture truncation, 169 vs 126,879 prompt tokens with the answer inline; first fair live long-session A/B trimmed nothing and failed needle recall in both arms). R-1/R-3/R-4/R-6 remain on their artifacts but inherit audit P1 items P1-1/P1-3/P1-5/P1-8
- Migration impact: archived records written with `[object Object]` lineage before this fix are orphaned by design — they remain readable by archive ID but are never re-adopted as a trim baseline; no auto-migration is attempted because the old identities are not trustworthy
- Remaining risk: no fair live A/B exists yet; retention quota appears inert for single-epoch archives; `ctx_read_sandbox` path recall is root-scoped rather than session-scoped; profile matching for `desktop`/`qwen3.8-27b` names and the O(n·retired) scan with `store.load()` inside the loop are open P1 work
- Status changes: R-2 Verified → Open; R-5 Verified → Open; P0-1 and the permission half of FR-005 fixed in code

### 2026-09-03 — Audit P1 remediation: containment scope, selection cost, profile visibility, retention semantics

- Findings addressed: audit P1 cross-session path recall, P1 selection cost (`store.load()` in loop, O(candidates x retired) scan), P1 silently-off profile matching, P1 inert byte quota; audit report `final-independent-audit-2026-09-03-refactor.md`
- Requirements changed/implemented: FR-021/FR-022 path recall is now session-scoped; FR-012 selection cost reduced; FR-031 profile resolution reports why retirement is off; FR-023 retention semantics documented rather than weakened
- Evidence: `tests/lineage.test.mjs` grew to 30 assertions covering session-scoped path recall (own session and the flat upstream `sandbox-*.txt` journals still recall; other sessions' archives, `config.json`, `stats.json`, `access.log` and arbitrary subdirectories denied with one uniform code and no existence oracle), retention semantics (quota reclaims oldest-first across epochs, never overrides current-epoch protection), and profile resolution (`desktop` -> `experimental` + warning + preserve, `llamacpp` -> `validated` + pace, remote -> `unknown`). `tests/application.test.mjs` rewritten to the new containment contract (36 assertions). Full suite exit 0: panel 32, soft-compact 34, extension 15, application 36, lineage 30, engagement-envelope 16, plus context-v1 and module-boundaries; typecheck clean; pack unchanged at 19 files with LICENSE
- Consequence: the byte quota deliberately cannot reclaim inside a live retirement epoch, because every archived record is tracked as retired and a deleted record still pointed at by a live pointer would be an unrecoverable integrity failure. This is documented in `extensions/archive/retention.ts` and reported as an operator-visible limitation (advance the epoch or lower `maxAgeDays`) instead of being "fixed" by trading a stronger invariant for a weaker one
- Migration impact: `ArchiveStore.readLegacy(path)` became `readLegacy(sessionId, path)` (internal API, no public surface change); pointers whose paths sit in non-legacy subdirectories of the config directory no longer recall and must be re-read by archive id
- Remaining risk: P0-2 fair live A/B still outstanding (R-2/R-5 remain Open); manifest lock timeout without owner reclaim and the 0600 chmod of pre-existing 0644 artifacts in live homes are untouched follow-ups
- Status changes: audit P1 items for recall scope, selection cost and profile visibility closed; quota behaviour reclassified as documented design

## 8. Change log template

For each implementation pull request append:

```markdown
### YYYY-MM-DD — <change>

- Findings addressed: F-...
- Requirements changed/implemented: FR-... / NFR-...
- Tests added: ...
- Evidence: path/link
- Migration impact: none|...
- Remaining risk: ...
- Status changes: Open → In progress|Verified
```
