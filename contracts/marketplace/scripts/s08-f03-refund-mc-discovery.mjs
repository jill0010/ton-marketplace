// Isolated F03 Order 1: discover a Masterchain block whose verified account-state
// proof references the EXACT historical refund shard. Read-only; no wallet or sends.
// TonAPI/Toncenter metadata is used only as an untrusted lookup hint.
import {writeFileSync,mkdirSync} from 'node:fs';
const account='0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd';
const target='(0,8000000000000000,106856247):CA096ED62A288639F7553BBD68AD19B911D32F7A2346CBD3AEDDA7BFE74A7648:1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9';
const refundHash='1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function json(url){
 for(let n=0;n<5;n++){
  try {
   const r=await fetch(url,{redirect:'error'});
   if(r.ok)return await r.json();
   if(![429,500,502,503,504].includes(r.status)||n===4)throw Error('HTTP '+r.status);
  } catch(e){if(n===4)throw e}
  await sleep(950*(n+1));
 }
}
function hex(v){if(typeof v!=='string')return null;try{const b=/^[a-f0-9]{64}$/i.test(v)?Buffer.from(v,'hex'):Buffer.from(v.replace(/-/g,'+').replace(/_/g,'/'),'base64');return b.length===32?b.toString('hex'):null}catch{return null}}
async function main(){
 mkdirSync('evidence',{recursive:true});
 const h=await json(new URL('https://testnet.tonapi.io/v2/blockchain/accounts/'+encodeURIComponent(account)+'/transactions?limit=15'));
 const t=h.transactions?.find(x=>hex(x.hash)===refundHash);
 const ts=t?.utime??t?.now;
 if(!t||!Number.isInteger(ts)||ts<1700000000)throw Error('Cannot locate pinned refund timestamp from TonAPI');
 console.log('F03_REFUND_DISPATCH_UNIX_TIME: '+ts);
 writeFileSync('evidence/refund-time.txt',String(ts)+'\n');
 // Historic getaccount was observed to ignore its block selector in this
 // pinned Lite Client. Repeated requests cannot establish Masterchain finality.
 // Use the existing exact-block proof / separate MC-shard ancestry verifier.
 // Refuse to mark this diagnostic as an acceptance run.
 console.error('F03_HISTORICAL_GETACCOUNT_UNSUPPORTED: read-only archival account query does not honor requested MC; use authenticated shard ancestry proof');
 console.log('F03_TARGET_REFUND_SHARD: '+target);
 console.log('F03_REFUND_MASTERCHAIN_FINALITY_VERIFIED: false');
 console.log('F03_NO_CHAIN_TRANSACTION_SENT: true');

 throw Error('Masterchain-to-refund-shard anchoring is not proven; historical getaccount cannot be used');
}
main().catch(e=>{console.error('F03_MC_DISCOVERY_BLOCKED: '+e.message);process.exitCode=1});
