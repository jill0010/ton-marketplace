import {useEffect,useRef,useState} from "react";
import {useAdminWalletConfirmation} from "./useAdminWalletConfirmation";
import type {AdminWalletStepStatus} from "../lib/admin-operation-scope";
export function AdminWalletStep({onVerified,legacy}:{onVerified:()=>Promise<void>;legacy:React.ReactNode}){
 const {readStepStatus,confirmStep}=useAdminWalletConfirmation(),[status,setStatus]=useState<AdminWalletStepStatus|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const generation=useRef(0),flight=useRef(false),mounted=useRef(false);
 useEffect(()=>{
  const id=++generation.current;mounted.current=true;setStatus(null);setNotice("");setError("");
  void readStepStatus().then(s=>{if(id===generation.current)setStatus(s)}).catch(()=>{if(id===generation.current)setError("钱包复核状态暂不可用，请刷新会话。")});
  return()=>{mounted.current=false;++generation.current};
 },[readStepStatus]);
 async function sign(){
  if(flight.current||!status||status.mode==="disabled")return;
  const id=generation.current;flight.current=true;setBusy(true);setError("");setNotice("");
  const live=()=>mounted.current&&id===generation.current;
  try{
   const checked=await confirmStep(status.mode);
   if(!live())return;
   setStatus(checked);setNotice(checked.mode==="observe"?"签名核验成功（观察模式，不改变现有权限）。":"钱包复核成功，五分钟内可按原权限提交敏感操作。");await onVerified();
  }catch(e){if(live())setError(e instanceof Error?e.message:"钱包签名未完成。")}
  finally{flight.current=false;if(mounted.current)setBusy(false)}
 }
 if(!status)return <p role="status" className="text-sm text-amber-200">{error||"正在核验钱包复核状态…"}</p>;
 if(status.mode==="disabled")return <>{legacy}</>;
 return <div className="space-y-3"><section className="rounded-lg border border-white/10 p-3 space-y-2"><p>通过当前管理钱包确认敏感操作，只签署身份验证文字，不转账。</p><button type="button" className="rounded-lg border border-white/20 px-3 py-2" disabled={busy} onClick={()=>void sign()}>{busy?"等待钱包确认…":"钱包签名验证"}</button>{notice&&<p role="status" className="text-emerald-300">{notice}</p>}{error&&<p role="alert" className="text-red-300">{error}</p>}</section>{status.mode==="observe"&&legacy}</div>;
}
