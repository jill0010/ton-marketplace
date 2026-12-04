import {readFileSync} from 'node:fs';
import {createPrivateKey,createPublicKey,sign,verify} from 'node:crypto';
const keys=['ca7a36e92d25f94e480c2fcc2ea9a275a2e24d86bae9f0ff008dbcedaec7beb1','bf53171515a6fdd03448391d4a97882dae78b582bfdcfbbe720ffbca6d9a11b3','2f5f127c63a371873b347b324cb600aa5abe7ea5aa6de909956b8f58ac45c427'];
const challenge='TON-MARKETPLACE/OFFLINE-KEY-POSSESSION/TESTNET/-3/F03-01/2026-12-01/8c71b6d0f3e249a5b764d21c90ef358a';
const [mode,arg,path]=process.argv.slice(2);
const message=i=>Buffer.from(challenge+'/signer/'+i,'utf8');
if(mode==='sign'){
 if(!/^[012]$/.test(arg??'')||!path)throw Error('Usage: sign INDEX SEED_PATH');
 const i=Number(arg),seed=readFileSync(path,'utf8').trim();
 if(!/^[0-9a-f]{64}$/.test(seed))throw Error('Invalid seed');
 const key=createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+seed,'hex'),format:'der',type:'pkcs8'});
 const pub=createPublicKey(key).export({format:'der',type:'spki'}).subarray(-32).toString('hex');
 if(pub!==keys[i])throw Error('Public key mismatch');
 console.log(JSON.stringify({index:i,publicKey:pub,challenge,signature:sign(null,message(i),key).toString('hex')}));
}else if(mode==='verify'){
 const packets=JSON.parse(readFileSync(arg,'utf8'));
 if(!Array.isArray(packets)||packets.length!==3||new Set(packets.map(p=>p.index)).size!==3)throw Error('Require three distinct packets');
 for(const p of packets){
 if(!Number.isInteger(p.index)||p.index<0||p.index>2||p.publicKey!==keys[p.index]||p.challenge!==challenge||!/^[0-9a-f]{128}$/.test(p.signature))throw Error('Invalid packet');
 const key=createPublicKey({key:Buffer.from('302a300506032b6570032100'+p.publicKey,'hex'),format:'der',type:'spki'});
 if(!verify(null,message(p.index),key,Buffer.from(p.signature,'hex')))throw Error('Invalid signature');
 }
 console.log('3/3 offline key possession verified; no settlement authorization or independent custody claim');
}else throw Error('Use sign or verify');
