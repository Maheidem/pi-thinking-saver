# AGENTS.md — @maheidem/pi-thinking-saver

This repo is the pi extension "Context Saver" (exact-content archive and recall of pi context). Its command is `/ctx` (see `extensions/metadata.ts`).
It follows the pi extension standard of the `pi-extension-builder` skill.

## Rules for a change

- Keep `extensions/index.ts` as wiring only. Put behaviour in `extensions/application.ts` and domain modules.
- Import UI parts from `@maheidem/pi-panel-kit`. Do not copy kit files into `extensions/ui/`.
- Get the config path from `getAgentDir()`. Export it as `CONFIG_PATH` from `extensions/config.ts`.
- Put all tests in `tests/`. `npm test` runs `tests/run.mjs` and never starts a live pi.
- Keep `.planning/` out of git.

## Domain facts

- Only `extensions/adapter.ts` binds to the pi host. `extensions/config.ts` imports only `getAgentDir()` from the host. `tests/module-boundaries.test.ts` checks these limits and the line caps of each module.
- The command is `/ctx` and the tool is `ctx_read_sandbox`. Keep both names and the tool parameters.
- The hooks are `context`, `tool_result`, `session_start` and `session_shutdown`.
- The data folder is `<agent dir>/context-saver/`. Keep the folder name: old sandbox files and archives must stay readable.
- `config.json` on disk is a flat v2 document. Keep the archive format (`sessions/<key>/manifest.json` with SHA-256 records).
- Node imports the sources in the tests with type stripping. Use erasable TypeScript syntax only (no parameter properties, no enums). `erasableSyntaxOnly` in `tsconfig.json` checks this.
- The test files in `tests/` start with `// @ts-nocheck`, because they were untyped scripts. Add types before you remove that line.
- The design documents are in `docs/context-management-v1/`.

## Release steps

1. Run `npm run typecheck` and `npm test`.
2. Run `npm version <minor|patch> --no-git-tag-version` and add a `## [x.y.z]` section to `CHANGELOG.md`.
3. Commit, then tag `vX.Y.Z`.
4. The owner pushes and runs `npm publish` with the OTP.
5. The owner runs `pi install npm:@maheidem/pi-thinking-saver@<x.y.z>` and checks the version of the store copy.
