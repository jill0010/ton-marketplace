import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes,sign as signReview} from 'node:crypto';
import {beginCell,storeStateInit} from '@ton/core';
import {keyPairFromSeed,sign as signWalletFixture} from '@ton/crypto';
import {WalletContractV4} from '@ton/ton/dist/wallets/WalletContractV4.js';
import {CAPTURE_ORIGIN,reviewCaptureIntent,reviewDetachedProjection} from './capture-intent.mjs';
import {verifyChallenge,captureWalletProof} from '../w04-proof-capture/contract.mjs';
import {prepareActivationEvidence} from './evidence.mjs';
const h=b=>createHash('sha256').update(b).digest();
const hex=b=>h(b).toString('hex');

async function fixture(){
 // Purely synthetic keys and native Auth stub. No client, connection or real
 // wallet session. Even the exact public HTTPS origin is only a fixture string.
 const at=Math.floor(Date.now()/1000),signer=generateKeyPairSync('ed25519');
 const walletKey=keyPairFromSeed(randomBytes(32)),wallet=WalletContractV4.create({workchain:0,publicKey:walletKey.publicKey});
 const expected={head:'1'.repeat(40),sourceManifestSha256:hex('source'),artifactSha256:hex('artifact'),reviewSha256:hex('review'),preimageSha256:hex('preimage'),permitId:hex('permit'),actor:'11111111-1111-4111-8111-111111111111',sessionId:'22222222-2222-4222-8222-222222222222',wallet:wallet.address.toRawString()};
 const targetRef='a'.repeat(20),config={origin:CAPTURE_ORIGIN,targetSha256:hex(targetRef),publicKey:signer.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64'),walletSource:{jsBridgeKey:'tonkeeper'}};
 const intent={scope:'W04_TARGET_ROOT_ACTIVATION',targetRef,origin:config.origin,actor:expected.actor,sessionId:expected.sessionId,wallet:expected.wallet,nonce:hex(randomBytes(32)),permitId:expected.permitId,issuedAt:at-1,expiresAt:at+200};
 const {actor,sessionId,wallet:_,...pins}=expected;
 const ticket={scope:'W04_OFFLINE_CAPTURE_REVIEW_NOT_ACTIVATION',...pins,targetSha256:config.targetSha256,origin:config.origin,begin:at-2,end:at+900,recoveryValidUntil:at+1000,intent};
 const envelope=b=>({payload:b.toString('base64'),signature:signReview(null,b,signer.privateKey).toString('base64')});
 const args={config,expected,envelope:envelope(Buffer.from(JSON.stringify(ticket))),at};
 const reviewed=reviewCaptureIntent(args);
 const projection=reviewDetachedProjection({...args,projectionEnvelope:envelope(Buffer.from(reviewed.projectionPayload,'base64'))});
 const challenge=await verifyChallenge(JSON.stringify(projection),config,CAPTURE_ORIGIN,true,()=>at);
 const domain=Buffer.from(new URL(CAPTURE_ORIGIN).hostname),wc=Buffer.alloc(4),len=Buffer.alloc(4),time=Buffer.alloc(8);
 len.writeUInt32LE(domain.length);time.writeBigUInt64LE(BigInt(at));
 const digest=h(Buffer.concat([Buffer.from([255,255]),Buffer.from('ton-connect'),h(Buffer.concat([Buffer.from('ton-proof-item-v2/'),wc,wallet.address.hash,len,domain,time,Buffer.from(challenge.nonce)]))]));
 const raw={account:{address:wallet.address.toRawString(),chain:'-239',walletStateInit:beginCell().store(storeStateInit(wallet.init)).endCell().toBoc().toString('base64')},connectItems:{tonProof:{proof:{timestamp:at,domain:{value:domain.toString(),lengthBytes:domain.length},payload:challenge.nonce,signature:signWalletFixture(digest,walletKey.secretKey).toString('base64')}}}};
 const proof=captureWalletProof(raw,challenge,config,at);
 const claims={sub:actor,session_id:sessionId,role:'authenticated',aal:'aal2',is_anonymous:false,exp:at+250,amr:[{method:'totp',timestamp:at-1}]};
 const auth={getUser:async()=>({data:{user:{id:actor,is_anonymous:false}},error:null}),getClaims:async()=>({data:{claims},error:null})};
 return {args:{intent:reviewed.intent,auth,token:'synthetic-token',proof},claims};
}
test('bound projection -> existing capture adapter -> existing TON crypto + native Auth gate (synthetic)',async()=>{
 const f=await fixture(),result=await prepareActivationEvidence(f.args);
 assert.equal(result.evidence.wallet,f.args.intent.wallet);
 assert.equal(result.evidence.wallet_version,'V4R2');
 assert.equal(result.evidence.permit_id,f.args.intent.permitId);
 assert.equal(result.evidence.session_id,f.args.intent.sessionId);
 assert.equal(result.claims.aal,'aal2');
});
test('captured bound proof cannot be detached from signed nonce or native session',async()=>{
 const f=await fixture();
 await assert.rejects(()=>prepareActivationEvidence({...f.args,intent:{...f.args.intent,nonce:hex('other')}}),/EVIDENCE_HOLD/);
 f.claims.session_id='33333333-3333-4333-8333-333333333333';
 await assert.rejects(()=>prepareActivationEvidence(f.args),/EVIDENCE_HOLD/);
});
