import test from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {deriveAdmissionIdentity as derive,reviewAdmissionRegistry as review} from "./channel-admission-registry.mjs";
const code=beginCell().storeUint(123,16).endCell(),key=Buffer.alloc(32,7);
const policy={networkGlobalId:-3,mayDeploy:false,mayBroadcast:false,codeHash:code.hash().toString("hex"),validators:["1","2","3"].map(x=>x.repeat(64))};
const a=()=>derive("-1001234567890",policy,code,key);
test("stable asset identity and distinct chat identity",()=>{
 assert.deepEqual(a(),a());
 assert.notEqual(a().address,derive("-1001234567891",policy,code,key).address);
 assert.equal(a().mayBroadcast,false);
});
test("invalid policy and noncanonical chat fail closed",()=>{
 for(const id of ["100123","-0100",123,"-0"])assert.throws(()=>derive(id,policy,code,key));
 assert.throws(()=>derive("-100123",{...policy,networkGlobalId:-239},code,key));
 assert.throws(()=>derive("-100123",{...policy,mayDeploy:true},code,key));
 assert.throws(()=>derive("-100123",{...policy,validators:Array(3).fill("1".repeat(64))},code,key));
});
test("registry conflicts never authorize alternate address",()=>{
 const x=a();
 assert.equal(review(x,[]).status,"unregistered");
 assert.equal(review(x,[x]).status,"matched");
 assert.equal(review(x,[x,x]).status,"conflict");
 const changed=derive("-1001234567890",{...policy,validators:[...policy.validators].reverse()},code,key);
 assert.equal(review(changed,[x]).status,"conflict");
 const rotated=derive("-1001234567890",policy,code,Buffer.alloc(32,8));
 assert.notEqual(rotated.assetCommitment,x.assetCommitment);
 assert.equal(review(rotated,[x]).status,"conflict");
 assert.equal(review(x,[{...x,chatId:"-1001234567891"}]).status,"conflict");
 assert.equal(review(x,[{...x,assetCommitment:"4".repeat(64)}]).status,"conflict");
 assert.equal(review(x,[]).mayDeploy,false);
});
