// Source-level inventory, not an effective ACL/semantic proof.
import {readFileSync,readdirSync} from "node:fs";
import assert from "node:assert/strict";
import {test} from "node:test";
const base=new URL("../../",import.meta.url);
test("R5 all 64 workspace names have checked-in SQL declarations",()=>{
 const src=readFileSync(new URL("src/lib/admin-workspace-rpc.ts",base),"utf8");
 const names=[...new Set([...src.matchAll(/"(v4_ops_[a-z0-9_]+)"/g)].map(m=>m[1]))].sort();
 assert.equal(names.length,64);
 const dir=new URL("supabase/operations/",base);
 const files=readdirSync(dir).filter(n=>n.endsWith(".sql")&&!n.endsWith(".test.sql")&&!n.endsWith(".fixture.sql"));
 const texts=files.map(file=>[file,readFileSync(new URL(file,dir),"utf8")]);
 const rows=names.map(name=>({name,sources:texts.filter(([,s])=>new RegExp("create\\s+(?:or\\s+replace\\s+)?function\\s+public\\."+name+"\\s*\\(","i").test(s)).map(([file])=>file)}));
 for(const row of rows)assert.ok(row.sources.length,"Missing SQL declaration "+row.name);
 console.log(JSON.stringify(rows));
});
