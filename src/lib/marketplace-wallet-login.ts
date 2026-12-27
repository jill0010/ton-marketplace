// Marketplace login: one SDK event, one server verification, one committed identity.
// The server owns challenge expiry and replay prevention. No polling or client timeout.
export type VerifiedWallet={verified:boolean;address:string;network:string;walletVersion:string};
export type ConnectionWallet={account:{address:string;chain:string;publicKey?:string;walletStateInit?:string};connectItems?:{tonProof?:unknown}};
type State={connecting:boolean;verifying:boolean;walletVerification:VerifiedWallet|null;feedback:"none"|"failed"|"unsupported"|"network"|"verified"};
type Dependencies={
 wallet:()=>ConnectionWallet|null;
 challenge:()=>Promise<string>;
 parameters:(payload:string|null)=>void;
 open:()=>Promise<void>;
 disconnect:()=>Promise<void>;
 verify:(wallet:ConnectionWallet,proof:Record<string,unknown>)=>Promise<unknown>;
 restore:()=>Promise<unknown>;
 publish:(state:State)=>void;
};
function validated(value:unknown,wallet:ConnectionWallet):VerifiedWallet|null{
 if(!value||typeof value!=="object")return null;
 const v=value as Record<string,unknown>;
 if(v.success!==true||v.verified!==true||v.address!==wallet.account.address||v.network!=="-239"||wallet.account.chain!=="-239"||typeof v.walletVersion!=="string")return null;
 return {verified:true,address:wallet.account.address,network:"-239",walletVersion:v.walletVersion};
}
export function createMarketplaceWalletLogin(d:Dependencies){
 let alive=true,ready=false,sealed=false,verifyingWallet:ConnectionWallet|null=null,phase:"idle"|"restoring"|"opening"|"waiting"|"verifying"|"disconnecting"="restoring",generation=0;
 let state:State={connecting:false,verifying:true,walletVerification:null,feedback:"none"};
 function publish(next:State){state=next;if(alive)d.publish(state)}
 function clear(feedback:State["feedback"]="none"){publish({connecting:false,verifying:false,walletVerification:null,feedback})}
 function invalidate(){
  if(!alive)return;
  const owns=phase==="opening"||phase==="waiting"||phase==="verifying";
  ++generation;sealed=true;phase="idle";verifyingWallet=null;clear("failed");
  if(owns)d.parameters(null);
 }
 function current(id:number){return alive&&id===generation}
 function same(wallet:ConnectionWallet){const w=d.wallet();return w?.account.address===wallet.account.address&&w.account.chain===wallet.account.chain}
 async function signOut(feedback:State["feedback"]="none"){
  if(!alive)return;
  const id=++generation;phase="disconnecting";clear(feedback);
  d.parameters(null);
  try{if(d.wallet())await d.disconnect()}catch{/* local login already cleared */}
  finally{if(current(id)){phase="idle";clear(feedback)}}
 }
 async function restoreWallet(wallet:ConnectionWallet){
  const id=++generation;phase="restoring";
  publish({connecting:false,verifying:true,walletVerification:null,feedback:"none"});
  try{
   const result=validated(await d.restore(),wallet);
   if(!current(id)||!same(wallet))return;
   if(!result){await signOut();return}
   phase="idle";publish({connecting:false,verifying:false,walletVerification:result,feedback:"verified"});
  }catch{if(current(id)&&same(wallet))await signOut()}
 }
 async function start(){
  if(!alive)return;
  ready=true;if(sealed)return;const wallet=d.wallet();
  if(wallet)await restoreWallet(wallet);else{phase="idle";clear()}
 }
 async function onWallet(wallet:ConnectionWallet|null){
  if(!alive||!ready||sealed||phase==="disconnecting")return;
  if(!wallet){
   // The SDK may report the disconnect of an old connection during a new scan.
   if(phase==="opening"||phase==="waiting")return;
   ++generation;phase="idle";clear();return;
  }
  if(phase==="opening")return;
  if(phase==="verifying"){
   if(verifyingWallet&&(verifyingWallet.account.address!==wallet.account.address||verifyingWallet.account.chain!==wallet.account.chain))invalidate();
   return;
  }
  if(phase!=="waiting"){
   if(state.walletVerification?.address===wallet.account.address&&wallet.account.chain==="-239")return;
   await restoreWallet(wallet);return;
  }
  const item=wallet.connectItems?.tonProof;
  if(wallet.account.chain!=="-239"){await signOut("network");return}
  if(!item||typeof item!=="object"||!("proof" in item)||!item.proof||typeof item.proof!=="object"||!wallet.account.walletStateInit){await signOut("unsupported");return}
  const id=++generation;phase="verifying";verifyingWallet=wallet;
  publish({connecting:false,verifying:true,walletVerification:null,feedback:"none"});
  try{
   const result=validated(await d.verify(wallet,item.proof as Record<string,unknown>),wallet);
   if(!current(id)||!same(wallet))return;
   if(!result){await signOut("failed");return}
   phase="idle";verifyingWallet=null;d.parameters(null);
   publish({connecting:false,verifying:false,walletVerification:result,feedback:"verified"});
  }catch{if(current(id)&&same(wallet))await signOut("failed")}
 }
 async function connect(force=false){
  if(!alive||!ready||phase==="opening"||phase==="verifying"||phase==="restoring"||phase==="disconnecting"||state.walletVerification&&!force)return;
  sealed=false;const id=++generation;phase="opening";
  publish({connecting:true,verifying:false,walletVerification:null,feedback:"none"});
  try{
   if(d.wallet())await d.disconnect();
   if(!current(id))return;
   const payload=await d.challenge();
   if(!current(id))return;
   if(!/^[a-f0-9]{64}$/.test(payload))throw Error("Invalid server challenge");
   d.parameters(payload);
   // Native modal owns the QR, wallet selection, cancellation and transport.
   phase="waiting";
   await d.open();
   if(current(id)&&phase==="waiting")clear();
  }catch{if(current(id))await signOut("failed")}
 }
 return {start,onWallet,connect,invalidate,disconnect:()=>signOut(),dispose(){const owns=phase==="opening"||phase==="waiting"||phase==="verifying";alive=false;++generation;if(owns)d.parameters(null)}};
}
