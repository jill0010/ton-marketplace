import {readFileSync} from "node:fs";import assert from "node:assert/strict";
const pack=JSON.parse(readFileSync(new URL("../src/lib/public-language-pack.json",import.meta.url),"utf8"));
const sql=readFileSync(new URL("../supabase/operations/v4-admin-center-language.sql",import.meta.url),"utf8");
const langs=["en","zh","zh-TW","ru","ar","ja","fr","es"],seen=new Set();
for(const [key,values] of Object.entries(pack)){
 assert.match(key,/^[a-z][a-z0-9_.]+$/);assert.deepEqual(Object.keys(values).sort(),[...langs].sort());
 assert.ok(!seen.has(values.en));seen.add(values.en);
 for(const lang of langs){const v=values[lang];assert.ok(typeof v==="string"&&v.trim()&&v.length<=400);assert.ok(!/[\x00-\x1f\x7f<>@0-9{}\u202a-\u202e\u2066-\u2069]/.test(v));
 for(const word of ["Telegram","Premium","TON Proof","TON","GRAM","USDT","USDC","Freegment","NFT"])assert.equal(v.split(word).length,values.en.split(word).length,key+":"+lang+":"+word);
 const quote=s=>"'"+s.replaceAll("'","''")+"'";
 assert.ok(sql.includes("("+[key,lang,v].map(quote).join(",")+")"),"seed mismatch "+key+":"+lang);
 }
}
console.log("Verified "+seen.size+" public keys across eight languages and matching database seed; not a whole-site coverage assertion.");
