export function v4AdminChange(operation:unknown,expected:unknown,next:unknown){
 if(typeof expected!=="number"||typeof next!=="number"||!Number.isSafeInteger(expected)||!Number.isSafeInteger(next)||expected===next)throw Error("Invalid control change");
 if(operation==="purchase"||operation==="intake"){
  if(![0,1].includes(expected)||![0,1].includes(next))throw Error("Invalid pause state");
  return {target:operation==="purchase"?"marketplace":"escrow",opcode:operation==="purchase"?0x71b0020B:0x71b00407,bits:1,expected,next};
 }
 if(operation==="fee"&&expected>=0&&expected<=500&&next>=0&&next<=500)return {target:"marketplace",opcode:0x71b00206,bits:16,expected,next};
 throw Error("Unsupported control change");
}

export function unregisteredReturnEligible(record:{status:number;productId:bigint;queryId:bigint;escrowId:bigint},held:boolean,marketplaceId:bigint):boolean{
 return held&&record.status===9&&record.productId===0n&&record.queryId===0n&&record.escrowId>0n&&record.escrowId<(1n<<63n)&&marketplaceId===-1n;
}

/** Manual, operator-attested quote in exact USDT micros; no floating point. */
export function parseV4AdminRate(value:unknown):bigint{
 if(typeof value!=="string"||! /^(?:0|[1-9]\d{0,3})(?:\.\d{1,6})?$/.test(value))throw Error("Invalid USDT rate");
 const [whole,fraction=""]=value.split(".");
 const micros=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,"0"));
 if(micros<=0n||micros>1000000000n)throw Error("Rate outside contract limits");
 return micros;
}
export function v4AdminRateWindow(observedAt:unknown,lastObservedAt:number,now:number){
 if(typeof observedAt!=="number"||!Number.isSafeInteger(observedAt)||!Number.isSafeInteger(lastObservedAt)||!Number.isSafeInteger(now)||
 observedAt<=lastObservedAt||observedAt>now||observedAt<now-60||observedAt<1||observedAt>0xffffffff-300)throw Error("Rate observation stale or invalid");
 return {observedAt,expiresAt:observedAt+300,validUntil:Math.min(now+60,observedAt+110)};
}

// NO_GO is a branch-level boundary, not a user-controlled flag.
export function v4AdminReadOnlyAction(action:unknown):action is "v4-admin-chain-state"|"v4-admin-custody"{
 return action==="v4-admin-chain-state"||action==="v4-admin-custody";
}
