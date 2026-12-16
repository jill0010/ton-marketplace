// Development connection-only adapter. Separate ephemeral storage, no transaction or sign methods exposed.
import {TonConnect,CHAIN} from "@tonconnect/sdk";
export function createIsolatedWalletStorage(){
 const data=new Map<string,string>();
 return {async getItem(k:string){return data.get(k)??null},async setItem(k:string,v:string){data.set(k,v)},async removeItem(k:string){data.delete(k)},clear(){data.clear()}};
}
export function createIsolatedWalletConnection(onState:(state:"disconnected"|"testnet_connected"|"failed")=>void){
 const storage=createIsolatedWalletStorage();
 const connector=new TonConnect({manifestUrl:"https://freegment.com/freegment-tonconnect-manifest.json",storage});
 connector.setConnectionNetwork(CHAIN.TESTNET);
 let closed=false,started=false;
 const stop=connector.onStatusChange(w=>{
  if(closed)return;
  if(!w){onState("disconnected");return}
  if(w.account.chain!==CHAIN.TESTNET||!/^0:[0-9a-f]{64}$/.test(w.account.address)){onState("failed");void connector.disconnect().catch(()=>{});return}
  onState("testnet_connected");
 },()=>{if(!closed)onState("failed")});
 return {
  // Explicit external bridge only; never use the existing injected/mainnet connector.
  connect(){
   if(closed||started)throw Error("Connection already started");
   started=true;
   return connector.connect({universalLink:"https://app.tonkeeper.com/ton-connect",bridgeUrl:"https://bridge.tonapi.io/bridge"});
  },
  close(){
   if(closed)return;closed=true;stop();
   if(connector.connected)void connector.disconnect().catch(()=>{}).finally(()=>{connector.pauseConnection();storage.clear()});
   else{connector.pauseConnection();storage.clear()}
  }
 };
}
