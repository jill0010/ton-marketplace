// A wallet callback is advisory; only the server's credited deposit is success.
export type DepositFeedbackRow={id:string;tx_hash:string|null;paid_at:string|null;expires_at:string};
export const isDepositCredited=(d:DepositFeedbackRow)=>!!d.tx_hash&&!!d.paid_at;
export const shouldPollDeposit=(d:DepositFeedbackRow,now=Date.now())=>!isDepositCredited(d)&&Number.isFinite(Date.parse(d.expires_at))&&now<=Date.parse(d.expires_at)+30*60_000;
export type WalletReply="submitted"|"uncertain"|"rejected";
export async function waitForDepositWalletReply(request:Promise<{boc?:string}>,timeoutMs=12000):Promise<WalletReply>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 const result=request.then<WalletReply,WalletReply>(r=>typeof r?.boc==="string"&&r.boc.length>0?"submitted":"uncertain",e=>e instanceof Error&&(e.name==="UserRejectsError"||e.constructor.name==="UserRejectsError")?"rejected":"uncertain");
 try{return await Promise.race([result,new Promise<WalletReply>(resolve=>{timer=setTimeout(()=>resolve("uncertain"),timeoutMs)})]);}
 finally{if(timer!==undefined)clearTimeout(timer);}
}
