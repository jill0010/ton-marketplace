// Development connection-only adapter. Separate ephemeral storage, no transaction or sign methods exposed.
import {TonConnect,CHAIN} from "@tonconnect/sdk";
export function createIsolatedWalletStorage(){
 const data=new Map<string,string>();
 return {async getItem(k:string){return data.get(k)??null},async setItem(k:string,v:string){data.set(k,v)},async removeItem(k:string){data.delete(k)},clear(){data.clear()}};
}
export function createIsolatedWalletConnection(payload:string,verify:(body:Record<string,unknown>)=>Promise<boolean>,onState:(state:"disconnected"|"testnet_connected"|"failed")=>void){
 if(!/^offchain-test-v1:[0-9a-f]{64}$/.test(payload))throw Error("Invalid proof challenge");
 const storage=createIsolatedWalletStorage();
 const connector=new TonConnect({manifestUrl:"https://freegment.com/freegment-tonconnect-manifest.json",storage});
 connector.setConnectionNetwork(CHAIN.TESTNET);
 let closed=false,started=false,seq=0;
 const stop=connector.onStatusChange(async w=>{
  const n=++seq;
  if(closed)return;
  if(!w){onState("disconnected");return}
  if(w.account.chain!==CHAIN.TESTNET||!/^0:[0-9a-f]{64}$/.test(w.account.address)){onState("failed");void connector.disconnect().catch(()=>{});return}
  const item=w.connectItems?.tonProof;
  if(!item||!("proof" in item)||item.proof.payload!==payload||!w.account.walletStateInit){onState("failed");void connector.disconnect().catch(()=>{});return}
  try{
   const ok=await verify({action:"verify-offchain-test-wallet-proof",network:w.account.chain,address:w.account.address,state_init:w.account.walletStateInit,public_key:w.account.publicKey,proof:item.proof});
   if(closed||n!==seq)return;
   if(ok&&connector.wallet?.account.address===w.account.address&&connector.wallet?.account.chain===CHAIN.TESTNET)onState("testnet_connected");
   else{onState("failed");void connector.disconnect().catch(()=>{})}
  }catch{if(!closed&&n===seq){onState("failed");void connector.disconnect().catch(()=>{})}}
 },()=>{if(!closed)onState("failed")});
 return {
  // Explicit external bridge only; never use the existing injected/mainnet connector.
  connect(){
   if(closed||started)throw Error("Connection already started");
   started=true;
   return connector.connect({universalLink:"https://app.tonkeeper.com/ton-connect",bridgeUrl:"https://bridge.tonapi.io/bridge"},{request:{tonProof:payload}});
  },
  close(){
   if(closed)return;closed=true;stop();
   if(connector.connected)void connector.disconnect().catch(()=>{}).finally(()=>{connector.pauseConnection();storage.clear()});
   else{connector.pauseConnection();storage.clear()}
  }
 };
}
