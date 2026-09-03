import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { sha256 } from "./store.ts";

export interface LegacyEntry { kind:"tool_result"|"thinking"; sourceIdentity?:string; identityKnown:boolean; contentSha256:string; heading:string }
/** Read-only legacy journal indexing. It never rewrites the source and honestly marks pace headings without IDs unknown. */
export function indexLegacyJournal(path:string): LegacyEntry[] {
  const text=readFileSync(path,"utf8");
  const kind = basename(path).startsWith("tools-") ? "tool_result" : "thinking";
  const chunks=text.split(/(?=^## )/m).filter(x=>x.startsWith("## "));
  return chunks.map(chunk=>{
    const heading=chunk.split("\n",1)[0];
    const tool=heading.match(/^## Result (\S+)/);
    const turn=heading.match(/^## Turn (\S+) @/);
    const key=tool?.[1] ?? turn?.[1];
    return { kind, sourceIdentity:key ? `legacy:${kind}:${key}:${sha256(chunk)}` : undefined, identityKnown:Boolean(key), contentSha256:sha256(chunk), heading };
  });
}
