import {Address,beginCell,Cell,Dictionary,contractAddress,loadMessage,loadTransaction} from "@ton/core";
import {createHmac} from "node:crypto";
import {channelFundingBody} from "./channel-escrow-funding.mjs";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
const HASH=/^[0-9a-f]{64}$/;
const RAW=/^0:[0-9a-f]{64}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID=/^[1-9][0-9]{0,19}$/;
const RESERVE=200000000n;
function fail(condition,message){if(!condition)throw Error(message)}
const hash=c=>c.hash().toString("hex");
function addr(s){fail(typeof s==="string"&&RAW.test(s),"Invalid canonical wallet");return Address.parseRaw(s)}
function price(s){fail(typeof s==="string"&&/^[1-9][0-9]{0,17}$/.test(s),"Invalid nano price");return BigInt(s)}
function uuid(s){fail(typeof s==="string"&&UUID.test(s),"Invalid order UUID");const n=BigInt("0x"+s.replaceAll("-",""));fail(n!==0n,"Zero order UUID");return n}
/** Offline candidate only. The reviewed code hash and three public keys are trusted
 * operator configuration, never browser inputs. Do not send or deploy from here. */
export function buildChannelCandidate(order,{code,reviewedCodeHash,treasury,validatorKeys,recipientBindingKey,now}){
 fail(code instanceof Cell&&HASH.test(reviewedCodeHash)&&hash(code)===reviewedCodeHash,"Candidate code not pinned");
 fail(["reserved","pilot_locked"].includes(order?.state)&&order.networkGlobalId===-3,"Only unpaid testnet candidate");
 const orderId=uuid(order.id),buyer=addr(order.buyerWallet),seller=addr(order.sellerWallet),platform=addr(treasury);
 fail(!buyer.equals(seller),"Self purchase");
 fail(ID.test(order.recipientTelegramId??"")&&ID.test(order.sellerTelegramId??"")&&ID.test(order.buyerTelegramId??"")&&order.recipientTelegramId!==order.sellerTelegramId&&order.buyerTelegramId!==order.sellerTelegramId,"Verified distinct Telegram parties required");
 fail(typeof order.chatId==="string"&&/^-[1-9][0-9]{0,19}$/.test(order.chatId),"Invalid channel");
 fail(Buffer.isBuffer(recipientBindingKey)&&recipientBindingKey.length===32,"Private recipient commitment key required");
 fail(Number.isSafeInteger(now)&&Number.isSafeInteger(order.payUntil)&&order.payUntil>now&&order.payUntil<=now+300,"Invalid payment window");
 fail(Number.isInteger(order.feeBps)&&order.feeBps>=0&&order.feeBps<=500,"Invalid fee");
 fail(Array.isArray(validatorKeys)&&validatorKeys.length===3&&new Set(validatorKeys).size===3&&validatorKeys.every(k=>typeof k==="string"&&HASH.test(k)&&!/^0+$/.test(k)),"Three distinct validator public keys required");
 const amount=price(order.priceNano);
 const recipientCommitment=createHmac("sha256",recipientBindingKey).update(JSON.stringify(["freegment-channel-recipient-v1",order.id.toLowerCase(),order.chatId,order.recipientTelegramId])).digest("hex");
 fail(!/^0+$/.test(recipientCommitment),"Zero recipient commitment");
 const parties=beginCell().storeAddress(buyer).storeAddress(seller).storeAddress(platform).endCell();
 const terms=beginCell().storeUint(orderId,128).storeUint(BigInt("0x"+recipientCommitment),256).storeCoins(amount).storeCoins(RESERVE).storeUint(order.feeBps,16).storeUint(order.payUntil,64).storeInt(-3,32).endCell();
 const keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 validatorKeys.forEach((k,i)=>keys.set(i,BigInt("0x"+k)));
 const data=beginCell().storeRef(parties).storeRef(terms).storeDict(keys).storeUint(0,8).storeUint(0,64).storeUint(0,256).endCell();
 const stateInit={code,data},vault=contractAddress(0,stateInit).toRawString(),body=channelFundingBody(order.id);
 return Object.freeze({orderId:order.id,networkGlobalId:-3,vault,buyer:buyer.toRawString(),seller:seller.toRawString(),priceNano:amount.toString(),reserveNano:RESERVE.toString(),totalNano:(amount+RESERVE).toString(),payUntil:order.payUntil,codeHash:hash(code),dataHash:hash(data),recipientCommitment,bodyHash:hash(body),stateInit,body,mayBroadcast:false});
}
function executed(tx,contract){
 const p=tx.description;
 fail(p?.type==="generic"&&p.aborted===false&&p.computePhase?.type==="vm"&&p.computePhase.success===true,"Transaction execution failed");
 // Funding has no outbound action, so an absent action phase is permitted only
 // on the vault. Wallet send must have successful action phase.
 if(!contract||p.actionPhase)fail(p.actionPhase?.success===true&&p.actionPhase.resultCode===0,"Action phase failed");
}
/** Structural transaction check only. Neither indexer results nor this routine
 * establish inclusion/finality or a safe database payment transition. */
export function inspectChannelPaymentCells(candidate,buyerTransactionCell,vaultTransactionCell){
 fail(candidate?.escrowVersion===undefined||candidate.escrowVersion===1,"Legacy payment ABI required");
 return inspectVersionedChannelPaymentCells(candidate,buyerTransactionCell,vaultTransactionCell,1);
}
export function inspectVersionedChannelPaymentCells(candidate,buyerTransactionCell,vaultTransactionCell,version){
 fail(version===1||version===2,"Unsupported escrow version");
 fail(version===2?candidate?.escrowVersion===2:candidate?.escrowVersion===undefined||candidate?.escrowVersion===1,"Payment ABI version mismatch");
 fail(candidate?.networkGlobalId===-3&&candidate.mayBroadcast===false,"Wrong candidate");
 fail(buyerTransactionCell instanceof Cell&&vaultTransactionCell instanceof Cell,"Both transaction cells required");
 const buyer=addr(candidate.buyer),vault=addr(candidate.vault);
 const bt=loadTransaction(buyerTransactionCell.beginParse()),vt=loadTransaction(vaultTransactionCell.beginParse());
 fail(bt.address===BigInt("0x"+buyer.hash.toString("hex"))&&vt.address===BigInt("0x"+vault.hash.toString("hex"))&&hash(buyerTransactionCell)!==hash(vaultTransactionCell),"Transaction account mismatch");
 executed(bt,false);executed(vt,true);
 fail(vt.now<=candidate.payUntil&&bt.now<=vt.now,"Payment outside candidate window");
 const sent=messages(buyerTransactionCell),received=messages(vaultTransactionCell);
 fail(received.inbound,"Missing vault inbound");
 const msgHash=hash(received.inbound);
 fail(sent.outbound.filter(c=>hash(c)===msgHash).length===1,"Buyer outbound/vault inbound mismatch");
 const msg=loadMessage(received.inbound.beginParse());
 fail(msg.info.type==="internal"&&!msg.info.bounced&&msg.info.src.equals(buyer)&&msg.info.dest.equals(vault)&&msg.info.value.coins===BigInt(candidate.totalNano),"Payment sender, recipient or amount mismatch");
 fail(hash(msg.body)===candidate.bodyHash,"Wrong order funding payload");
 const b=msg.body.beginParse();
 fail(b.loadUint(32)===(version===2?0x43480201:0x43480101)&&b.loadUintBig(128)===uuid(candidate.orderId)&&b.remainingBits===0&&b.remainingRefs===0,"Wrong funding ABI");
 return Object.freeze({orderId:candidate.orderId,networkGlobalId:-3,vault:candidate.vault,buyerTransactionHash:hash(buyerTransactionCell),vaultTransactionHash:hash(vaultTransactionCell),messageHash:msgHash,amountNano:candidate.totalNano,structurallyMatched:true,finalized:false,mayMarkPaid:false,mayNotifyDelivery:false});
}
