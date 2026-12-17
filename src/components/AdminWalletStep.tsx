import {useEffect,useRef,useState} from "react";
import {useAdminSession} from "./AdminSessionProvider";
import {useAdminWalletConfirmation} from "./useAdminWalletConfirmation";
import type {AdminWalletStepStatus} from "../lib/admin-operation-scope";
type Props={onVerified:()=>Promise<void>;legacy:React.ReactNode};
export function AdminWalletStep(props:Props){
 const {admission}=useAdminSession();
 if(!admission?.sessionKey)return <p role="status">正在核验管理会话…</p>;
 return <AdminWalletStepInner key={JSON.stringify([admission.actor,admission.sessionKey,admission.sessionAal,admission.address,admission.walletOnly])} {...props}/>;
}
function AdminWalletStepInner({onVerified,legacy}:Props){
 const {readStepStatus,confirmStep}=useAdminWalletConfirmation();
 const [view,setView]=useState<{source:typeof readStepStatus;status:AdminWalletStepStatus|null;error:string;notice:string}|null>(null),[busy,setBusy]=useState(false);
 const lease=useRef<{active:boolean}|null>(null),flight=useRef(false);
 const current=view?.source===readStepStatus?view:null,status=current?.status??null;
 useEffect(()=>{
  const own={active:true};lease.current=own;
  void readStepStatus().then(status=>{if(own.active)setView({source:readStepStatus,status,error:"",notice:""})}).catch(()=>{if(own.active)setView({source:readStepStatus,status:null,error:"钱包复核状态暂不可用，请刷新会话。",notice:""})});
  return()=>{own.active=false};
 },[readStepStatus]);
 async function sign(){
  const own=lease.current;if(!own?.active||flight.current||!status||status.mode==="disabled")return;
  flight.current=true;setBusy(true);setView({source:readStepStatus,status,error:"",notice:""});
  try{
   const checked=await confirmStep(status.mode);
   if(!own.active)return;
   setView({source:readStepStatus,status:checked,error:"",notice:checked.mode==="observe"?"签名核验成功（观察模式，不改变现有权限）。":"钱包复核成功，五分钟内可按原权限提交敏感操作。"});await onVerified();
  }catch(e){if(own.active)setView({source:readStepStatus,status:null,error:e instanceof Error?e.message:"钱包签名未完成。",notice:""})}
  finally{flight.current=false;if(lease.current?.active)setBusy(false)}
 }
 if(!status)return <p role="status" className="text-sm text-amber-200">{current?.error||"正在核验钱包复核状态…"}</p>;
 if(status.mode==="disabled")return <>{legacy}</>;
 return <div className="space-y-3"><section className="rounded-lg border border-white/10 p-3 space-y-2"><p>通过当前管理钱包确认敏感操作，只签署身份验证文字，不转账。</p><button type="button" className="rounded-lg border border-white/20 px-3 py-2" disabled={busy} onClick={()=>void sign()}>{busy?"等待钱包确认…":"钱包签名验证"}</button>{current?.notice&&<p role="status" className="text-emerald-300">{current.notice}</p>}</section>{status.mode==="observe"&&legacy}</div>;
}
