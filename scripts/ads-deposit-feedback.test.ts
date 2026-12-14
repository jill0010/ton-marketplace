import {isDepositCredited,shouldPollDeposit,waitForDepositWalletReply} from "../src/lib/ads-deposit-feedback.ts";
function assert(ok:boolean,message:string){if(!ok)throw Error(message)}
Deno.test("wallet bridge can hang without blocking the page or claiming payment",async()=>{
 assert(await waitForDepositWalletReply(new Promise(()=>{}),1)==="uncertain","hanging bridge");
 assert(await waitForDepositWalletReply(Promise.resolve({boc:"receipt"}),50)==="submitted","valid wallet response");
 assert(await waitForDepositWalletReply(Promise.resolve({}),50)==="uncertain","empty response");
 const rejection=new Error("cancel");rejection.name="UserRejectsError";
 assert(await waitForDepositWalletReply(Promise.reject(rejection),50)==="rejected","explicit rejection");
});
Deno.test("only server credit settles UI; expired intent still polled briefly",()=>{
 const now=Date.now(),row={id:"order",tx_hash:null,paid_at:null,expires_at:new Date(now-1000).toISOString()};
 assert(shouldPollDeposit(row,now),"late verification ignored");
 assert(!isDepositCredited({...row,tx_hash:"hash"}),"missing paid timestamp");
 assert(isDepositCredited({...row,tx_hash:"hash",paid_at:new Date(now).toISOString()}),"verified receipt ignored");
 assert(!shouldPollDeposit({...row,expires_at:new Date(now-31*60000).toISOString()},now),"unbounded polling");
});
