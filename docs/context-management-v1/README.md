# Context Management v1 — specification package

**Product:** `@maheidem/pi-thinking-saver`  
**Status:** Proposed  
**Review date:** 2026-09-02  
**Primary runtime target:** self-hosted OpenAI-compatible models served by oMLX and llama.cpp  
**Baseline repository commit:** `ff599d0` (working tree contains uncommitted/untracked extension work)

## Purpose

This folder is the durable, traceable handoff for hardening and validating the context-saver extension. It turns the 2026-09-02 concept and implementation review into normative requirements, an implementation sequence, a complete verification plan, and a finding-to-evidence matrix.

The package is intentionally colocated with the extension rather than under general project notes. It governs this implementation and should evolve with it.

## Document map

| Document | Purpose |
|---|---|
| [`SPEC.md`](./SPEC.md) | Normative product, behavioral, security, storage, compatibility, UX, and acceptance requirements |
| [`IMPLEMENTATION-PLAN.md`](./IMPLEMENTATION-PLAN.md) | Target architecture, module boundaries, migration sequence, rollout, and rollback |
| [`TEST-AND-VALIDATION-PLAN.md`](./TEST-AND-VALIDATION-PLAN.md) | Unit, integration, lifecycle, security, local-provider, benchmark, and release validation |
| [`TRACEABILITY.md`](./TRACEABILITY.md) | Review finding → decision → requirement → implementation surface → test mapping |
| [`REVIEW-EVIDENCE.md`](./REVIEW-EVIDENCE.md) | Baseline inventory, confirmed findings, risks, opinions, external sources, and reproducibility record |
| [`HANDOFF-PROMPT.md`](./HANDOFF-PROMPT.md) | Copy-ready implementation mandate for a fresh coding agent |

## Normative language

`MUST`, `MUST NOT`, `SHOULD`, `SHOULD NOT`, and `MAY` are used as described by RFC 2119-style conventions.

- `SPEC.md` is normative.
- `TEST-AND-VALIDATION-PLAN.md` defines the release gates for satisfying the specification.
- The implementation plan is sequencing guidance; if it conflicts with the spec, the spec wins.
- `REVIEW-EVIDENCE.md` records why requirements exist but is not itself a behavioral contract.

## Scope summary

The target product consists of two layers:

1. **Deterministic archival infrastructure** — securely stores exact content, indexes it, recalls it, enforces retention, and isolates sessions.
2. **Independent retirement policies** — decide when provider-facing context may replace exact historical content with deterministic pointers.

The initial policies are:

- stale tool-result retirement under context pressure;
- completed-turn thinking retirement for explicitly validated local model profiles;
- immediate oversized-result sandboxing, disabled by default and redesigned to preserve useful head/tail/error evidence.

## Primary product position

The extension is local-model-first. It is to be tuned and proven against oMLX and llama.cpp behavior. Anthropic is not a primary optimization target and must not distort local defaults or architecture. Forced incompatible modes must fail safely or be clearly labeled unsupported rather than silently corrupting a provider protocol.

## Key terminology

- **Canonical transcript:** Pi's persisted, unmodified session history.
- **Wire view:** the copied message list transformed by the extension before a provider request.
- **Archive:** exact bytes persisted outside the active prompt.
- **Pointer:** deterministic replacement content identifying an exact archived object.
- **Retirement:** replacing content in the wire view while retaining it in the canonical transcript and archive.
- **Frontier:** monotonic set/revision of items already retired in a session's wire view.
- **Immediate sandboxing:** interception of a fresh tool result before the model's first opportunity to inspect its full content.
- **Soft compact:** pressure-gated retirement of historical tool results after they were previously visible.
- **Thinking:** Pi `thinking` blocks and associated local-provider reasoning fields/signatures.
- **Validated profile:** an explicit model/server/template combination that passed the provider matrix in the validation plan.

## Updating this package

Every behavior-changing pull request MUST:

1. Update affected requirement or acceptance-criterion text.
2. Update [`TRACEABILITY.md`](./TRACEABILITY.md).
3. Add or update tests referenced by the changed criterion.
4. Record benchmark changes when context transformation or defaults change.
5. Preserve old configuration and archive readability or document and test a migration.
