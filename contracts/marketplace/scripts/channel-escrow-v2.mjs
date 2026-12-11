// Offline V2 candidate and statement assembly. No signing keys, network,
// execution approval, or sending. Existing V1 helpers and pinned code unchanged.
import {Address,beginCell,Cell,Dictionary,contractAddress} from "@ton/core";
import {buildChannelCandidate} from "./channel-escrow-candidate.mjs";
import {aggregateQuorum} from "./v3-independent-signing.mjs";
const HEX=/^[a-f0-9]{64}$/,RAW=/^0:[0-9a-f]{64}$/,UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const LEGACY_CODE="bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e";
const check=(v,m)=>{if(!v)throw Error(m)};
const hash=c=>c.hash().toString("hex");
const nonzero=x=>typeof x==="string"&&HEX.test(x)&&!/^0+$/.test(x);
const amount=x=>typeof x==="string"&&/^(0|[1-9][0-9]{0,17})$/.test(x);
// Funding ABI must remain isolated too; V1's body is not valid on V2.
export function channelV2FundingBody(orderId){
 check(typeof orderId==="string"&&UUID.test(orderId)&&!/^0+$/.test(orderId.replaceAll("-","")),"Invalid order UUID");
 return beginCell().storeUint(0x43480201,32).storeUint(BigInt("0x"+orderId.replaceAll("-","")),128).endCell();
}
export function buildChannelV2Candidate(order,config){
 check(order?.state==="reserved"&&order.networkGlobalId===-3,"Only new unpaid Testnet V2 reservations");
 check(config?.reviewedCodeHash!==LEGACY_CODE,"Legacy code cannot be used for V2");
 const c=buildChannelCandidate(order,config);
 const body=channelV2FundingBody(order.id);
 return Object.freeze({...c,body,bodyHash:hash(body),escrowVersion:2,feeBps:order.feeBps});
}
function verifiedTerms(c){
 check(c?.escrowVersion===2&&c.networkGlobalId===-3&&c.mayBroadcast===false&&c.stateInit?.code instanceof Cell&&c.stateInit?.data instanceof Cell&&c.codeHash!==LEGACY_CODE&&hash(c.stateInit.code)===c.codeHash&&hash(c.stateInit.data)===c.dataHash&&contractAddress(0,c.stateInit).toRawString()===c.vault,"Pinned V2 candidate required");
 const s=c.stateInit.data.beginParse(),parties=s.loadRef().beginParse(),terms=s.loadRef().beginParse();
 const buyer=parties.loadAddress().toRawString(),seller=parties.loadAddress().toRawString();parties.loadAddress();parties.endParse();
 const id=terms.loadUintBig(128),recipient=terms.loadUintBig(256),price=terms.loadCoins(),reserve=terms.loadCoins(),fee=terms.loadUint(16),until=terms.loadUintBig(64),net=terms.loadInt(32);terms.endParse();
 check(UUID.test(c.orderId)&&id===BigInt("0x"+c.orderId.replaceAll("-",""))&&recipient!==0n&&buyer===c.buyer&&seller===c.seller&&price.toString()===c.priceNano&&reserve===200000000n&&c.reserveNano==="200000000"&&fee===c.feeBps&&until===BigInt(c.payUntil)&&net===-3,"Candidate terms mismatch");
 return {price,reserve,fee,keys:s.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256))};
}
export function prepareChannelV2Decision(c,f,now=Math.floor(Date.now()/1000)){
 const {price,reserve,fee}=verifiedTerms(c);
 check(f?.orderId===c.orderId&&f.networkGlobalId===-3&&f.vault===c.vault&&RAW.test(c.vault)&&nonzero(f.evidenceHash),"Order or evidence mismatch");
 check([1,2,3].includes(f.outcome)&&amount(f.costsNano)&&BigInt(f.costsNano)<=reserve,"Invalid outcome or costs");
 check(Number.isSafeInteger(now)&&Number.isSafeInteger(f.expiresAt)&&f.expiresAt>now&&f.expiresAt<=now+900,"Invalid decision expiry");
 const split=f.outcome===3;
 const b=f.buyerPrincipalNano??"0",a=f.agreementHash??"0".repeat(64);
 check(amount(b)&&HEX.test(a),"Invalid allocation");
 check(split?fee===0&&f.costsNano==="0"&&BigInt(b)<=price&&nonzero(a):b==="0"&&/^0+$/.test(a),"Allocation incompatible with outcome");
 const allocation=beginCell().storeCoins(BigInt(b)).storeUint(BigInt("0x"+a),256).endCell();
 const statement=beginCell().storeUint(0x43484432,32).storeInt(-3,32).storeAddress(Address.parseRaw(c.vault)).storeUint(BigInt("0x"+c.orderId.replaceAll("-","")),128).storeUint(BigInt("0x"+f.evidenceHash),256).storeUint(f.outcome,8).storeCoins(BigInt(f.costsNano)).storeUint(f.expiresAt,64).storeRef(allocation).endCell();
 return Object.freeze({statementBoc:statement.toBoc().toString("base64"),statementHash:hash(statement),escrowVersion:2,maySign:false,mayBroadcast:false});
}
export function assembleChannelV2Decision(c,f,prepared,packets,now=Math.floor(Date.now()/1000)){
 const p=prepareChannelV2Decision(c,f,now),{keys}=verifiedTerms(c);
 check(p.statementHash===prepared?.statementHash&&p.statementBoc===prepared?.statementBoc,"Reviewed statement mismatch");
 check(keys.size===3&&[0,1,2].every(i=>keys.has(i)&&keys.get(i)>0n),"Missing validator keys");
 const trusted=[0,1,2].map(i=>keys.get(i).toString(16).padStart(64,"0"));
 check(new Set(trusted).size===3,"Duplicate validator keys");
 const statement=Cell.fromBoc(Buffer.from(p.statementBoc,"base64"))[0],bundle=aggregateQuorum(statement,trusted,packets);
 const body=beginCell().storeUint(0x43480202,32).storeRef(statement).storeRef(bundle).endCell();
 return {statementHash:p.statementHash,bodyBoc:body.toBoc().toString("base64"),escrowVersion:2,quorumVerified:true,mayBroadcast:false};
}
export function channelV2SplitAmounts(c,f){
 const {price,reserve}=verifiedTerms(c);
 check(f.outcome===3,"Split required");
 // Re-use the exact same allocation validator, using a synthetic time solely
 // for this offline calculation, never as a submission expiry check.
 prepareChannelV2Decision(c,f,f.expiresAt-1);
 const b=BigInt(f.buyerPrincipalNano);
 return {buyer:c.buyer,buyerNano:(b+reserve).toString(),seller:c.seller,sellerNano:(price-b).toString(),totalNano:(price+reserve).toString()};
}
