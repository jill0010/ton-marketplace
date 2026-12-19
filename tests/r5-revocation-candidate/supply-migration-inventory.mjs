// Read-only repository inventory, no external service or database access.
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
const read=p=>JSON.parse(readFileSync(p,"utf8"));
const {packages}=read("package-lock.json"),manifest=read("package.json");
const ordered=o=>Object.entries(o).sort(([a],[b])=>a.localeCompare(b));
for(const k of ["dependencies","devDependencies"])assert.deepEqual(ordered(manifest[k]),ordered(packages[""][k]));
let registry=0,bundled=0;
function registryEntry(p){return typeof p?.resolved==="string"&&new URL(p.resolved).origin==="https://registry.npmjs.org"&&/^sha512-[A-Za-z0-9+/]{86}==$/.test(p.integrity??"")}
for(const [path,p] of Object.entries(packages)){
 if(!path)continue;
 if(p.inBundle){
  const parent=path.slice(0,path.lastIndexOf("/node_modules/"));
  assert.ok(parent&&registryEntry(packages[parent]),"Unverified bundle owner: "+path);
  bundled++;
 }else{assert.ok(registryEntry(p),"Unverified registry metadata: "+path);registry++}
}
assert.equal(packages["node_modules/vite"].version,"8.3.7");
assert.equal(packages["node_modules/semver"].version,"7.8.6");
assert.equal(packages["node_modules/rolldown"].version,"1.2.19");
for(const [name,version] of Object.entries(packages["node_modules/rolldown"].optionalDependencies))assert.equal(packages["node_modules/"+name]?.version,version);
const expected=read("tests/r5-revocation-candidate/migration-baseline.json");
assert.deepEqual(readdirSync("supabase/migrations").filter(p=>p.endsWith(".sql")).map(p=>"supabase/migrations/"+p).sort(),expected.map(x=>x.path).sort());
const versions=new Set();
for(const {path,sha} of expected){
 const bytes=readFileSync(path),v=path.split("/").at(-1).split("_")[0];
 assert.match(v,/^\d{14}$/);assert.ok(!versions.has(v),"Duplicate migration version");versions.add(v);
 assert.equal(createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex"),sha,path);
}
console.log(JSON.stringify({registryEntries:registry,bundledEntries:bundled,unchangedMigrationBlobs:expected.length},null,2));
