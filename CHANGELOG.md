# Changelog

## [0.4.0]

- Move the runtime code to `extensions/`. The pi entry is `./extensions/index.ts` (it was `./extensions/thinking-saver.ts`). The factory export does not change.
- Import `SettingsPanel` and `extensionVersion` from `@maheidem/pi-panel-kit`. The local copies are deleted.
- Build `CONFIG_PATH` from `getAgentDir()`. The folder is still `<agent dir>/context-saver/` (normally `~/.pi/agent/context-saver/`). `/ctx paths` prints `CONFIG_PATH`.
- Write the class fields of `extensions/archive/store.ts` without parameter properties, so Node can import the source directly. The behaviour does not change.
- Run the tests with the shared `tests/run.mjs` runner of the kit (Node 22.18 or newer). The tests are `tests/*.test.ts` files that import the sources. The tsc build step is removed.
- Register `/ctx` with `COMMAND_NAME` from `extensions/metadata.ts`. The command name does not change.
- Pin the dev host packages to pi 1.6.1. Set `engines.node` to `>=18`. The tsconfig is strict with NodeNext resolution.
- Order the README sections: Install, Usage, Configuration, Development, License. Add `AGENTS.md`.
