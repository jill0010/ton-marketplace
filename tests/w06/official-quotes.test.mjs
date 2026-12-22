import assert from "node:assert/strict";
import test from "node:test";
import { priceOfficial as price, priceOfficialBatch as batch, prepareOfficialQuote as prepare } from "../../supabase/functions/_shared/w06-official-quotes.ts";
import { freezeOfficialReceipt } from "../../supabase/functions/_shared/w05-official-receipts.ts";
import { OFFICIAL_KINDS } from "../../supabase/functions/_shared/w04-official-product-domain.mjs";

const id = n => "aaaaaaaa-aaaa-4aaa-8aaa-"+String(n).padStart(12,"0");
const row = {productId:id(1),kind:"gift",version:7,state:"listed",priceMode:"anchored_usdt",priceUnits:"10000000"};
const fixed = {...row,productId:id(2),priceMode:"fixed_gram",priceUnits:"100000000001"};
const policy = {source:"synthetic",maxAgeSeconds:30};
const rate = {source:"synthetic",micros:"2000000",observedAt:990,expiresAt:1050};
const at = micros => price(row,1000,{...rate,micros},policy);
test("fixed GRAM ignores rates, including an outage, and preserves atomic precision",()=>{
  assert.equal(price(fixed,1000,null,null).grossGram,"100.000000001");
  assert.equal(price(fixed,1000,rate,policy).observation,null);
  assert.equal(price({...fixed,priceUnits:"1"},1000,null,null).grossGram,"0.000000001");
  assert.throws(()=>price({...fixed,priceUnits:"1000000000000000001"},1000,null,null));
});
test("fixed 10 USDT follows both directions, rounds upward once to nano GRAM",()=>{
  assert.deepEqual(["1000000","2000000","4000000","3000000"].map(x=>at(x).grossGram),
    ["10.000000000","5.000000000","2.500000000","3.333333334"]);
  for(const micros of ["1","3","3333333","1000000000"]){
    const p=at(micros),n=BigInt(p.grossNano),r=BigInt(micros),a=BigInt(row.priceUnits)*1000000000n;
    assert.ok(n*r>=a && (n-1n)*r<a);
    assert.equal(p.currency,"GRAM"); assert.equal(p.priceUnits,row.priceUnits);
  }
});
test("reject missing, wrong, stale, future or expired observations and invalid boundaries",()=>{
  for(const bad of [null,{}, {...rate,micros:1},...["0","01","1e6","1000000001"].map(micros=>({...rate,micros})),
    {...rate,source:"unapproved"},{...rate,observedAt:1001},{...rate,observedAt:970},{...rate,expiresAt:1000}])
    assert.throws(()=>price(row,1000,bad,policy));
  for(const p of [null,{...policy,maxAgeSeconds:0},{...policy,maxAgeSeconds:Infinity}]) assert.throws(()=>price(row,1000,rate,p));
  for(const override of [{priceUnits:"1000000000000001"},{priceUnits:"0"},{priceMode:"USDT"},{version:0},{state:"delisted"}])
    assert.throws(()=>price({...row,...override},1000,rate,policy));
});
test("batch is atomic and uses one observation across kinds without opening Bot checkout",()=>{
  const rows=Array.from({length:50},(_,i)=>({...i%2?fixed:row,productId:id(i),kind:OFFICIAL_KINDS[i%6]}));
  const result=batch(rows,1000,rate,policy);
  assert.equal(result.length,50); assert.equal(result[0].grossNano,"5000000000");
  assert.equal(result[1].grossNano,fixed.priceUnits);
  for(const bad of [[],[row,row],[fixed,{...row,state:"unavailable"}],[...rows,row],new Array(2)])
    assert.throws(()=>batch(bad,1000,rate,policy));
  assert.throws(()=>prepare(id(7),1,{...row,kind:"bot"},1000,1010,rate,policy));
});
test("one-order deadline bounded by rate policy; later price/rate changes do not rewrite W05 gross",()=>{
  const live={...rate}, listing={...row};
  const {snapshot:s,query}=prepare(id(7),2,listing,1000,1040,live,policy);
  assert.equal(s.expiresAt,1020);
  assert.equal(prepare(id(8),2,listing,1000,1005,live,policy).snapshot.expiresAt,1005);
  assert.equal(prepare(id(9),2,fixed,1000,1040,null,null).snapshot.expiresAt,1040);
  assert.throws(()=>prepare(id(7),2,listing,1000,1000,live,policy));
  live.micros="4000000"; listing.priceUnits="20000001"; listing.version++;
  assert.throws(()=>{s.observation.micros="1"});
  assert.equal(s.observation.micros,"2000000"); assert.equal(s.version,7);
  assert.equal(s.grossNano,"5000000000");
  assert.equal(query.values[6],freezeOfficialReceipt(s.orderId,s.kind,s.configVersion,s.grossGram).values[2]);
  assert.equal(query.values.length,13);
});
