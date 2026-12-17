// Local request lifetime only. Telegram identity and wallet authority remain server-verified.
export function createMiniWalletLifetime(expiresAt:number,now:()=>number){
 let generation=0,closed=false;
 const valid=()=>Number.isSafeInteger(expiresAt)&&Number.isSafeInteger(expiresAt*1000)&&expiresAt*1000>now()&&!closed;
 return {begin:()=>++generation,current:(ticket:number)=>ticket===generation&&valid(),valid,invalidate:()=>{++generation},close:()=>{closed=true;++generation}};
}
