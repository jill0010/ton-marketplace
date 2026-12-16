// Dormant, transport-free P3.4 fixture adapter. Never pass a real SDK sender.
import {Cell} from "@ton/core";
import {buildFixtureTonConnectRequest,type FixtureReview,type FixtureWallet,type FixtureRequest,type MockOutcome} from "./offchain-tonconnect-fixture.ts";
export type Observation={state:MockOutcome;boc:string|null};
export type DurableResult={state:MockOutcome;paymentConfirmed:false;mayRetry:false;mayBroadcast:false;resultRecorded:boolean};
export type DurableFixtureJournal={
 claim:(review:FixtureReview)=>Promise<string|null>;
 record:(attempt:string,observation:Observation)=>Promise<boolean>;
 recover:(intentId:string)=>Promise<{state:MockOutcome;resultRecorded:boolean}|null>;
};
const unknown:Observation={state:"outcome_unknown",boc:null};
const result=(state:MockOutcome,resultRecorded:boolean):DurableResult=>({state,resultRecorded,paymentConfirmed:false,mayRetry:false,mayBroadcast:false});
function evidence(value:unknown):Observation{
 if(!value||typeof value!=="object")return unknown;
 const v=value as {state?:unknown;boc?:unknown};
 if(v.state==="wallet_rejected")return {state:"wallet_rejected",boc:null};
 if(v.state!=="wallet_response"||typeof v.boc!=="string"||v.boc.length>16384||!/^[A-Za-z0-9+/]+={0,2}$/.test(v.boc))return unknown;
 try{const root=Cell.fromBase64(v.boc);if(root.isExotic)return unknown;}catch{return unknown;}
 return {state:"wallet_response",boc:v.boc};
}
export function createDurableFixturePayment(deps:{
 wallet:()=>FixtureWallet|null;now:()=>number;journal:DurableFixtureJournal;
 simulate:(request:FixtureRequest)=>Promise<unknown>;
}){
 let flight=false;
 return {
  async recover(intentId:string):Promise<DurableResult|null>{
   const r=await deps.journal.recover(intentId);
   return r?result(r.state,r.resultRecorded):null;
  },
  async submit(review:FixtureReview,bodyBoc:string):Promise<DurableResult>{
   if(flight)throw Error("Fixture attempt in progress");
   flight=true;
   try{
    await buildFixtureTonConnectRequest(review,bodyBoc,deps.wallet(),deps.now());
    // A failed/ambiguous claim must never proceed to a wallet prompt.
    const attempt=await deps.journal.claim(review);
    if(!attempt)throw Error("Prior attempt or journal unavailable");
    let observation=unknown;
    try{
     const req=await buildFixtureTonConnectRequest(review,bodyBoc,deps.wallet(),deps.now());
     // Recheck after asynchronous cryptographic validation as well.
     const w=deps.wallet(),now=deps.now();
     if(w&&w.address===review.buyerWallet&&w.verifiedAddress===review.buyerWallet&&w.chain==="-3"&&w.verifiedNetwork==="-3"&&w.proofExpiresAt>=review.payUntil&&now<review.payUntil&&now<w.proofExpiresAt){
      observation=evidence(await deps.simulate(req));
     }
    }catch{observation=unknown;}
    try{if(await deps.journal.record(attempt,observation)===true)return result(observation.state,true);}catch{/* uncertain persistence: recover, never retry */}
    return result("outcome_unknown",false);
   }finally{flight=false;}
  }
 };
}
