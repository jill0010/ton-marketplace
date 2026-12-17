import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const paths=["deno.lock","supabase/functions/deno.lock"];
const summaries=[];
for(const path of paths){
 const raw=readFileSync(path),lock=JSON.parse(raw.toString("utf8"));
 assert.equal(lock.version,"5");
 for(const [name,p] of Object.entries(lock.jsr??{}))assert.match(p.integrity,/^[a-f0-9]{64}$/,name);
 for(const [name,p] of Object.entries(lock.npm??{}))assert.match(p.integrity,/^sha512-[A-Za-z0-9+/]{86}==$/,name);
 summaries.push({path,blob:createHash("sha1").update("blob "+raw.length+"\0").update(raw).digest("hex"),sha256:createHash("sha256").update(raw).digest("hex"),jsr:Object.keys(lock.jsr??{}).length,npm:Object.keys(lock.npm??{}).length,specifiers:Object.keys(lock.specifiers??{}).length});
}
console.log(JSON.stringify({locks:summaries,coverage:"committed lock metadata; frozen checks cover the reviewed module graphs, not all historical entrypoints"},null,2));
