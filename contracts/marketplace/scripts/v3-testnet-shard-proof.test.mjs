import test from "node:test";
import assert from "node:assert/strict";
import {parseLiteBlockId,assertShardAccountProof} from "./v3-testnet-shard-proof.mjs";

const account="0:"+"ab".repeat(32);
const mc="(-1,8000000000000000,98360221):"+"90".repeat(32)+":"+"ca".repeat(32);
const shard="(0,8000000000000000,103540951):"+"85".repeat(32)+":"+"a2".repeat(32);
const log=`got account state for ${account}\nwith respect to blocks ${mc} and ${shard}\naccount state is empty\n`;
const expected={account,masterchainBlock:mc,shardBlock:shard};
test("extracts exact verified shard descriptor and does not claim transaction finality",()=>{
 const r=assertShardAccountProof(log,expected);
 assert.equal(r.shardDescriptorChecked,true);
 assert.equal(r.masterchainBlock,mc.toUpperCase().replace("(-1,","(-1,")); // case-insensitive canonical identity
 assert.equal(r.shardBlock,shard.toUpperCase());
 assert.equal(r.transactionInclusionVerified,false);
 assert.equal(r.maySign,false);
});
test("rejects wrong shard, masterchain, ambiguous output, missing account and invalid proofs",()=>{
 for(const text of [
   log.replace("103540951","103540952"),
   log.replace("98360221","98360222"),
   log+log,
   log.replace("account state is empty","account read not performed"),
   log.replace(account,"0:"+"cd".repeat(32)),
   log.replace(`got account state for ${account}`,"got account state for 0:"+"cd".repeat(32)),
   log.replace(`got account state for ${account}`,"getaccount completed"),
   log+"\nfailed query: fake\n",
   log+"\nshard configuration mismatch\n",
   log.replace(shard,shard.replace("85","86")),
   log.replace("with respect to blocks","with respect to unknown blocks")
 ]) assert.throws(()=>assertShardAccountProof(text,expected));
});
test("rejects malformed and unexpected block identities",()=>{
 for(const raw of ["", "(-1,0,2):"+"0".repeat(64)+":"+"0".repeat(64),mc+"00",shard])
    assert.throws(()=>parseLiteBlockId(raw,-1));
 assert.throws(()=>parseLiteBlockId("(-1,8000000000000000,4294967296):"+"a".repeat(64)+":"+"b".repeat(64),-1));
 assert.throws(()=>assertShardAccountProof(log,{...expected,account:"mainnet"}));
});
