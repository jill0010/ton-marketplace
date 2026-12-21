"""Optional isolated Chromium/Playwright smoke. No actual wallet, network or Auth.

Run from repository root with a local Chromium executable:
  W04_FIXTURE_CHROMIUM=/path/to/chromium python3 tests/w04/proof-capture-browser-smoke.py
The browser sees a synthetic HTTPS origin fulfilled exclusively by route interception.
"""
import json
import mimetypes
import os
import pathlib
import subprocess
import tempfile
from playwright.sync_api import sync_playwright, expect

with tempfile.TemporaryDirectory(prefix='w04-proof-browser-') as tmp:
    fixture = pathlib.Path(tmp)
    root = fixture / 'site'
    subprocess.run(['node', '--input-type=module', '-'], check=True, env={**os.environ,'W04_FIXTURE_DIR':tmp}, input="""
import {generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {buildCapture} from './scripts/w04-proof-capture/build.mjs';
const dir=process.env.W04_FIXTURE_DIR,kp=generateKeyPairSync('ed25519');
const cfg={origin:'https://capture.fixture.invalid',targetSha256:'a'.repeat(64),publicKey:kp.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64'),walletSource:{jsBridgeKey:'fixtureWallet'}};
await buildCapture(cfg,join(dir,'site'));
const at=Math.floor(Date.now()/1000),p={scope:'W04_TARGET_ROOT_ACTIVATION_CAPTURE',origin:cfg.origin,targetSha256:cfg.targetSha256,permitId:'b'.repeat(64),nonce:'c'.repeat(64),wallet:'0:'+'d'.repeat(64),issuedAt:at-1,expiresAt:at+270};
const raw=Buffer.from(JSON.stringify(p));await writeFile(join(dir,'challenge.json'),JSON.stringify({payload:raw.toString('base64'),signature:sign(null,raw,kp.privateKey).toString('base64')}));
await writeFile(join(dir,'synthetic.json'),JSON.stringify({p,signature:randomBytes(64).toString('base64')}));
""",text=True)
    f = json.loads((fixture/'synthetic.json').read_text())
    p = f['p']
    headers = dict(line.strip().split(': ',1) for line in (root/'_headers').read_text().splitlines()[1:] if ': ' in line)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ['W04_FIXTURE_CHROMIUM'], args=[
            '--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-component-update',
            '--disable-sync','--single-process','--no-zygote'])
        ctx = browser.new_context(accept_downloads=True,service_workers='block')
        blocked=[]; errors=[]; console=[]
        def route(r):
            url=r.request.url
            if not url.startswith(p['origin']+'/'):
                blocked.append(True); r.abort(); return
            path=url.removeprefix(p['origin']+'/').split('?')[0]
            file=(root/(path or 'index.html')).resolve()
            if not file.is_relative_to(root.resolve()) or not file.is_file(): r.fulfill(status=404,body=''); return
            r.fulfill(status=200,body=file.read_bytes(),headers={**headers,'Content-Type':mimetypes.guess_type(str(file))[0] or 'application/octet-stream'})
        ctx.route('**/*',route)
        # The SDK is the actual locked one. Only the injected bridge is mocked.
        # No claim that the synthetic wallet proof has a valid TON signature.
        ctx.add_init_script('''(() => {
          const fixture='''+json.dumps(f)+'''; window.__fixtureCalls=[];
          const deviceInfo={platform:'browser',appName:'fixture',appVersion:'1',maxProtocolVersion:2,features:[]};
          window.fixtureWallet={tonconnect:{deviceInfo,walletInfo:{name:'fixture',app_name:'fixture'},isWalletBrowser:false,
           connect:async(v,m)=>{window.__fixtureCalls.push({type:'connect',message:m});const n=m.items.find(x=>x.name==='ton_proof')?.payload;
            return {event:'connect',id:0,payload:{device:deviceInfo,items:[
             {name:'ton_addr',address:fixture.p.wallet,network:'-239',walletStateInit:'te6ccgEBAQEAAgAAAA==',publicKey:'e'.repeat(64)},
             {name:'ton_proof',proof:{timestamp:Math.floor(Date.now()/1000),domain:{value:new URL(fixture.p.origin).hostname,lengthBytes:new URL(fixture.p.origin).hostname.length},payload:n,signature:fixture.signature}}]}};},
           listen:()=>()=>{},disconnect:()=>{window.__fixtureCalls.push({type:'disconnect'})},
           send:()=>{window.__fixtureCalls.push({type:'UNEXPECTED_RPC'});throw Error('unexpected')},
           restoreConnection:()=>{window.__fixtureCalls.push({type:'UNEXPECTED_RESTORE'});throw Error('unexpected restore')}
          }};
        })()''')
        page=ctx.new_page()
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:console.append(m.text))
        page.goto(p['origin']+'/')
        assert page.locator('#challenge').is_enabled(),page.locator('#status').inner_text()
        assert page.locator('#connect').is_disabled()
        page.locator('#challenge').set_input_files(str(fixture/'challenge.json'))
        expect(page.locator("#connect")).to_be_enabled(timeout=10000)
        page.locator('#connect').click()
        try: expect(page.locator("#export")).to_be_enabled(timeout=10000)
        except Exception:
            raise AssertionError('fixture capture failed: '+page.locator('#status').inner_text()+
                ' / call types '+str(page.evaluate('window.__fixtureCalls.map(x=>x.type)'))+
                ' / browser errors '+str(errors))
        with page.expect_download() as download: page.locator('#export').click()
        data=json.loads(pathlib.Path(download.value.path()).read_text())
        assert data['proof']['payload']==p['nonce'] and data['address']==p['wallet']
        assert page.locator('#export').is_disabled()
        calls=page.evaluate('window.__fixtureCalls')
        assert [x['type'] for x in calls].count('connect')==1
        assert not any(x['type'].startswith('UNEXPECTED') for x in calls)
        assert calls[0]['message']['manifestUrl']==p['origin']+'/tonconnect-manifest.json'
        assert sorted(x['name'] for x in calls[0]['message']['items'])==['ton_addr','ton_proof']
        assert not any(p['nonce'] in x or f['signature'] in x or p['wallet'] in x for x in console)
        assert not errors,errors
        page2=ctx.new_page()
        page2.goto(p['origin']+'/?invalid=1')
        assert page2.locator('#challenge').is_disabled()
        assert not blocked
        print('PASS: signed file -> locked SDK synthetic extension -> one private download; wrong URL HOLD; no external requests, sensitive console output, restore or transaction RPC.')
        browser.close()
