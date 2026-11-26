import { ArchiveStore } from "../extensions/archive/store.ts";
const [root, session, worker, count] = process.argv.slice(2);
const store = new ArchiveStore(root);
for (let i = 0; i < Number(count); i++) store.put({ sessionId: session, kind: "tool_result", sourceIdentity: `worker-${worker}-${i}`, content: `content-${worker}-${i}` });
