// Private offline candidate only. A future signed, target-bound owner-local
// wrapper must construct auth from the fixed Staging URL/public key and
// authenticate the independent one-attempt intent before calling this module.
// No network client construction, no DB mutation, no public HTTP endpoint.
import {verifyActivationTonProof} from './proof.generated.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]{64}$/;
const fields=['scope','targetRef','origin','actor','sessionId','wallet','nonce','permitId','issuedAt','expiresAt'];
const fail=()=>{throw Error('W04_ACTIVATION_EVIDENCE_HOLD')};
export async function prepareActivationEvidence({auth,token,intent,proof}){
 const start=Math.floor(Date.now()/1000);
 if(!intent||Object.keys(intent).length!==fields.length||!fields.every(k=>Object.hasOwn(intent,k))||
   intent.scope!=='W04_TARGET_ROOT_ACTIVATION'||!/^[a-z0-9]{20}$/.test(intent.targetRef)||
   !uuid.test(intent.actor)||!uuid.test(intent.sessionId)||!/^0:[0-9a-f]{64}$/.test(intent.wallet)||
   !hex.test(intent.nonce)||!hex.test(intent.permitId)||!Number.isSafeInteger(intent.issuedAt)||!Number.isSafeInteger(intent.expiresAt)||
   intent.issuedAt>start||intent.expiresAt<=start||intent.expiresAt-intent.issuedAt>300||intent.expiresAt<=intent.issuedAt||
   typeof token!=='string'||token.length>10000||!token||typeof intent.origin!=='string')fail();
 let origin;try{origin=new URL(intent.origin)}catch{fail()}
 if(origin.protocol!=='https:'||origin.origin!==intent.origin||origin.port||
   ['freegment.com','www.freegment.com','ton-marketplace-cvj.pages.dev'].includes(origin.hostname))fail();
 // Same authoritative native Auth methods as W04; never decode unsigned claims
 // or trust caller-supplied actor/session, metadata, a bool, or a wallet address.
 const [u,c]=await Promise.all([auth.getUser(token),auth.getClaims(token)]);
 const user=u?.data?.user,claims=c?.data?.claims;
 if(u.error||c.error||!user||!claims||user.id!==intent.actor||claims.sub!==intent.actor||
  claims.session_id!==intent.sessionId||user.is_anonymous!==false||claims.is_anonymous!==false||
  claims.role!=='authenticated'||claims.aal!=='aal2'||!Number.isSafeInteger(claims.exp)||claims.exp<=start||
  !Array.isArray(claims.amr))fail();
 const totp=claims.amr.find(x=>x?.method==='totp'&&Number.isSafeInteger(x.timestamp)&&x.timestamp>=start-300&&x.timestamp<=start+5);
 if(!totp)fail();
 // Verify the real TON Connect signature, StateInit, wallet code/public key,
 // domain, timestamp, network and exact payload using the existing verifier.
 let verified;try{verified=await verifyActivationTonProof(proof,origin.hostname)}catch{fail()}
 const end=Math.floor(Date.now()/1000);
 if(verified.address!==intent.wallet||verified.payload!==intent.nonce||!Number.isSafeInteger(verified.timestamp)||
  verified.timestamp<intent.issuedAt||verified.timestamp>end+5||end>=intent.expiresAt||end>=claims.exp||totp.timestamp<end-300)fail();
 // Private in-memory result only. Do not serialize into tickets, logs, GitHub or
 // frontend. Future SQL wrapper binds these objects as parameters in one txn.
 return Object.freeze({claims:Object.freeze({sub:claims.sub,session_id:claims.session_id,role:claims.role,aal:claims.aal,is_anonymous:false,exp:claims.exp,amr:[{method:'totp',timestamp:totp.timestamp}]}),
  evidence:Object.freeze({actor:claims.sub,session_id:claims.session_id,wallet:verified.address,wallet_version:verified.walletVersion,
   permit_id:intent.permitId,proof_at:verified.timestamp,issued_at:intent.issuedAt,expires_at:intent.expiresAt})});
}
