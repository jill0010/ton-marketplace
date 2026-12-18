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

test("R5 workspace grant and override source inventory retains explicit unresolved effective order",()=>{
 const src=readFileSync(new URL("src/lib/admin-workspace-rpc.ts",base),"utf8");
 const names=[...new Set([...src.matchAll(/"(v4_ops_[a-z0-9_]+)"/g)].map(m=>m[1]))].sort();
 const dir=new URL("supabase/operations/",base);
 const texts=readdirSync(dir).filter(n=>n.endsWith(".sql")&&!n.endsWith(".test.sql")&&!n.endsWith(".fixture.sql")).sort().map(file=>[file,readFileSync(new URL(file,dir),"utf8")]);
 const rows=names.map(name=>{
  const declaration=new RegExp("create\\s+(?:or\\s+replace\\s+)?function\\s+public\\."+name+"\\s*\\(","ig");
  const signature=new RegExp("\\bpublic\\."+name+"\\s*\\(","i");
  const definitions=texts.flatMap(([file,s])=>[...s.matchAll(declaration)].map(m=>({file,line:s.slice(0,m.index).split("\n").length})));
  const grants=texts.flatMap(([file,s])=>[...s.matchAll(/\b(?:GRANT|REVOKE)\s+[^;]*?\bON\s+FUNCTION\s+[^;]+;/gi)].filter(m=>signature.test(m[0])).map(m=>({file,clause:m[0].replace(/\s+/g," ").trim()})));
  const rewrites=texts.filter(([,s])=>s.includes("'public."+name+"(")&&s.includes("pg_get_functiondef")).map(([file])=>file);
  return {name,definitions,grants,rewrites,effective:"requires full ordered assembly"};
 });
 assert.equal(rows.length,64);
 assert.ok(rows.every(r=>r.definitions.length>0));
 assert.ok(rows.some(r=>r.rewrites.length>0),"dynamic function rewrites must remain in inventory");
 console.log(JSON.stringify(rows));
});
