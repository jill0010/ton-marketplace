// F03-01 non-settlement offline challenge. Node.js 20+. No network.
import {createHash,createPrivateKey,createPublicKey,sign,verify} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
const challenge="TON-MARKETPLACE-V3/F03-01/INDEPENDENT-OPERATOR-ATTESTATION/V1\nenvironment=TON-TESTNET\nnetworkGlobalId=-3\nverifierThreshold=3\npurpose=offline-custody-and-independent-review-challenge-only\nsettlementAuthorized=false\nbroadcastAuthorized=false\nmainnetAuthorized=false\nhistoricalS07VerifierThreshold=2\nhistoricalEvidenceMasterchain=98360221\nhistoricalEvidenceShard=103540951\nreferenceF03FinalityRun=46560844004\nreferenceF05NftOwnerRun=46733033341\nreferenceF05SellerCreditRun=46729392547\nreferenceF05BuyerRefundRun=46720841745\nrequiredSigners=0,1,2\nexpectedReview=review-evidence-independently-before-signing\n";
const keys=['ca7a36e92d25f94e480c2fcc2ea9a275a2e24d86bae9f0ff008dbcedaec7beb1','bf53171515a6fdd03448391d4a97882dae78b582bfdcfbbe720ffbca6d9a11b3','2f5f127c63a371873b347b324cb600aa5abe7ea5aa6de909956b8f58ac45c427'];
const digest=createHash('sha256').update(challenge,'utf8').digest();
const hash=digest.toString('hex');
const spki=Buffer.from('302a300506032b6570032100','hex');
const [mode,...args]=process.argv.slice(2);
function check(p){
 if(!Number.isInteger(p.index)||p.index<0||p.index>2||p.publicKey!==keys[p.index]||p.challengeHash!==hash||typeof p.signature!=='string'||!/^[a-f0-9]{128}$/.test(p.signature))throw Error('Packet mismatch');
 const key=createPublicKey({key:Buffer.concat([spki,Buffer.from(p.publicKey,'hex')]),format:'der',type:'spki'});
 if(!verify(null,digest,key,Buffer.from(p.signature,'hex')))throw Error('Invalid signature');
}
if(mode==='show'){console.log(challenge);console.log('SHA256:',hash);}
else if(mode==='sign'){
 if(args.length!==4||!['0','1','2'].includes(args[0])||args[2]!==hash)throw Error('Usage: sign INDEX LOCAL_KEY_FILE APPROVED_HASH OUTPUT_JSON');
 const index=Number(args[0]);
 const raw=readFileSync(args[1]);
 let key;
 try{const s=raw.toString('utf8').trim();key=/^[a-fA-F0-9]{64}$/.test(s)?createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),Buffer.from(s,'hex')]),format:'der',type:'pkcs8'}):createPrivateKey(raw);}finally{raw.fill(0);}
 if(key.asymmetricKeyType!=='ed25519')throw Error('Expected Ed25519 key');
 const publicKey=createPublicKey(key).export({format:'der',type:'spki'}).subarray(-32).toString('hex');
 if(publicKey!==keys[index])throw Error('Wrong enrolled key');
 const packet={index,publicKey,challengeHash:hash,signature:sign(null,digest,key).toString('hex')};
 check(packet);writeFileSync(args[3],JSON.stringify(packet,null,2)+'\n',{flag:'wx'});console.log('Public packet created; no settlement authorized.');
}else if(mode==='verify'){
 if(args.length!==3)throw Error('Exactly three packet files required');
 const packets=args.map(p=>JSON.parse(readFileSync(p,'utf8')));
 packets.forEach(check);
 if(new Set(packets.map(p=>p.index)).size!==3)throw Error('Duplicate signer');
 console.log(JSON.stringify({challengeHash:hash,offlineChallengeQuorumVerified:true,settlementAuthorized:false,f03OperationalPass:false,mainnetApproved:false},null,2));
}else throw Error('Usage: show | sign INDEX LOCAL_KEY_FILE APPROVED_HASH OUTPUT_JSON | verify V0.json V1.json V2.json');
