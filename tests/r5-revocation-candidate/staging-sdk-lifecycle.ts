// Review-only SDK lifecycle boundary. Tests inject an inert driver, not a real wallet.
import {createR5WalletSession,type R5WalletState} from "../../src/lib/offchain-device-session.ts";
import {assertStagingManifest,validateStagingIdentityLink} from "./staging-wallet-boundary.ts";
type Policy=Parameters<typeof assertStagingManifest>[0];
type Storage={getItem(k:string):Promise<string|null>;setItem(k:string,v:string):Promise<void>;removeItem(k:string):Promise<void>};
export type Driver={
 current:()=>unknown;
 subscribe:(observe:(wallet:unknown)=>void,fail:()=>void)=>()=>void;
 connect:(payload:string)=>string;
 stop:()=>void;
};
type Ports={policy:Policy;payload:string;verify:(body:Record<string,unknown>)=>Promise<boolean>;onState:(state:R5WalletState)=>void;
 createDriver:(manifest:string,storage:Storage)=>Driver;now:()=>number;schedule:(tick:()=>void)=>()=>void};
export function createStagingLifecycle(p:Ports){
 assertStagingManifest(p.policy);
 if(!/^offchain-test-v1:[0-9a-f]{64}$/.test(p.payload))throw Error("Invalid challenge");
 const data=new Map<string,string>();let closed=false,started=false,armed=false;
 let off:(()=>void)|undefined,stopTimer:(()=>void)|undefined;
 const storage:Storage={async getItem(k){return closed?null:data.get(k)??null},async setItem(k,v){if(!closed)data.set(k,v)},async removeItem(k){data.delete(k)}};
 const driver=p.createDriver(p.policy.manifestUrl,storage);
 const safely=(fn:(()=>void)|undefined)=>{try{fn?.()}catch{/* local state already sealed */}};
 const terminate=()=>{if(closed)return;closed=true;armed=false;data.clear();safely(off);safely(stopTimer);safely(driver.stop)};
 const session=createR5WalletSession({payload:p.payload,deadline:p.now()+110,now:p.now,current:driver.current,verify:p.verify,onState:s=>{try{p.onState(s)}catch{/* display cannot prevent cleanup */}},terminate});
 return {connect(){
  if(closed||started)throw Error("Attempt closed");started=true;
  try{
   off=driver.subscribe(w=>{if(armed&&!closed)void session.observe(w)},()=>session.fail());
   if(closed){safely(off);throw Error("Attempt closed")}
   const link=validateStagingIdentityLink(driver.connect(p.payload),p.payload,p.policy);
   if(closed)throw Error("Attempt closed");
   armed=true;stopTimer=p.schedule(()=>session.tick());
   if(closed){safely(stopTimer);throw Error("Attempt closed")}
   return link;
  }catch(e){session.fail();terminate();throw e}
 },close(){session.close();terminate()},state:()=>session.state()};
}
