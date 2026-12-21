import {captureConfig,checkOrigin,verifyChallenge,captureWalletProof,createMemoryStorage,createCaptureAttempt} from './contract.mjs';

const file=document.querySelector('#challenge'), connect=document.querySelector('#connect'),
  cancel=document.querySelector('#cancel'), output=document.querySelector('#export'),
  link=document.querySelector('#wallet-link'), status=document.querySelector('#status');
const attempt=createCaptureAttempt(), memory=createMemoryStorage();
let config, challenge, connector, abort, unsubscribe, timer, result, reading=false;
const epoch=()=>Math.floor(Date.now()/1000);
const setStatus=message=>{status.textContent=message};
const dropLink=()=>{link.hidden=true;link.removeAttribute('href')};
function stopTransport(){
  unsubscribe?.(); unsubscribe=null;
  abort?.abort(); abort=null;
  const old=connector;connector=null;
  if(old?.connected) void old.disconnect().catch(()=>{}).finally(memory.clear);
  else {
    // A delayed injected wallet reply after cancellation can still arrive at
    // the SDK. Never export it; close that in-memory transport if it connects.
    if(old){
      const late=old.onStatusChange(w=>{
        if(w){late();void old.disconnect().catch(()=>{}).finally(memory.clear)}
      });
    }
    memory.clear();
  }
  dropLink();
}
function finish(message){
  attempt.close();challenge=null;result=null;clearTimeout(timer);stopTransport();
  file.value='';file.disabled=true;connect.disabled=true;cancel.disabled=true;output.disabled=true;
  setStatus(message);
}
function onExpiry(){finish('HOLD：挑战已过期。请停止，不要重新签名。')}
try{
  config=captureConfig(__W04_CAPTURE_CONFIG__);
  checkOrigin(config,location.origin,window.isSecureContext && window.top===window);
  if(location.pathname!=='/' || location.search || location.hash) throw Error('W04_CAPTURE_HOLD');
  file.disabled=false;
  setStatus('等待已签发的挑战。未签发草案不能使用。');
}catch{finish('HOLD：未批准目标或安全环境。入口关闭。')}
file.addEventListener('change',async()=>{
  if(reading||attempt.state!=='ready'||!config||!file.files?.[0])return;
  reading=true;file.disabled=true;
  try{
    const f=file.files[0];
    if(f.size>8192)throw Error();
    const verified=await verifyChallenge(await f.text(),config,location.origin,
      window.isSecureContext && window.top===window);
    if(attempt.state!=='ready')return;
    challenge=verified;file.value='';
    timer=setTimeout(onExpiry,Math.max(0,challenge.expiresAt*1000-Date.now()));
    connect.disabled=false;cancel.disabled=false;
    setStatus('挑战签名及目标已匹配。确认钱包仅显示连接和控制证明，不含转账，再继续。');
  }catch{finish('HOLD：挑战无效或目标不符。不要重试本次许可。')}
});
connect.addEventListener('click',async()=>{
  if(attempt.state!=='ready'||!challenge)return;
  try{
    if(epoch()>=challenge.expiresAt) return onExpiry();
    attempt.begin();connect.disabled=true;cancel.disabled=false;
    // Lazy SDK import after challenge verification. No restoreConnection,
    // wallet discovery, Auth, DB, transfer or sign-data operation.
    // This exact SDK logs connection requests and responses via console.debug
    // and console.error. The isolated document has no diagnostics that need
    // raw proof. Silence console sinks before importing it; generic status
    // is displayed in the page. No effect outside this document.
    for(const level of ['debug','log','info','warn','error','trace','dir','table'])
      console[level]=()=>{};
    const {default:TonConnect}=await import('@tonconnect/sdk');
    if(attempt.state!=='pending'||!challenge)return;
    if(epoch()>=challenge.expiresAt)return onExpiry();
    connector=new TonConnect({manifestUrl:config.origin+'/tonconnect-manifest.json',
      storage:memory,analytics:{mode:'off'}});
    abort=new AbortController();
    unsubscribe=connector.onStatusChange(wallet=>{
      if(!wallet||attempt.state!=='pending')return;
      try{
        result=captureWalletProof(wallet,challenge,config);
        attempt.capture();stopTransport();
        output.disabled=false;cancel.disabled=false;
        setStatus('已捕获证明，尚未验签或激活。立即保存并交给本机执行器。');
      }catch{finish('HOLD：钱包、网络、挑战或证明不匹配。停止。')}
    },()=>finish('HOLD：钱包连接失败。停止，不要重试。'));
    const url=connector.connect(config.walletSource,{request:{tonProof:challenge.nonce},
      openingDeadlineMS:Math.max(1,challenge.expiresAt*1000-Date.now()),signal:abort.signal});
    if(attempt.state!=='pending')return;
    if('universalLink' in config.walletSource){
      const u=new URL(url),expected=new URL(config.walletSource.universalLink);
      if(u.origin!==expected.origin||u.pathname!==expected.pathname)throw Error();
      link.href=url;link.hidden=false;
      setStatus('在同设备打开已批准钱包；仅授权连接与 TON Proof。');
    } else setStatus('在已批准的浏览器钱包中确认，仅连接与 TON Proof。');
  }catch{finish('HOLD：钱包连接未建立。停止。')}
});
cancel.addEventListener('click',()=>finish('HOLD：已停止。不允许重新发起本次捕获。'));
output.addEventListener('click',()=>{
  if(attempt.state!=='captured'||!result||!challenge)return;
  if(epoch()>=challenge.expiresAt)return onExpiry();
  try{
    attempt.export();
    const url=URL.createObjectURL(new Blob([JSON.stringify(result)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='w04-private-wallet-proof.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    finish('已发起一次本地下载。请交给本机执行器核验；不代表权限激活成功。');
  }catch{finish('HOLD：本地导出失败。停止。')}
});
window.addEventListener('pagehide',()=>finish('HOLD：页面已离开。'),{once:true});
