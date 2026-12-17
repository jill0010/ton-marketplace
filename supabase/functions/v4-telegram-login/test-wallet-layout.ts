// R5 only. Official W5R1 code hash and initial layout:
// https://docs.ton.org/contracts/standard/wallets/v5
// https://github.com/ton-blockchain/wallet-contract-v5/tree/4fab977f4fae3a37c1aac216ed2b7e611a9bc2af
import {Cell} from "@ton/core";
export type R5WalletVersion="v4r2"|"v5r1";
const v4Hash="feb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0";
const v5Hash="20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f";
// Default client context: wc=0, version=0, subwallet=0, global_id=-3.
// Only this exact ID is allowed; other subwallet/custom IDs are out of scope.
export const r5W5TestnetWalletId=2147483645;
export function r5WalletVersion(code:Cell,allowW5:boolean):R5WalletVersion {
 if(!code.isExotic){
  const hash=code.hash().toString("hex");
  if(hash===v4Hash)return "v4r2";
  if(allowW5&&hash===v5Hash)return "v5r1";
 }
 // A library reference is accepted only for W5R1 and only if its embedded
 // library hash exactly matches the official full code. No arbitrary exotic cells.
 if(allowW5&&code.isExotic&&code.type===2&&code.bits.length===264&&code.refs.length===0){
  const s=code.beginParse(true);
  if(s.loadUint(8)===2&&s.loadBuffer(32).toString("hex")===v5Hash){s.endParse();return "v5r1"}
 }
 throw Error("Unsupported wallet code");
}
export function r5WalletData(code:Cell,data:Cell,allowW5:boolean,initial:boolean){
 const version=r5WalletVersion(code,allowW5);
 if(data.isExotic)throw Error("Unsupported wallet data");
 const s=data.beginParse();
 if(version==="v5r1"&&!s.loadBit())throw Error("W5 signature authorization disabled");
 const seqno=s.loadUint(32);
 if(initial&&seqno!==0)throw Error("Noncanonical initial seqno");
 const walletId=s.loadUint(32),pub=s.loadBuffer(32);
 if(version==="v5r1"&&walletId!==r5W5TestnetWalletId)throw Error("W5 testnet default ID required");
 if(initial||version==="v5r1"){
  if(s.loadBit())throw Error("Nonempty initial plugins or W5 extensions");
  s.endParse();
 }
 return {version,walletId,pub};
}
