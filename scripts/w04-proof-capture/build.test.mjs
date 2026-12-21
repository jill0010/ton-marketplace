import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {buildCapture} from './build.mjs';
import {headersFor} from './contract.mjs';
const kp=generateKeyPairSync('ed25519');
const cfg={origin:'https://w04-proof.fixture.invalid',targetSha256:'a'.repeat(64),
 publicKey:kp.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64'),
 walletSource:{universalLink:'https://wallet.fixture.invalid/connect',bridgeUrl:'https://bridge.fixture.invalid/bridge'}};
test('isolated locked Vite build emits fresh same-origin manifest and restrictive hosting headers',async()=>{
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
