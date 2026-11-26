// @ts-nocheck -- this file was an untyped .mjs script. Its logic is kept as is; add types before you remove this line.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, chmodSync, statSync, renameSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArchiveStore, ArchiveError, atomicJson } from "../extensions/archive/store.ts";
import { pointer, selectSoftCandidates, sourceIdentity } from "../extensions/policies/soft-compact.ts";
import { immediatePointer, shouldSandboxImmediate } from "../extensions/policies/immediate-sandbox.ts";
import { resolveProfile } from "../extensions/providers/profiles.ts";
import { planRetention, applyRetention } from "../extensions/archive/retention.ts";
import { indexLegacyJournal } from "../extensions/archive/legacy.ts";
import { boundedRecall } from "../extensions/archive/recall.ts";
const root=mkdtempSync(join(tmpdir(),"ctx-v1-")); const store=new ArchiveStore(root);
const input={sessionId:"A",kind:"tool_result",sourceIdentity:"tool:A:root:id",content:"head\nmiddle\ntail",toolCallId:"id",toolName:"bash"};
const r=store.put(input); assert.equal(store.getById("A",r.archiveId).content,input.content); assert.equal(store.put(input).archiveId,r.archiveId); assert.equal(statSync(join(root,"sessions")).mode&0o077,0);
const compactPointer=pointer(r,input.content);
assert.match(compactPointer,/Preserved-Content-Head: head\nArchive-ID: .*\nIntegrity: sha256-verified[\s\S]*\nPreserved-Content-Tail: tail$/);
assert(compactPointer.indexOf("Preserved-Content-Tail") > compactPointer.indexOf("Recall:"),"decisive tail content must remain the pointer's most recent context");
assert.throws(()=>store.getById("B",r.archiveId),e=>e instanceof ArchiveError&&e.code==="archive_not_found");
const outside=join(root,"..","ctx-secret"); writeFileSync(outside,"secret"); assert.throws(()=>store.readLegacy("sess-a", outside),e=>e.code==="archive_access_denied");
const link=join(root,"escape"); symlinkSync(outside,link); assert.throws(()=>store.readLegacy("sess-a", link),e=>e.code==="archive_access_denied");
// A symlinked intermediate directory and a swapped target must both fail closed.
const nestedOutside=join(root,"..","ctx-outside-dir"); mkdirSync(nestedOutside,{recursive:true}); writeFileSync(join(nestedOutside,"body"),"secret"); symlinkSync(nestedOutside,join(root,"linked-dir")); assert.throws(()=>store.readLegacy("sess-a", join(root,"linked-dir","body")),e=>e.code==="archive_access_denied");
const swap=join(root,"swap"); writeFileSync(swap,"inside"); renameSync(swap,`${swap}.old`); symlinkSync(outside,swap); assert.throws(()=>store.readLegacy("sess-a", swap),e=>e.code==="archive_access_denied"); rmSync(swap); renameSync(`${swap}.old`,swap);
const candidates=[0,1,2,3].map(index=>({index,id:String(index),name:"bash",text:`r${index}`,bytes:10,isError:false,hasMedia:false}));
const policy={enabled:true,atPercent:50,keepToolResults:2,batchBytes:10,minBytes:1,excluded:new Set()};
let s=selectSoftCandidates(candidates,policy,80,new Set(),"A"); assert.deepEqual(s.fresh.map(x=>x.index),[0,1]);
const retired=new Set([sourceIdentity("A",undefined,candidates[0])]); s=selectSoftCandidates(candidates,{...policy,enabled:false,keepToolResults:4},0,retired,"A"); assert.deepEqual(s.baseline.map(x=>x.index),[0]);
const collisionStore=new ArchiveStore(join(root,"collisions"));
const writes=await Promise.all(Array.from({length:1000},(_,i)=>Promise.resolve().then(()=>collisionStore.put({sessionId:"C",kind:"tool_result",sourceIdentity:`source-${i}`,content:`same-time-${i}`}))));
assert.equal(new Set(writes.map(x=>x.archiveId)).size,1000); assert.equal(collisionStore.load("C").records.length,1000);
// Independent processes must serialize read-modify-write manifest commits without lost updates.
const processRoot=join(root,"process-race"), workers=8, perWorker=30;
const children=Array.from({length:workers},(_,i)=>new Promise((resolve,reject)=>{ const child=spawn(process.execPath,[join(import.meta.dirname,"concurrent-store-worker.mjs"),processRoot,"shared",String(i),String(perWorker)]); let stderr=""; child.stderr.on("data",x=>stderr+=x); child.on("error",reject); child.on("exit",code=>code===0?resolve():reject(new Error(`worker ${i} exited ${code}: ${stderr}`))); }));
await Promise.all(children); const raced=new ArchiveStore(processRoot).load("shared"); assert.equal(raced.records.length,workers*perWorker); assert.equal(new Set(raced.records.map(x=>x.sourceIdentity)).size,workers*perWorker);
const atomicPath=join(root,"atomic","state.json"); atomicJson(atomicPath,{revision:1});
for (const point of ["before_temp","during_write","after_write","during_backup","before_rename","after_rename"]) {
  try { atomicJson(atomicPath,{revision:2},p=>{if(p===point) throw new Error(point)}); } catch {}
  assert.doesNotThrow(()=>JSON.parse(readFileSync(atomicPath,"utf8")),point);
}
const immediate={enabled:true,generalThresholdBytes:5,readThresholdBytes:5,headLines:2,tailLines:2,preserveErrors:true};
assert.equal(shouldSandboxImmediate(immediate,{toolName:"bash",text:"long enough",isError:true}),false);
assert.equal(shouldSandboxImmediate(immediate,{toolName:"custom",text:"long enough",isError:false}),true);
const ir=store.put({sessionId:"A",kind:"immediate_tool_result",sourceIdentity:"immediate",content:"h1\nh2\nmiddle\nt1\nt2",toolName:"custom"});
const ip=immediatePointer(ir,{toolName:"custom",text:"h1\nh2\nmiddle\nt1\nt2",isError:false,details:{exitCode:0}},immediate);
assert.match(ip,/h1\nh2[\s\S]*t1\nt2/); assert.match(ip,/Omitted: 1 lines/); assert.match(ip,/before first model inspection/);
// Recall precision, limits, UTF-8 integrity, continuation, and malformed bounds.
const recallBody=Array.from({length:2505},(_,i)=>`line-${i+1}-😀`).join("\n");
const exact=boundedRecall(recallBody,120,3); assert.equal(exact.text,"line-120-😀\nline-121-😀\nline-122-😀"); assert.equal(exact.nextOffset,123); assert.equal(exact.returnedBytes,Buffer.byteLength(exact.text));
const limited=boundedRecall(recallBody,1,999999); assert.equal(limited.endLine,2000); assert.equal(limited.nextOffset,2001); assert.equal(limited.capped,true);
const byteLimited=boundedRecall(`${"😀".repeat(70_000)}\ntail`,1,2); assert.equal(byteLimited.text,""); assert.equal(byteLimited.nextOffset,1); assert.equal(byteLimited.capped,true); assert.doesNotMatch(byteLimited.text,/�/);
const beyond=boundedRecall("a\nb",99,2); assert.equal(beyond.text,""); assert.equal(beyond.nextOffset,undefined);
for (const bad of [0,-1,1.5,Number.NaN,Number.POSITIVE_INFINITY,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>boundedRecall("x",bad,1),/offset must be a positive integer/);
for (const bad of [0,-1,1.5,Number.NaN,Number.POSITIVE_INFINITY,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>boundedRecall("x",1,bad),/limit must be a positive integer/);
const corrupt=store.put({sessionId:"A",kind:"tool_result",sourceIdentity:"corrupt",content:"trusted"}); const corruptPath=join(root,"sessions",store.load("A").safeSessionKey,corrupt.relativePath); writeFileSync(corruptPath,"tampered"); assert.throws(()=>store.getById("A",corrupt.archiveId),e=>e.code==="archive_integrity_failed");
assert.equal(resolveProfile({provider:"unknown",api:"openai-completions",id:"Qwen"}).state,"unknown");
assert.equal(resolveProfile({provider:"omlx",api:"openai-completions",id:"Qwen3"}).state,"validated");
assert.equal(resolveProfile({provider:"llama.cpp",api:"openai-completions",id:"qwen3.8-27b"}).state,"validated");
assert.equal(resolveProfile({provider:"omlx",api:"openai-completions",id:"other-model"}).state,"unknown");
// Lifecycle/restart and retention: records from an old epoch become eligible; active pointers remain protected.
store.resetEpoch("A");
const active=store.put({sessionId:"A",kind:"tool_result",sourceIdentity:"active",content:"active bytes"});
let manifest=store.load("A");
const retention=planRetention(manifest,{maxTotalBytes:0,now:Date.now()});
assert(retention.candidates.some(x=>x.archiveId===r.archiveId)); assert(retention.protected.some(x=>x.archiveId===active.archiveId));
const manifestPath=join(root,"sessions",manifest.safeSessionKey,"manifest.json");
// A stale retention plan must not overwrite an archive committed after planning.
const concurrent=store.put({sessionId:"A",kind:"tool_result",sourceIdentity:"concurrent-after-plan",content:"preserve me"});
applyRetention(root,manifestPath,manifest,retention); assert.throws(()=>store.getById("A",r.archiveId),e=>e.code==="archive_not_found"); assert.equal(store.getById("A",active.archiveId).content,"active bytes"); assert.equal(store.getById("A",concurrent.archiveId).content,"preserve me");
// Legacy indexing is idempotent and does not invent identity for old pace headings.
const legacy=join(root,"thinking-old.md"); writeFileSync(legacy,"# journal\n## Turn stable @ 1\nknown\n## Turn @ 2\nunknown\n");
const indexed=indexLegacyJournal(legacy); assert.equal(indexed.length,2); assert.equal(indexed[0].identityKnown,true); assert.equal(indexed[1].identityKnown,false); assert.deepEqual(indexLegacyJournal(legacy),indexed);
console.log("PASS context-v1 store/security/session/pointer/monotonic/immediate/provider/retention/legacy policy");
