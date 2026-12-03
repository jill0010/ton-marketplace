import {test} from "node:test";
import assert from "node:assert/strict";
import {classifySenderTransactions,rawAddress} from "./v3-testnet-settlement-reconcile.mjs";
const VAULT="0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd";
const FRIENDLY="EQBrQl9CfzSjcGheDIVRORiXWIcfxUoEyeaO5WL1UDbq_bfo";
test("wallet destination is canonicalized before TESTNET order lock reconciliation",()=>{
 assert.equal(rawAddress(FRIENDLY),VAULT);
 const txs=[{utime:1796285921,transaction_id:{lt:"113762443000001"},
   out_msgs:[{destination:FRIENDLY,value:"120000000"}]},
  {utime:1796285500,transaction_id:{lt:"113762440000001"},
   out_msgs:[{destination:FRIENDLY,value:"120000000"}]}];
 const report=classifySenderTransactions(txs,VAULT,1796285800);
 assert.equal(report.matchingVaultTransfers.length,1);
 assert.equal(report.matchingVaultTransfers[0].value,"120000000");
});
test("a transfer to another historical Vault cannot be mistaken for a current Vault",()=>{
 const result=classifySenderTransactions([{
  utime:1796285921,transaction_id:{lt:"113762443000001"},
  out_msgs:[{destination:FRIENDLY,value:"120000000"}]
 }],"0:8f84f1bd8bb6479017d1fd8a759124424d14612e3cb0daacbc1ec82909d9f2be",1796285800);
 assert.equal(result.matchingVaultTransfers.length,0);
 assert.equal(result.otherTransfers.length,1);
});
test("incomplete wallet transaction fails closed",()=>{
 assert.throws(()=>classifySenderTransactions([{utime:1796285921,
  out_msgs:[{destination:FRIENDLY}]}],VAULT,1796285800),/Incomplete/);
});
