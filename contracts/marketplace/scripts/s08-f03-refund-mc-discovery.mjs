// Isolated F03 Order 1: discover a Masterchain block whose verified account-state
// proof references the EXACT historical refund shard. Read-only; no wallet or sends.
// TonAPI/Toncenter metadata is used only as an untrusted lookup hint.
import {execFileSync} from 'node:child_process';
import {writeFileSync,mkdirSync} from 'node:fs';
import {assertShardAccountProof} from './v3-testnet-shard-proof.mjs';
const account='0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd';
const target='(0,8000000000000000,106856247):CA096ED62A288639F7553BBD68AD19B911D32F7A2346CBD3AEDDA7BFE74A7648:1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9';
const refundHash='1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function json(url,apiKey=false){
 for(let n=0;n<6;n++){
  try{
   const r=await fetch(url,{headers:apiKey&&process.env.TONCENTER_TESTNET_API_KEY?{'X-API-Key':process.env.TONCENTER_TESTNET_API_KEY}:{},redirect:'error'});
   if(r.ok)return await r.json();
   if(![429,500,502,503,504].includes(r.status)||n===5)throw Error('HTTP '+r.status+' '+url.pathname);
  }catch(e){if(n===5)throw e}
  await sleep(Math.min(950*2**n,10000));
 }
 throw Error('RPC exhausted');
}
function hex(v){
 if(typeof v!=='string')return null;
 if(/^[0-9a-f]{64}$/i.test(v))return v.toLowerCase();
 try{const b=Buffer.from(v.replace(/-/g,'+').replace(/_/g,'/'),'base64');return b.length===32?b.toString('hex'):null}catch{return null}
}
const mcPattern=/\(-1,8000000000000000,(\d+)\):([0-9a-f]{64}):([0-9a-f]{64})/i;
async function main(){
 mkdirSync('evidence',{recursive:true});
 const h=await json(new URL('https://testnet.tonapi.io/v2/blockchain/accounts/'+encodeURIComponent(account)+'/transactions?limit=15'));
 const t=h.transactions?.find(x=>hex(x.hash)===refundHash);
 const ts=t?.utime??t?.now;
 if(!t||!Number.isInteger(ts)||ts<1700000000)throw Error('Cannot locate pinned refund timestamp from TonAPI');
 console.log('F03_REFUND_DISPATCH_UNIX_TIME: '+ts);
 writeFileSync('evidence/refund-time.txt',String(ts)+'\n');
 const offsets=[-16,-10,-4,0,2,4,6,9,12,16,20,26,32,40,50];
 const tried=new Set();
 for(const delta of offsets){
  const url=new URL('https://testnet.toncenter.com/api/v2/lookupBlock');
  url.searchParams.set('workchain','-1');
  url.searchParams.set('shard','-9223372036854775808');
  url.searchParams.set('unixtime',String(ts+delta));
  let data;
  try {data=await json(url,true)}catch(e){console.log('LOOKUP_UNAVAILABLE_DELTA: '+delta+' '+e.message);continue}
  if(data.ok!==true||data.result?.workchain!==-1||!Number.isInteger(data.result?.seqno))continue;
  const b=data.result;
  const root=hex(b.root_hash),file=hex(b.file_hash);
  if(!root||!file)continue;
  const mc='(-1,8000000000000000,'+b.seqno+'):'+root.toUpperCase()+':'+file.toUpperCase();
  if(tried.has(mc))continue;
  tried.add(mc);
  console.log('F03_CANDIDATE_MC: '+mc+' offset='+delta);
  for(const index of [6,5,7,4,0,1,2,3]){
   let log;
   try {log=execFileSync('./lite-client',['-C','testnet.json','-i',String(index),'-t','25','-c','getaccount '+account+' '+mc],{encoding:'utf8',timeout:35000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']});}
   catch(e){
    log=(e.stdout?.toString()??'')+'\\n'+(e.stderr?.toString()??'');
    if(index===6)console.log('F03_MC_ACCOUNT_DIAGNOSTIC: '+b.seqno+' '+log.split('\\n').filter(x=>/error|failed|invalid|cannot|block handle|not in db|usage|unknown|argument/i.test(x)).slice(-4).join(' | ').slice(0,600));
    continue;
   }
   // A Lite Client success is not proof that historical block selection worked.
   // Parse actual returned block IDs (not merely the requested CLI argument).
   const normalized=log.replace(/\x1b\[[0-9;]*m/g,'');
   const blockRe='\\(-1,8000000000000000,\\d+\\):[0-9a-f]{64}:[0-9a-f]{64}';
   const returned=normalized.match(new RegExp('with respect to blocks ('+blockRe+') and','i'));
   const listed=normalized.match(new RegExp('BLK#1 = ('+blockRe+')','i'));
   const actual=returned?.[1]??listed?.[1]??null;
   const requested=mc.toUpperCase();
   if(!actual||actual.toUpperCase()!==requested){
    if(index===6)console.log('F03_HISTORICAL_MC_NOT_HONORED: '+b.seqno+' returned='+(actual??'ABSENT')+' requested='+mc);
    // Do not accept a successful getaccount call that fell back to latest state.
    break;
   }
   const match=[...normalized.matchAll(/with respect to blocks \\(-1,8000000000000000,(\\d+)\\):[0-9a-f]{64}:[0-9a-f]{64} and \\(0,8000000000000000,(\\d+)\\):[0-9a-f]{64}:[0-9a-f]{64}/gi)];
   if(match.length)console.log('F03_MC_SHARD_SEQNOS: '+b.seqno+' '+match[0][2]);
   try{
    const result=assertShardAccountProof(log,{account,masterchainBlock:mc,shardBlock:target});
    if(result.shardDescriptorChecked!==true)throw Error('No exact shard descriptor');
    writeFileSync('evidence/exact-mc.txt',mc+'\n');
    writeFileSync('evidence/verified-account-proof.log',log);
    console.log('F03_EXACT_REFUND_SHARD_MC_DISCOVERED: '+mc);
    console.log('F03_EXACT_ACCOUNT_SHARD_DESCRIPTOR_PROVEN_BY_LITE_CLIENT: true');
    console.log('F03_MC_CHECKPOINT_PROOF_STILL_REQUIRED: true');
    return;
   }catch(e) {
    if(index===6)console.log('F03_MC_PROOF_REJECT_REASON: '+b.seqno+' '+e.message);
    if(!/Exact authenticated Masterchain\/shard descriptor required/.test(e.message))throw e;
    break;
   }
  }
 }
 throw Error('No matching MC-shard descriptor in historical window; do not claim Masterchain finality');
}
main().catch(e=>{console.error('F03_MC_DISCOVERY_BLOCKED: '+e.message);process.exitCode=1});
