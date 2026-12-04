import test from "node:test";
import assert from "node:assert/strict";
import {beginCell,Cell} from "@ton/core";
import {decodeRawLiteBytes,normalizeLiteBlock,fetchCurrentTestnetVaultProof}
 from "./v3-testnet-live-proof-acquire.mjs";
import {authenticatedBlockGenUtime} from "./v3-testnet-current-vault-proof.mjs";

test("native LiteServer byte decoder refuses noncanonical or oversized input",()=>{
 const boc=beginCell().storeUint(0x12345678,32).endCell().toBoc();
 assert.deepEqual(decodeRawLiteBytes(boc.toString("base64")),boc);
 assert.deepEqual(decodeRawLiteBytes(boc.toString("hex")),boc);
 for(const input of ["","abc$","a".repeat(12*1024*1024+1),"dGVzdA=="]){
  assert.throws(()=>decodeRawLiteBytes(input));
 }
});
test("network and workchain identities cannot be swapped",()=>{
 const base={workchain:-1,shard:"-9223372036854775808",seqno:102017550,
  root_hash:"ab".repeat(32),file_hash:"cd".repeat(32)};
 assert.equal(normalizeLiteBlock(base,-1),
  "(-1,8000000000000000,102017550):"+"AB".repeat(32)+":"+"CD".repeat(32));
 assert.throws(()=>normalizeLiteBlock({...base,workchain:0},-1));
 assert.throws(()=>normalizeLiteBlock({...base,seqno:0},-1));
});
test("fresh TESTNET state must not accept a stale or unsupported masterchain",async()=>{
 const vault="0:"+"12".repeat(32);
 const base={workchain:-1,shard:"-9223372036854775808",seqno:102017550,
  root_hash:"ab".repeat(32),file_hash:"cd".repeat(32)};
 let requests=0;
 const fetcher=async (url)=>{
  assert.equal(url,"https://testnet.tonapi.io/v2/liteserver/get_masterchain_info_ext?mode=0");
  requests++;
  return {status:200,json:async()=>({last:base,last_utime:100})};
 };
 await assert.rejects(fetchCurrentTestnetVaultProof({
  account:vault,minMasterchainSeqno:102017550,fetcher
 }),/stale/);
 assert.equal(requests,1);
 await assert.rejects(fetchCurrentTestnetVaultProof({
  account:vault,minMasterchainSeqno:102017551,fetcher
 }),/below/);
});
test("native MC BlockInfo clock is read from original block cells",()=>{
 const t=1796300000;
 const info=beginCell()
  .storeUint(0x9bc7a987,32).storeUint(0,32)
  .storeBit(0).storeUint(0,7).storeUint(0,8)
  .storeUint(120,32).storeUint(0,32)
  .storeUint(0,2).storeUint(0,6).storeInt(-1,32)
  .storeUint(0x8000000000000000n,64).storeUint(t,32).endCell();
 const block=beginCell().storeUint(0x11ef55aa,32)
  .storeInt(-3,32).storeRef(info).endCell();
 const id="(-1,8000000000000000,120):"+
  block.hash().toString("hex").toUpperCase()+":"+"FE".repeat(32);
 assert.equal(authenticatedBlockGenUtime(block.toBoc(),id),t);
});
