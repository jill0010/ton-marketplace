// Review-only event binding for connection-only page. Never persists wallet links or proof.
import {createCrossTabPage} from "./cross-tab.ts";
type Page=ReturnType<typeof createCrossTabPage>;
type Events={addEventListener:(name:string,cb:(event:unknown)=>void)=>void;removeEventListener:(name:string,cb:(event:unknown)=>void)=>void};
export function bindCandidatePageEvents(page:Page,events:Events,notify:()=>void){
 let closed=false;
 const seal=()=>{if(closed)return;page.externalChange();notify()};
 const storage=(e:unknown)=>{
  const k=(e as {key?:unknown}|null)?.key;
  if(k===null||k==="r5-wallet-recovery-v1")seal();
 };
 const pagehide=()=>seal();
 const offline=()=>seal();
 const authchange=()=>seal();
 events.addEventListener("storage",storage);
 events.addEventListener("pagehide",pagehide);
 events.addEventListener("offline",offline);
 // Host auth adapter invokes this callback on actual identity/session change.
 return {authchange,dispose(){
  if(closed)return;seal();closed=true;
  events.removeEventListener("storage",storage);events.removeEventListener("pagehide",pagehide);events.removeEventListener("offline",offline);
 }};
}
