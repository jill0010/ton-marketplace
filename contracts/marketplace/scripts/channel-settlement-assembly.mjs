// ABI-only preparation and cryptographic aggregation. This does not approve
// Telegram evidence, read keys, submit funds, or replace independent signers.
import {Address,Cell,Dictionary,beginCell} from "@ton/core";
import {aggregateQuorum} from "./v3-independent-signing.mjs";
const HEX=/^[a-f0-9]{64}$/;
const RAW=/^0:[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function require(ok,msg){if(!ok)throw Error(msg)}
function id(s){require(typeof s==="string"&&UUID.test(s),"Invalid UUID");const n=BigInt("0x"+s.replaceAll("-",""));require(n>0n,"Zero UUID");return n}
function validate(candidate,fields,now){
 require(candidate?.networkGlobalId===-3&&RAW.test(candidate.vault??"")&&candidate.reserveNano==="200000000","Testnet candidate required");
 require(fields?.orderId===candidate.orderId&&fields.vault===candidate.vault&&fields.networkGlobalId===-3,"Order or network mismatch");
 require(HEX.test(fields.evidenceHash??"")&&!/^0+$/.test(fields.evidenceHash),"Missing evidence commitment");
 require(fields.outcome===1||fields.outcome===2,"Invalid outcome");
 require(typeof fields.costsNano==="string"&&/^(0|[1-9][0-9]{0,8})$/.test(fields.costsNano)&&BigInt(fields.costsNano)<=200000000n,"Costs exceed reserve");
 require(Number.isSafeInteger(now)&&Number.isSafeInteger(fields.expiresAt)&&fields.expiresAt>now&&fields.expiresAt<=now+900,"Expired or excessive decision validity");
}
export function prepareChannelDecision(candidate,fields,now=Math.floor(Date.now()/1000)){
 validate(candidate,fields,now);
 const statement=beginCell().storeUint(0x43484431,32).storeInt(-3,32).storeAddress(Address.parseRaw(candidate.vault)).storeUint(id(candidate.orderId),128).storeUint(BigInt("0x"+fields.evidenceHash),256).storeUint(fields.outcome,8).storeCoins(BigInt(fields.costsNano)).storeUint(fields.expiresAt,64).endCell();
 return {statementBoc:statement.toBoc().toString("base64"),statementHash:statement.hash().toString("hex"),maySign:false,mayBroadcast:false};
}
export function assembleChannelDecision(candidate,fields,prepared,packets,now=Math.floor(Date.now()/1000)){
 const expected=prepareChannelDecision(candidate,fields,now);
 require(expected.statementHash===prepared?.statementHash&&expected.statementBoc===prepared?.statementBoc,"Decision differs from reviewed fields");
 const statement=Cell.fromBoc(Buffer.from(expected.statementBoc,"base64"))[0];
 // Derive signer keys from the candidate data itself, not caller-supplied keys.
 const data=candidate.stateInit.data.beginParse();data.loadRef();data.loadRef();
 const keys=data.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 require(keys.size===3&&[0,1,2].every(i=>keys.has(i)&&keys.get(i)>0n),"Missing candidate signers");
 const trusted=[0,1,2].map(i=>keys.get(i).toString(16).padStart(64,"0"));
 const bundle=aggregateQuorum(statement,trusted,packets);
 const body=beginCell().storeUint(0x43480102,32).storeRef(statement).storeRef(bundle).endCell();
 return {statementHash:expected.statementHash,bodyBoc:body.toBoc().toString("base64"),quorumVerified:true,mayBroadcast:false};
}
