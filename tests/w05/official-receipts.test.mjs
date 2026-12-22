import test from "node:test";
import assert from "node:assert/strict";
import { Address } from "@ton/core";
import { configureOfficialReceipt as configure, freezeOfficialReceipt as freeze } from "../../supabase/functions/_shared/w05-official-receipts.ts";
import { OFFICIAL_KINDS } from "../../supabase/functions/_shared/w04-official-product-domain.mjs";
const raw = "0:"+"ab".repeat(32);
const address = Address.parse(raw);
const oid = "99999999-9999-4999-8999-999999999999";

test("canonical raw and friendly wallet, checksum/network/workchain rejection", () => {
  const friendly = address.toString();
  for (const wallet of [raw,raw.toUpperCase(),friendly,address.toString({bounceable:false})]) {
    assert.deepEqual(configure(0,wallet).values,["0",raw,null]);
  }
  for (const bad of [null,"",raw+" ",raw.slice(1),"0:"+"0".repeat(64),"-1:"+raw.slice(2),
      address.toString({testOnly:true}),friendly.slice(0,46)+"!?",friendly.slice(0,47)+(friendly.endsWith("A")?"B":"A")]) {
    assert.throws(()=>configure(0,bad));
  }
});
test("percentage is exact in basis points and rejects coercion or rounding", () => {
  for (const [p,bps] of [["0",0],["0.01",1],["3",300],["4.9",490],["5.00",500]]) {
    assert.deepEqual(configure(1,raw,p).values,["1",raw,bps]);
  }
  for (const bad of ["-1","0.001","5.01","6","NaN","1e0"," 3",null,0,{},false]) assert.throws(()=>configure(0,raw,bad));
  for (const bad of [-1,0.5,Number.MAX_SAFE_INTEGER+1,null,"1"]) assert.throws(()=>configure(bad,raw));
});
test("same private receipt query for all six kinds, atomic GRAM only", () => {
  assert.equal(OFFICIAL_KINDS.length,6);
  for (const kind of OFFICIAL_KINDS) {
    const q=freeze(oid,kind,2,"100.000000001");
    assert.deepEqual(q.values,[oid,"2","100000000001"]);
    assert.ok(!q.text.includes(oid));
  }
  for (const bad of ["0","-1","1e2","1.0000000001",1,null]) assert.throws(()=>freeze(oid,"gift",1,bad));
  assert.throws(()=>freeze(oid,"customer",1,"1"));
  assert.throws(()=>freeze(oid,"gift",0,"1"));
  assert.throws(()=>freeze("bad","gift",1,"1"));
});
