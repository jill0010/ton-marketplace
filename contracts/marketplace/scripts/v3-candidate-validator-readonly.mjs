import {decodeV3IntegerGetter} from './verify-v3-production-testnet-bindings.mjs';
import {normalizeV3TestnetAddress} from './verify-v3-testnet.mjs';
const keys=['ca7a36e92d25f94e480c2fcc2ea9a275a2e24d86bae9f0ff008dbcedaec7beb1','bf53171515a6fdd03448391d4a97882dae78b582bfdcfbbe720ffbca6d9a11b3','2f5f127c63a371873b347b324cb600aa5abe7ea5aa6de909956b8f58ac45c427'];
const HISTORICAL_VERIFIER='kQALNPtOZ5AIkaEwf4hoDTdJwgVttAwDq2ONZwuJTTzrZy-k';
const address=normalizeV3TestnetAddress(process.argv[2]??HISTORICAL_VERIFIER);
async function get(method,stack=[]){
 for(let i=0;i<5;i++){
 const r=await fetch('https://testnet.toncenter.com/api/v2/runGetMethod',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json',...(process.env.TONCENTER_API_KEY?{'X-API-Key':process.env.TONCENTER_API_KEY}:{})},body:JSON.stringify({address,method,stack})});
 if([429,500,502,503,504].includes(r.status)&&i<4){await new Promise(resolve=>setTimeout(resolve,2000*2**i));continue;}
 if(!r.ok)throw Error(method+' HTTP '+r.status);
 const j=await r.json();if(j.ok!==true||j.result?.exit_code!==0)throw Error(method+' failed');
 await new Promise(resolve=>setTimeout(resolve,1200));
 return decodeV3IntegerGetter(j.result.stack);
 }
 throw Error('RPC unavailable');
}
const network=await get('verifierNetwork'),epoch=await get('verifierEpoch'),threshold=await get('verifierThreshold');
const validators=[];
for(let i=0;i<3;i++){const actual=await get('verifierValidatorKey',[['num','0x'+i.toString(16)]]);validators.push({index:i,actual:actual.toString(),expected:BigInt('0x'+keys[i]).toString(),matches:actual===BigInt('0x'+keys[i])});}
const matches=network===-3n&&epoch===1n&&threshold===3n&&validators.every(v=>v.matches);
console.log(JSON.stringify({address,network:network.toString(),epoch:epoch.toString(),threshold:threshold.toString(),validators,matches,rpcObservationOnly:true,noTransactionSent:true,mainnetApproved:false},null,2));
if(!matches)process.exitCode=1;
