import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import {captureConfig,verifyChallenge,captureWalletProof,createCaptureAttempt,createMemoryStorage} from '../../scripts/w04-proof-capture/contract.mjs';

const at=1700000000;
const kp=generateKeyPairSync('ed25519');
const cfg={origin:'https://w04-proof.fixture.invalid',targetSha256:'a'.repeat(64),
 publicKey:kp.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64'),
 walletSource:{universalLink:'https://wallet.fixture.invalid/connect',bridgeUrl:'https://bridge.fixture.invalid/bridge'}};
const challenge={scope:'W04_TARGET_ROOT_ACTIVATION_CAPTURE',origin:cfg.origin,targetSha256:cfg.targetSha256,
 permitId:'b'.repeat(64),nonce:'c'.repeat(64),wallet:'0:'+'d'.repeat(64),issuedAt:at-1,expiresAt:at+200};
const envelope=(p=challenge,key=kp.privateKey)=>{
 const bytes=Buffer.from(JSON.stringify(p));
 return JSON.stringify({payload:bytes.toString('base64'),signature:sign(null,bytes,key).toString('base64')});
};
const verify=(text=envelope(),c=cfg,origin=cfg.origin,secure=true,time=at)=>verifyChallenge(text,c,origin,secure,()=>time);
const wallet=()=>({account:{address:challenge.wallet,chain:'-239',walletStateInit:'te6ccgEBAQEAAgAAAA==',publicKey:'e'.repeat(64)},
 connectItems:{tonProof:{proof:{payload:challenge.nonce,signature:randomBytes(64).toString('base64'),timestamp:at,
 domain:{value:new URL(cfg.origin).hostname,lengthBytes:new URL(cfg.origin).hostname.lengthBytes??new URL(cfg.origin).hostname.length}}}}});

test('signed challenge pins exact scope, origin, target and max 5-minute lifetime',async()=>{
 assert.deepEqual(await verify(),challenge);
 assert.ok(Object.isFrozen(await verify()));
 for(const p of [{scope:'W04_OTHER'},{origin:'https://wrong.invalid'},{targetSha256:'f'.repeat(64)},
  {expiresAt:at-1},{expiresAt:at+300},{issuedAt:at+1},{nonce:'oops'},{wallet:'0:bad'},{actor:'no private identity'}])
  await assert.rejects(verify(envelope({...challenge,...p})),/W04_CAPTURE_HOLD/);
});
test('reject unsigned old permit, forged key, altered signed payload, insecure/production origin',async()=>{
 const wrong=generateKeyPairSync('ed25519').privateKey;
 const e=JSON.parse(envelope()); e.payload=Buffer.from(JSON.stringify({...challenge,nonce:'1'.repeat(64)})).toString('base64');
 for(const arg of [JSON.stringify({status:'UNSIGNED_HOLD'}),envelope(challenge,wrong),JSON.stringify(e),'x'.repeat(8193)])
  await assert.rejects(verify(arg),/W04_CAPTURE_HOLD/);
 await assert.rejects(verify(envelope(),cfg,'https://wrong.invalid'),/W04_CAPTURE_HOLD/);
 await assert.rejects(verify(envelope(),cfg,cfg.origin,false),/W04_CAPTURE_HOLD/);
 for(const origin of ['https://freegment.com','https://www.freegment.com','https://ton-marketplace-cvj.pages.dev','http://fixture.invalid','https://a.invalid:444','https://a.invalid/path'])
  assert.throws(()=>captureConfig({...cfg,origin}),/W04_CAPTURE_HOLD/);
});
test('wallet capture outputs only original verifier wire fields, not Auth or intent',()=>{
 const w=wallet(),p=captureWalletProof(w,challenge,cfg,at);
 assert.deepEqual(Object.keys(p).sort(),['address','network','proof','public_key']);
 assert.deepEqual(Object.keys(p.proof).sort(),['domain','payload','signature','state_init','timestamp']);
 assert.equal(p.proof.payload,challenge.nonce);
 for(const change of [w=>w.account.address='0:'+'f'.repeat(64),w=>w.account.chain='-3',
   w=>w.account.walletStateInit='',w=>w.connectItems.tonProof.proof.payload='1'.repeat(64),
   w=>w.connectItems.tonProof.proof.domain.value='wrong.invalid',w=>w.connectItems.tonProof.proof.timestamp=at-2,
   w=>w.connectItems.tonProof={error:{code:1}},w=>w.connectItems.tonProof.proof.signature='bad']){
  const x=wallet();change(x);assert.throws(()=>captureWalletProof(x,challenge,cfg,at),/W04_CAPTURE_HOLD/);
 }
 assert.throws(()=>captureWalletProof(w,challenge,cfg,challenge.expiresAt),/W04_CAPTURE_HOLD/);
});
test('single local attempt, one export and memory-only transport storage',async()=>{
 const a=createCaptureAttempt();assert.throws(()=>a.export());a.begin();assert.throws(()=>a.begin());
 a.capture();a.export();assert.throws(()=>a.export());assert.throws(()=>a.begin());
 const b=createCaptureAttempt();b.close();assert.throws(()=>b.begin());
 const storage=createMemoryStorage();await storage.setItem('x','fixture');assert.equal(await storage.getItem('x'),'fixture');
 storage.clear();assert.equal(await storage.getItem('x'),null);
});
test('build config denies unexpected wallet source and real default/secret fields',()=>{
 for(const source of [{},{bridgeUrl:'http://bridge.invalid',universalLink:'https://wallet.invalid'},{jsBridgeKey:'__proto__'},{jsBridgeKey:'wallet',token:'bad'}])
  assert.throws(()=>captureConfig({...cfg,walletSource:source}),/W04_CAPTURE_HOLD/);
 assert.throws(()=>captureConfig({...cfg,token:'private'}),/W04_CAPTURE_HOLD/);
 assert.equal(captureConfig({...cfg,walletSource:{jsBridgeKey:'wallet'}}).walletSource.jsBridgeKey,'wallet');
});
test('isolated locked Vite build emits fresh same-origin manifest and restrictive hosting headers',async()=>{
 const {buildCapture,headersFor}=await import('../../scripts/w04-proof-capture/build.mjs');
 const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path');
 const out=await fs.mkdtemp(path.join(os.tmpdir(),'w04-proof-test-'));
 try{
  await buildCapture(cfg,out);
  const manifest=JSON.parse(await fs.readFile(path.join(out,'tonconnect-manifest.json'),'utf8'));
  assert.deepEqual(manifest,{url:cfg.origin,name:'W04 Staging proof only',iconUrl:cfg.origin+'/wallet-proof.png'});
  const files=await fs.readdir(out);assert.deepEqual(files.sort(),['_headers','assets','index.html','tonconnect-manifest.json','wallet-proof.png']);
  assert.match(headersFor(cfg).join('\n'),/connect-src 'self' https:\/\/bridge\.fixture\.invalid;/);
  assert.match(headersFor(cfg).join('\n'),/frame-ancestors 'none'/);
  assert.doesNotMatch(headersFor(cfg).join('\n'),/script-src 'unsafe-inline'|connect-src \*/);
  await assert.rejects(buildCapture(cfg,out),/W04_CAPTURE_BUILD_OUTPUT_NOT_EMPTY/);
 }finally{await fs.rm(out,{recursive:true,force:true})}
});
