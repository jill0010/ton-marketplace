// Isolated server port. No route, browser claims, live provider, wallet or signing.
import { Cell, loadTransaction } from "@ton/core";
import { Buffer } from "node:buffer";
import { normalizeTonAddress } from "./ton-address.ts";
import { isOrderOwnedByVerifiedWallet } from "../verify-manual-product-payment/shared/order-identity.ts";
import { prepareOfficialQuote } from "./w06-official-quotes.ts";

type Buyer = {userId:string;walletAddress:string};
type Proof = {source:string;network:number;masterchain:number;tip:number;blockHash:string;
  txHash:string;boc:string};
const hash = (s:string) => typeof s==="string" && /^[0-9a-f]{64}$/.test(s) && !/^0+$/.test(s);
const raw = (s:string) => typeof s==="string" && /^0:[0-9a-f]{64}$/.test(s) &&
  !/^0:0{64}$/.test(s) && normalizeTonAddress(s)===s;

// Both records come from trusted backend lookups. Server generates a fresh order UUID.
// W04 identity and W05 receiver are resolved again in the same SQL transaction.
export function prepareOrder(buyer:Buyer, verified:Buyer, ...args:Parameters<typeof prepareOfficialQuote>) {
  if (!buyer || !verified || typeof buyer.userId!=="string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(buyer.userId) ||
      !raw(buyer.walletAddress) || !isOrderOwnedByVerifiedWallet({
        buyer_user_id:buyer.userId,buyer_wallet_raw:buyer.walletAddress},verified)) throw Error("W07_BUYER");
  const {query}=prepareOfficialQuote(...args);
  return {text:"SELECT * FROM w07_private.create_order($1::uuid,$2::uuid,$3::bigint,$4::bigint,$5::text,$6::bigint,$7::bigint,$8::bigint,$9::bigint,$10::text,$11::bigint,$12::bigint,$13::bigint,$14::uuid,$15::text)",
    values:[...query.values,buyer.userId,buyer.walletAddress]};
}

// Each trusted reader must independently establish block inclusion and return the
// actual receiving transaction BOC. Caller supplies neither reader via HTTP.
function decode(p:Proof) {
  if (!p || !hash(p.txHash) || !hash(p.blockHash) || !Number.isSafeInteger(p.masterchain) ||
      p.masterchain<1 || !Number.isSafeInteger(p.tip) || typeof p.boc!=="string" ||
      p.boc.length>131072 || p.network!==-239) throw Error("W07_CHAIN");
  const roots=Cell.fromBoc(Buffer.from(p.boc,"base64"));
  if (roots.length!==1 || roots[0].hash().toString("hex")!==p.txHash) throw Error("W07_HASH");
  const slice=roots[0].beginParse(), tx=loadTransaction(slice);
  slice.endParse();
  const msg=tx.inMessage, d=tx.description;
  if (!msg || msg.info.type!=="internal" || !raw(msg.info.dest.toRawString()) ||
      !raw(msg.info.src.toRawString()) || BigInt("0x"+msg.info.dest.hash.toString("hex"))!==tx.address ||
      msg.info.value.other?.size || msg.info.value.coins<=0n || msg.init) throw Error("W07_NOT_GRAM");
  const body=msg.body.beginParse();
  if (body.remainingRefs!==0 || body.remainingBits!==32+40*8 || body.loadUint(32)!==0) throw Error("W07_REFERENCE");
  const memo=body.loadBuffer(40).toString("latin1");
  if (!/^W07:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(memo)) throw Error("W07_REFERENCE");
  const success=!msg.info.bounced && d.type==="generic" && !d.aborted && !d.destroyed && !d.bouncePhase &&
    d.computePhase.type==="vm" && d.computePhase.success && d.computePhase.exitCode===0 &&
    d.actionPhase?.success===true && d.actionPhase.valid && !d.actionPhase.noFunds &&
    d.actionPhase.resultCode===0 && d.creditPhase?.credit.coins===msg.info.value.coins &&
    tx.endStatus==="active" && tx.outMessagesCount===0 && tx.outMessages.size===0;
  return [memo.slice(4),p.txHash,p.blockHash,p.masterchain,tx.now,msg.info.src.toRawString(),
    msg.info.dest.toRawString(),msg.info.value.coins.toString(),success] as const;
}

export function reconcileEvidence(a:Proof,b:Proof,sources:readonly [string,string]) {
  if (!a || !b || !Array.isArray(sources) || sources.length!==2 || sources[0]===sources[1] ||
      sources.some(s=>typeof s!=="string" || !s.trim()) || a.source!==sources[0] || b.source!==sources[1])
    return {queue:"provider_review"} as const;
  try {
    const values=decode(a), other=decode(b);
    if (values.some((v,i)=>v!==other[i])) return {queue:"provider_review"} as const;
    // Reuse existing V4 maturity threshold as a fixture assumption only.
    if (Math.min(a.tip,b.tip)-a.masterchain<2) return {queue:"await_finality"} as const;
    return {queue:"reconcile",text:"SELECT w07_private.record_transfer($1::uuid,$2::text,$3::text,$4::bigint,$5::bigint,$6::text,$7::text,$8::numeric,$9::boolean)",values} as const;
  } catch { return {queue:"evidence_review"} as const; }
}
