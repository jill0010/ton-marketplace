// Development connection-only adapter. Separate ephemeral storage, no transaction or sign methods exposed.
import {TonConnect,CHAIN} from "@tonconnect/sdk";
import {createR5WalletSession,validateR5WalletLink,r5ManifestUrl,type R5WalletState} from "./offchain-device-session";
export function createIsolatedWalletStorage(){
 const data=new Map<string,string>();let closed=false;
 return {async getItem(k:string){return closed?null:data.get(k)??null},async setItem(k:string,v:string){if(!closed)data.set(k,v)},async removeItem(k:string){data.delete(k)},clear(){closed=true;data.clear()}};
}
export function createIsolatedWalletConnection(payload:string,verify:(body:Record<string,unknown>)=>Promise<boolean>,onState:(state:R5WalletState)=>void,deadline=Math.floor(Date.now()/1000)+110){
 if(!/^offchain-test-v1:[0-9a-f]{64}$/.test(payload))throw Error("Invalid proof challenge");
 const storage=createIsolatedWalletStorage();
 const connector=new TonConnect({manifestUrl:r5ManifestUrl,storage});
 connector.setConnectionNetwork(CHAIN.TESTNET);
 const now=()=>Math.floor(Date.now()/1000);
 let started=false,closed=false,timer:ReturnType<typeof setInterval>|undefined,stop:(()=>void)|undefined;
 function terminate(){
  if(closed)return;closed=true;stop?.();if(timer!==undefined)clearInterval(timer);
  // Prevent late bridge writes restoring closed in-memory storage.
  storage.clear();
  const pause=()=>{try{connector.pauseConnection()}catch{/* closed */}};
  if(connector.connected)void connector.disconnect().catch(()=>{}).finally(pause);
  else pause();
 }
 const session=createR5WalletSession({payload,deadline,now,current:()=>connector.wallet,verify,onState,terminate});
 stop=connector.onStatusChange(w=>{void session.observe(w)},()=>session.fail());
 if(closed)stop();
 else timer=setInterval(()=>session.tick(),1000);
 return {
  connect(){
   if(closed||started)throw Error("Connection already started");
   started=true;session.tick();if(closed)throw Error("Connection expired");
   try{
    const link=connector.connect({universalLink:"https://app.tonkeeper.com/ton-connect",bridgeUrl:"https://bridge.tonapi.io/bridge"},{request:{tonProof:payload}});
    return validateR5WalletLink(link,payload);
   }catch(e){session.fail();throw e}
  },
  state:session.state,
  close(){session.close();terminate()}
 };
}
