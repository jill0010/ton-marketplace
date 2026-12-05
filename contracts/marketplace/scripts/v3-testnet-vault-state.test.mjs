import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary} from "@ton/core";
import {inspectVaultStorage,inspectNetworkVaultStorage} from "./v3-testnet-vault-state.mjs";
const addr=n=>"0:"+n.repeat(64);
const owner=addr("a"),fundingSource=addr("b"),marketplace=addr("1"),verifier=addr("c"),buyer=addr("3");
const templateHash="8".repeat(64);
const statement={
 networkGlobalId:-3,schemaVersion:2,statementHash:"f".repeat(64),
 marketplace,vault:addr("2"),buyer,orderId:"10",principal:"200000000",
 settledAmount:"200000000",operationId:"1",queryId:"1",dispatchTemplateHash:templateHash
};
const policy={owner,fundingSource,marketplace,verifier};
const code=beginCell().storeUint(0x12345678,32).endCell();
const expectedCodeHash=code.hash().toString("hex");
function vaultData({status=2,operationId=1n,queryId=1n,principal=200000000n,
 inFlight=200000000n,available=0n,paid=0n,active=0n,retryCount=0,
 buyerAddress=buyer,marketplaceAddress=marketplace,consumed=false,networkGlobalId=-3}={}){
 const funding=beginCell().storeAddress(Address.parse(fundingSource)).storeAddress(Address.parse(marketplaceAddress)).storeInt(networkGlobalId,32).endCell();
 const parties=beginCell().storeAddress(Address.parse(verifier)).storeAddress(Address.parse(buyerAddress)).endCell();
 const order=beginCell().storeUint(10,64).storeUint(1,256).endCell();
 const identity=beginCell().storeRef(funding).storeRef(parties).storeRef(order).endCell();
 const balances=beginCell().storeCoins(principal).storeCoins(available).storeCoins(inFlight).storeCoins(paid).storeCoins(0).endCell();
 const operation=beginCell().storeUint(operationId,64).storeUint(queryId,64).storeUint(active,256).storeUint(BigInt("0x"+templateHash),256).storeUint(status,8).storeUint(retryCount,8).endCell();
 const seen=Dictionary.empty(Dictionary.Keys.BigUint(256),Dictionary.Values.Bool());
 if(consumed)seen.set(BigInt("0x"+statement.statementHash),true);
 return beginCell().storeAddress(Address.parse(owner)).storeRef(identity).storeRef(balances).storeRef(operation).storeDict(seen).endCell();
}
function inspect(data,overrides={}){return inspectVaultStorage({code,data,expectedCodeHash,statement,...overrides,policy});}
test("exact Vault identity, 0.2 TON liability and current operation match in review-only mode",()=>{
 const report=inspect(vaultData());
 assert.equal(report.storageMatched,true);
 assert.equal(report.authenticatedAccountState,false);
 assert.equal(report.maySign,false);
});
test("mismatched Vault code, buyer, marketplace and operation always reject",()=>{
 const data=vaultData();
 assert.throws(()=>inspect(data,{expectedCodeHash:"0".repeat(64)}),/code mismatch/);
 assert.throws(()=>inspect(vaultData({buyerAddress:addr("4")})),/Vault statement mismatch: buyer/);
 assert.throws(()=>inspect(vaultData({marketplaceAddress:addr("4")})),/deployment identity mismatch/);
 assert.throws(()=>inspect(vaultData({operationId:2n})),/operationId/);
 assert.throws(()=>inspect(vaultData({queryId:2n})),/queryId/);
});
test("consumed, bounced, paid, pending, shortfall or insufficient reserve never approve",()=>{
 for(const data of [
  vaultData({status:3}),vaultData({status:4}),vaultData({status:1}),
  vaultData({consumed:true}),vaultData({active:1n}),
  vaultData({inFlight:100000000n}),vaultData({available:1n}),
  vaultData({paid:1n}),vaultData({retryCount:2})
 ])assert.throws(()=>inspect(data),/not eligible/);
});

test("S09 mainnet Vault storage must match the statement network and every immutable order identity",()=>{
 const mainnetStatement={...statement,networkGlobalId:-239};
 const valid={code,data:vaultData({networkGlobalId:-239}),
  expectedCodeHash,statement:mainnetStatement,policy,networkGlobalId:-239};
 const result=inspectNetworkVaultStorage(valid);
 assert.equal(result.networkGlobalId,-239);
 assert.equal(result.storageMatched,true);
 assert.equal(result.authenticatedAccountState,false);
 assert.equal(result.maySign,false);
 for(const bad of [
  {...valid,networkGlobalId:-3},
  {...valid,networkGlobalId:0},
  {...valid,data:vaultData({networkGlobalId:-3})},
  {...valid,statement:{...mainnetStatement,networkGlobalId:-3}},
  {...valid,statement:{...mainnetStatement,orderId:"11"}}
 ])assert.throws(()=>inspectNetworkVaultStorage(bad));
 assert.throws(()=>inspectVaultStorage(valid),/Vault deployment identity mismatch/);
});
