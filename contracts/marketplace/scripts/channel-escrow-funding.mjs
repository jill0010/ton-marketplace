import {Address,beginCell,contractAddress} from "@ton/core";
const MAX_PRICE=999999999999999999n;
const RESERVE=200000000n;
function uint128(id){
 if(typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw Error("Invalid order UUID");
 const n=BigInt("0x"+id.replaceAll("-",""));
 if(n===0n)throw Error("Zero order ID");return n;
}
function nano(value){
 if(typeof value!=="string"||!/^[1-9][0-9]{0,17}$/.test(value))throw Error("Invalid nano price");
 const n=BigInt(value);if(n>MAX_PRICE)throw Error("Price out of range");return n;
}
export function channelFundingBody(orderId){return beginCell().storeUint(0x43480101,32).storeUint(uint128(orderId),128).endCell()}
// Offline only. Do not expose wallet transaction instructions or broadcast.
// StateInit must have been independently reconstructed from the reviewed candidate.
export function reviewChannelFunding({orderId,priceNano,recipientTelegramId,expectedVault,stateInit,networkGlobalId}){
 if(networkGlobalId!==-3)throw Error("Candidate is not approved for mainnet");
 if(typeof recipientTelegramId!=="string"||!/^[1-9][0-9]{0,19}$/.test(recipientTelegramId))throw Error("Verified recipient ID required");
 if(!stateInit?.code||!stateInit?.data)throw Error("Missing StateInit");
 const address=contractAddress(0,stateInit);
 if(!address.equals(Address.parse(expectedVault)))throw Error("Vault address mismatch");
 return {orderId,networkGlobalId,vault:address.toRawString(),priceNano:nano(priceNano).toString(),reserveNano:RESERVE.toString(),totalNano:(nano(priceNano)+RESERVE).toString(),bodyHash:channelFundingBody(orderId).hash().toString("hex"),mayBroadcast:false};
}
