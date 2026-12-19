import {adminNativeScope,sameAdminNativeSession,type AdminNativeScope} from "./admin-native-scope.ts";
type Factor={id:string;label:string};
type View={ready:boolean;busy:boolean;checked:boolean;error:string;factors:Factor[];factor:string;qr:string;code:string};
const blank=():View=>({ready:false,busy:false,checked:false,error:"",factors:[],factor:"",qr:"",code:""});
type Ports={exclusive:<T>(live:()=>boolean,run:()=>Promise<T>)=>Promise<T>;now:()=>number;session:()=>Promise<unknown>;assurance:()=>Promise<unknown>;factors:()=>Promise<Factor[]>;enroll:()=>Promise<{id:string;image:string}>;verify:(factor:string,code:string)=>Promise<void>};
export function createAdsMfaController(p:Ports){
 let view=blank(),scope:AdminNativeScope|null=null,epoch=0,active=false,sealed=false;
 const listeners=new Set<()=>void>();
 const write=(next:View)=>{view=next;for(const notify of listeners)notify()};
 const patch=(v:Partial<View>)=>write({...view,...v});
 const clear=()=>{++epoch;scope=null;write(blank())};
 const live=(n:number)=>active&&n===epoch;
 const read=async()=>adminNativeScope(await p.session(),p.now());
 const exact=async(n:number,before:AdminNativeScope)=>{const after=await read();if(!live(n)||!after||!sameAdminNativeSession(before,after))throw Error("Session changed");return after};
 const start=()=>{active=true;sealed=false;clear()};
 const invalidate=()=>{sealed=true;clear();write({...blank(),checked:true,error:"登录状态已变化，请重新检查验证状态。"})};
 const stop=()=>{active=false;clear()};
 function authEvent(event:string,session:unknown){
  if(!active)return false;
  const next=adminNativeScope(session,p.now());
  if(event==="SIGNED_OUT"||!next){invalidate();return false}
  if(sealed)return false;
  // Same-session refresh may extend the token expiry but may not grant MFA.
  if(scope&&sameAdminNativeSession(scope,next)&&scope.aal===next.aal){scope=next;return false}
  clear();scope=next;return true;
 }
 async function inspect(explicit=false){
  if(!active||view.busy||sealed&&!explicit)return;
  if(explicit)sealed=false;
  const n=++epoch;write({...blank(),busy:true});
  try{
   const before=await read();if(!live(n))return;if(!before)throw Error("Session missing");scope=before;
   const level=await p.assurance(),after=await exact(n,before);
   if(level==="aal2"&&after.aal==="aal2"){scope=after;write({...blank(),ready:true,checked:true});return}
   if(level!=="aal1"||after.aal!=="aal1")throw Error("Assurance mismatch");
   const factors=await p.factors(),last=await exact(n,before);
   if(last.aal!=="aal1")throw Error("Assurance changed");
   scope=last;write({...blank(),checked:true,factors,factor:factors[0]?.id??""});
  }catch{if(live(n)){scope=null;write({...blank(),checked:true,error:"无法读取二次验证状态，请重新登录后重试。"})}}
 }
 async function enroll(){
  if(!active||view.busy||!view.checked||view.ready||view.factors.length||view.factor||!scope)return;
  const n=++epoch,before=scope;patch({busy:true,error:"",code:"",qr:""});
  try{
   const {r,after}=await p.exclusive(()=>live(n),async()=>{
    const current=await exact(n,before);if(current.aal!=="aal1")throw Error("Assurance changed");
    const r=await p.enroll(),after=await exact(n,before);return {r,after};
   });if(!live(n))return;
   if(after.aal!=="aal1"||!r.id||typeof r.image!=="string"||!r.image.startsWith("data:image/svg+xml;")||r.image.length>65536)throw Error("Invalid enrollment");
   scope=after;patch({factor:r.id,qr:r.image});
  }catch{if(live(n)){scope=null;write({...blank(),checked:true,error:"绑定验证器未确认，请重新检查验证状态。"})}}
  finally{if(live(n))patch({busy:false})}
 }
 async function verify(){
  if(!active||view.busy||view.ready||!scope||!view.factor||!/^\d{6}$/.test(view.code))return;
  const n=++epoch,before=scope,{factor,code}=view;patch({busy:true,error:"",code:""});
  try{
   const {level,after}=await p.exclusive(()=>live(n),async()=>{
    const current=await exact(n,before);if(current.aal!=="aal1")throw Error("Assurance changed");
    await p.verify(factor,code);
    if(!live(n))throw Error("Session changed");
    const level=await p.assurance(),after=await exact(n,before);return {level,after};
   });if(!live(n))return;
   if(level!=="aal2"||after.aal!=="aal2")throw Error("MFA session missing");
   scope=after;write({...blank(),ready:true,checked:true});
  }catch{if(live(n)){scope=null;write({...blank(),checked:true,error:"二次验证未确认，请重新检查验证状态。"})}}
  finally{if(live(n))patch({busy:false})}
 }
 function tick(){if(scope&&p.now()>=scope.expiresAt)invalidate()}
 return {start,stop,invalidate,authEvent,inspect,enroll,verify,tick,getSnapshot:()=>view,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn)}},setCode:(code:string)=>{if(active&&!view.busy)patch({code:code.replace(/\D/g,"").slice(0,6)})},setFactor:(factor:string)=>{if(active&&!view.busy&&view.factors.some(f=>f.id===factor))patch({factor,code:"",qr:""})}};
}
