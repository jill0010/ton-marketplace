// Review-only real SDK adapter. No restore or send/sign method is exposed.
import {TonConnect,CHAIN} from "npm:@tonconnect/sdk@5.1.2";
import {createR5WalletSession,type R5WalletState} from "../../src/lib/offchain-device-session.ts";
import {prepareStagingConnection} from "./staging-wallet-boundary.ts";
type Policy=Parameters<typeof prepareStagingConnection>[1];
type Ports={policy:Policy;payload:string;verify:(body:Record<string,unknown>)=>Promise<boolean>;onState:(state:R5WalletState)=>void};
export function createStagingSdkConnection(p:Ports){
 return prepareStagingConnection(p.payload,p.policy,settings=>{
  const data=new Map<string,string>();let sealed=false;
  const storage={async getItem(k:string){return sealed?null:data.get(k)??null},async setItem(k:string,v:string){if(!sealed)data.set(k,v)},async removeItem(k:string){data.delete(k)}};
  const sdk=new TonConnect({manifestUrl:settings.manifestUrl,storage});
  sdk.setConnectionNetwork(CHAIN.TESTNET);
  const now=()=>Math.floor(Date.now()/1000);
  let closed=false,timer:ReturnType<typeof setInterval>|undefined,unsubscribe:(()=>void)|undefined;
  const terminate=()=>{
   if(closed)return;closed=true;sealed=true;data.clear();unsubscribe?.();clearInterval(timer);
   // Pause immediately; never restore connection or expose SDK object.
   try{if(sdk.connected)void sdk.disconnect().catch(()=>{}).finally(()=>{try{sdk.pauseConnection()}catch{/* closed */}});else sdk.pauseConnection()}catch{/* closed */}
  };
  const session=createR5WalletSession({payload:p.payload,deadline:now()+110,now,current:()=>sdk.wallet,verify:p.verify,onState:p.onState,terminate});
  return {connect(){
   if(closed)throw Error("Closed");
   unsubscribe=sdk.onStatusChange(w=>{void session.observe(w)},()=>session.fail());
   if(closed){unsubscribe();throw Error("Closed")}
   timer=setInterval(()=>session.tick(),1000);
   return sdk.connect({universalLink:"https://app.tonkeeper.com/ton-connect",bridgeUrl:"https://bridge.tonapi.io/bridge"},{request:{tonProof:p.payload}});
  },close(){session.close();terminate()}};
 });
}
