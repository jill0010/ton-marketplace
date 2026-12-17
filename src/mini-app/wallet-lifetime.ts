// Local request lifetime only. Telegram identity and wallet authority remain server-verified.
export function createMiniWalletLifetime(expiresAt:number,now:()=>number){
 let generation=0,closed=false;
 const valid=()=>Number.isSafeInteger(expiresAt)&&Number.isSafeInteger(expiresAt*1000)&&expiresAt*1000>now()&&!closed;
 return {begin:()=>++generation,current:(ticket:number)=>ticket===generation&&valid(),valid,invalidate:()=>{++generation},close:()=>{closed=true;++generation}};
}

// A returned snapshot must remain inside the captured identity lifetime.
export function miniSnapshotCurrent(life:ReturnType<typeof createMiniWalletLifetime>,ticket:number,responseExpiresAt:unknown,contextExpiresAt:number,now:number){
 return life.current(ticket)&&typeof responseExpiresAt==="number"&&Number.isSafeInteger(responseExpiresAt)&&Number.isSafeInteger(responseExpiresAt*1000)&&responseExpiresAt<=contextExpiresAt&&responseExpiresAt*1000>now;
}
