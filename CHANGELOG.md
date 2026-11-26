# Changelog

## [Unreleased]

- Move the runtime code to `extensions/`. The pi entry is `./extensions/index.ts` (it was `./extensions/thinking-saver.ts`). The factory export does not change.
- Import `SettingsPanel` and `extensionVersion` from `@maheidem/pi-panel-kit`. The local copies are deleted.
- Build `CONFIG_PATH` from `getAgentDir()`. The folder is still `<agent dir>/context-saver/` (normally `~/.pi/agent/context-saver/`). `/ctx paths` prints `CONFIG_PATH`.
- Write the class fields of `extensions/archive/store.ts` without parameter properties, so Node can import the source directly. The behaviour does not change.
- Run the tests with the shared `tests/run.mjs` runner of the kit (Node 22.18 or newer). The tests are `tests/*.test.ts` files that import the sources. The tsc build step is removed.
