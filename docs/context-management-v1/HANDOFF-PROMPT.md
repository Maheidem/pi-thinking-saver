# Execution handoff prompt

Copy everything inside the block below into the implementing agent's initial prompt.

```text
You are the implementation owner for the Context Management v1 hardening of the Pi extension `@maheidem/pi-thinking-saver`.

Your job is to IMPLEMENT, MIGRATE, TEST, BENCHMARK, VALIDATE, AND DOCUMENT the specification—not merely review it or propose another plan.

Repository root:
/Users/maheidem/Documents/dev/management/pi-coder-management

Extension root:
/Users/maheidem/Documents/dev/management/pi-coder-management/custom-extensions/pi-thinking-saver

Normative specification package:
/Users/maheidem/Documents/dev/management/pi-coder-management/custom-extensions/pi-thinking-saver/docs/context-management-v1

Read these files completely, in this order, before modifying code:

1. /Users/maheidem/Documents/dev/management/pi-coder-management/AGENTS.md
2. /Users/maheidem/.pi/agent/skills/pi-extension-builder/SKILL.md
3. Every reference required by that skill, especially:
   - references/UX-STANDARD.md
   - references/REFERENCE-ARCHITECTURE.md
   - references/QUALITY-GATES.md
   - references/CURRENT-EXTENSIONS-AUDIT.md
   - references/PILOT-RESULTS.md
4. Pi's installed documentation required by the skill, completely, including linked relevant docs/examples:
   - docs/extensions.md
   - docs/tui.md
   - docs/keybindings.md
   - docs/packages.md
   - docs/rpc.md when working on headless behavior
5. The complete specification package:
   - docs/context-management-v1/README.md
   - docs/context-management-v1/SPEC.md
   - docs/context-management-v1/IMPLEMENTATION-PLAN.md
   - docs/context-management-v1/TEST-AND-VALIDATION-PLAN.md
   - docs/context-management-v1/TRACEABILITY.md
   - docs/context-management-v1/REVIEW-EVIDENCE.md
6. Every extension source, test, package, and README file under `custom-extensions/pi-thinking-saver`, excluding generated dependency contents.
7. The historical note `notes/context-saver-thinking-fork.md`.

AUTHORITATIVE PRIORITY

- `SPEC.md` is the normative behavior contract.
- `TEST-AND-VALIDATION-PLAN.md` defines release acceptance.
- `TRACEABILITY.md` must remain current throughout implementation.
- `IMPLEMENTATION-PLAN.md` defines the recommended order, but the spec wins if they differ.
- `REVIEW-EVIDENCE.md` explains why requirements exist; do not mistake risks for already reproduced defects.

PRODUCT DIRECTION

This extension is designed primarily for self-hosted models served through oMLX and llama.cpp. Optimize and validate for those environments. Do not let Anthropic-specific behavior dictate the local architecture or defaults. Preserve compatibility only where safe and inexpensive. Unknown provider/model/template combinations must fall back conservatively instead of applying experimental thinking retirement.

CORE INVARIANTS — NEVER VIOLATE THESE

1. Never mutate Pi's canonical persisted transcript; transform only the provider-facing context copy.
2. Never emit an archive pointer until exact content is durably written and SHA-256 verified.
3. Once content is retired, never silently resurrect it within the same wire epoch.
4. Never share paths, dedupe sets, or frontiers across sessions or branches incorrectly.
5. File recall must remain inside the canonical archive root, including against sibling-prefix and symlink attacks.
6. If archival/state persistence fails, fail open for model context: send the original content unchanged.
7. Fail closed for file access and integrity failures.
8. Preserve active tool-loop thinking by default.
9. Unknown local provider profiles must preserve thinking.
10. Never call byte differences token, latency, cache, or quality savings.
11. Never silently overwrite corrupt config or user intent with defaults.
12. Tests must use isolated HOME directories and must never modify live `~/.pi/agent/context-saver` state.

WORKING-TREE SAFETY

This workspace may be edited by multiple sessions. Before every edit:

- inspect `git status`;
- reread the exact file from disk;
- check timestamps when appropriate;
- preserve unrelated existing changes;
- never reset, clean, checkout, or overwrite work you did not create;
- use precise edits rather than broad rewrites unless creating a new module.

Do not publish, install into the live Pi configuration, modify the user's live settings, or commit/push unless the user explicitly authorizes it. Real-provider tests may use configured local endpoints, but do not replace the live installed extension just to test it; use an isolated Pi HOME/session/package installation.

EXECUTION ORDER

Follow the phases in `IMPLEMENTATION-PLAN.md` and satisfy each exit criterion before advancing:

Phase 0 — Freeze and characterize current behavior
- Re-run baseline tests/typecheck/package audit.
- Capture golden behavior and expected-failing regressions for known defects.
- Characterize actual Pi lifecycle and OpenAI-compatible serialization.

Phase 1 — Extract pure modules without behavior changes
- Separate Pi adapter, application actions, config, archive, policies, provider profiles, state, commands, UI, and tests.
- Keep `/ctx` as the single public command.
- Keep `ctx_read_sandbox` backward compatible.

Phase 2 — Secure archive store
- Canonical path containment using realpath/path.relative or stronger handle-based safety.
- Collision-resistant immutable archives.
- SHA-256, byte/line metadata, archive IDs.
- Atomic config/stats/manifest writes, backups, error surfacing, 0700/0600 permissions.
- Archive-before-pointer transaction and bounded recall.

Phase 3 — Session state and migration
- Key state by session and branch/lineage where Pi exposes it.
- Persist monotonic frontiers and wire epochs.
- Migrate legacy config/journals safely and idempotently.
- Treat legacy pace records lacking stable IDs honestly as identity-unknown.
- Preserve legacy path recall.

Phase 4 — Correct soft compact
- Reapply baseline independently of current settings/pressure.
- Never resurrect retired results when keep/minimum/exclusions change.
- Use stable source identity including content hash.
- Correct newest-result window semantics.
- Add deterministic archive-ID/hash/head-tail pointers.
- Add explicit confirmed epoch reset.
- Replace the hard-coded heavy-tool list with explicit safe tool policies.

Phase 5 — Redesign immediate fresh-result sandboxing
- Make it a separate policy and default it OFF.
- Label it clearly as occurring before first model inspection.
- Use deterministic head + tail + omitted counts + available error/exit metadata.
- Preserve errors fully by default.
- Return original output if archival fails.

Phase 6 — Local thinking profiles
- Replace binary Anthropic/non-Anthropic inference with explicit local server/model/API/template profiles.
- Preserve active tool-loop thinking.
- Retire only completed-turn thinking for validated profiles.
- Persist stable thinking identities and frontiers.
- Validate actual request bodies after Pi's OpenAI-compatible serializer, including reasoning_content, signatures/reasoning_details, Qwen template behavior, and tool continuation.

Phase 7 — Retention, metrics, diagnostics, and UX
- Add age/quota policies and active-pointer protection.
- Add truthful metrics and provider-observed values when available.
- Make `/ctx doctor` perform real checks and report correct severity.
- Require confirmation for reset/delete/epoch-reset actions.
- Preserve TUI, print, and RPC parity.
- Disclose plaintext local archival and retention behavior.

Phase 8 — Local-provider validation/default selection
- Run ablations: disabled, soft-only, thinking-only, immediate-only, proposed combination.
- Test real oMLX and llama.cpp, not mocked behavior alone.
- Measure cache/prefix reuse, prompt processing, TTFT, total latency, recall cost, and coding-task outcomes.
- Select final defaults only from evidence.

Phase 9 — Rollout readiness
- Produce migration and rollback evidence.
- Build/test/package/load in isolation.
- Do not claim release-ready until every R-1 through R-6 gate is evidenced.

IMPLEMENTATION RULES

- Prefer pure functions for candidate selection and wire transformation.
- Use an application/action layer shared by commands and TUI.
- Human-readable Markdown may be an archive view, but never the state database.
- Use a versioned structured manifest or transactional equivalent.
- Pointers must be deterministic and based only on immutable archive fields.
- Avoid current timestamps, boot IDs, changing stats, and unstable absolute paths in pointer text.
- Do not use array indexes as sole stable source identity.
- Do not retain full archived bodies in unbounded in-memory maps.
- Do not add generated LLM summaries in v1.
- Keep the core extension network-free.
- Keep MIT/upstream attribution intact.
- Preserve backward readability of old path pointers.
- If Pi lacks a stable session/branch/message identifier, investigate documented APIs and record/test the least-risk fallback rather than guessing silently.

TEST REQUIREMENTS

Implement every P0/P1 suite in `TEST-AND-VALIDATION-PLAN.md`, including:

- sibling-prefix, traversal, symlink, TOCTOU, permission, and output-bound security tests;
- atomic-write fault injection and corruption recovery;
- same-process multi-session, `/new`, resume, restart, branch, compaction/reorder, and model-switch tests;
- monotonic wire behavior after raising keep count, changing exclusion/minimum/batch, disabling/re-enabling, and restarting;
- archive collision, duplicate tool-call ID, missing ID, content-hash, and archive-before-pointer tests;
- head/tail and tail-only diagnostic tests;
- active multi-tool thinking-loop tests;
- real Pi OpenAI-compatible serialization tests;
- TUI width/focus/feedback/confirmation and print/RPC parity;
- legacy migration and rollback rehearsal;
- package typecheck, tests, dry-run pack, tarball audit, and real isolated Pi/Jiti load.

Run all test commands from the extension directory. Preserve tests as maintainable named suites, not one enormous ad hoc script.

REAL PROVIDER VALIDATION

For oMLX and llama.cpp:

- record exact server version/commit, model, quantization, context size, API, Pi compat fields, chat template, reasoning flags, cache settings, and hardware;
- capture sanitized actual outbound request shapes after Pi serialization;
- run cold and warm cache characterization separately;
- use at least 10 measured repetitions per workload/configuration after warm-up;
- retain raw results and report p50/p95;
- do not discard failed or adverse runs without explanation;
- compare each mechanism independently to baseline;
- evaluate executable coding outcomes, not subjective impressions alone.

If one required local endpoint/model is unavailable, complete everything that does not depend on it, mark the exact release gate unverified, persist a ready-to-run validation command/procedure, and report the external blocker. Do not fabricate results and do not mark that requirement Verified.

REQUIRED RELEASE THRESHOLDS

Use the gates in `SPEC.md`. In particular:

- exact archive/pointer deterministic tests: 100%;
- no critical coding scenario may regress under proposed defaults;
- aggregate completion-rate regression must be no worse than 3 percentage points;
- tool/error recall scenarios must pass at least 95%;
- long-context local performance must show either at least 20% lower median TTFT/prefill or at least 30% fewer newly processed prompt tokens/blocks, without failing quality gates;
- no high-severity security or correctness finding may remain open.

TRACEABILITY AND EVIDENCE

As you work:

1. Update `TRACEABILITY.md` when a finding/requirement enters In progress or Verified.
2. Never mark Verified based on source inspection alone; link executable evidence.
3. Add a dated entry using the change-log template for every coherent implementation slice.
4. Store release evidence under:
   `docs/context-management-v1/validation-results/YYYY-MM-DD-<version>/`
5. Update the spec if implementation reveals a necessary contract change; document rationale and update all mappings/tests.
6. Keep README, actual defaults, config migration, command help, and panel text synchronized.

CHECKPOINT BEHAVIOR

After each phase:

- run its focused tests;
- run the full existing regression suite;
- run typecheck;
- inspect git diff and package impact;
- summarize requirements completed, evidence, regressions, and remaining risks;
- continue automatically to the next unblocked phase rather than stopping after planning.

Ask the user only when a product decision cannot be resolved from the normative documents or when an irreversible/external action requires authorization. Ordinary implementation choices should be made using the spec and recorded.

DEFINITION OF DONE

Do not say the work is complete until:

- all applicable FR/NFR entries are implemented and traceable;
- P0/P1 tests pass;
- real oMLX and llama.cpp validation evidence exists;
- R-1 through R-6 pass;
- migration and rollback are rehearsed;
- final evidence-based defaults are reflected in code, README, panel, and spec;
- package typecheck/tests/pack/isolated load pass;
- no high-severity finding remains open;
- validation artifacts and a concise final implementation report are persisted.

FINAL RESPONSE FORMAT

Report:

1. Overall status: complete, partial, or blocked.
2. Implemented behavior by phase and requirement IDs.
3. Exact files added/changed.
4. Test commands and results.
5. oMLX/llama.cpp environment and benchmark results.
6. Migration and rollback results.
7. Release-gate status R-1 through R-6.
8. Remaining risks, unverified claims, or external blockers.
9. The path to validation artifacts and updated traceability.

Begin now by reading the required documents, inspecting current working-tree state, reproducing the baseline, and then executing Phase 0. Do not stop at another review or plan.
```
