import {useEffect,useState} from "react";
import {useTonConnectUI} from "@tonconnect/ui-react";
import {supabase} from "../lib/supabase";
type Status={mode:"disabled"|"observe"|"wallet";verified:boolean;expires_at?:string|null};
export function AdminWalletStep({onVerified,legacy}:{onVerified:()=>Promise<void>;legacy:React.ReactNode}){
 const [ton]=useTonConnectUI(),[status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 async function refresh(){const r=await supabase.rpc("v4_ops_wallet_step_status");if(r.error||!["disabled","observe","wallet"].includes(r.data?.mode))return null;const s=r.data as Status;setStatus(s);return s}
 useEffect(()=>{void refresh().catch(()=>{});},[]);
 async function sign(){
  if(busy)return;setBusy(true);setError("");setNotice("");
  try{
   const account=ton.wallet?.account;if(!account||account.chain!=="-239"||!account.walletStateInit)throw Error("请连接原已授权管理钱包。");
   const c=await supabase.rpc("v4_ops_wallet_step_challenge");if(c.error||typeof c.data?.nonce!=="string"||typeof c.data?.text!=="string"||c.data.wallet!==account.address)throw Error("无法取得当前管理钱包的签名挑战。");
   const result=await ton.signData({type:"text",text:c.data.text,network:"-239",from:account.address});
   if(ton.wallet?.account.address!==account.address||ton.wallet?.account.chain!=="-239")throw Error("钱包已切换，请重新登录。");
   const r=await supabase.functions.invoke("v4-ops-wallet-step",{body:{nonce:c.data.nonce,result,state_init:account.walletStateInit}});
   if(r.error||r.data?.success!==true)throw Error("服务器未接受本次签名。");
   const checked=await refresh();if(!checked?.verified)throw Error("签名回执未确认。");
   setNotice(checked.mode==="observe"?"签名核验成功（观察模式，不改变现有权限）。":"钱包复核成功，五分钟内可按原权限提交敏感操作。");await onVerified();
  }catch(e){setError(e instanceof Error?e.message:"钱包签名未完成。")}finally{setBusy(false)}
 }
 if(!status||status.mode==="disabled")return <>{legacy}</>;
 return <div className="space-y-3"><section className="rounded-lg border border-white/10 p-3 space-y-2"><p>通过当前管理钱包确认敏感操作，只签署身份验证文字，不转账。</p><button type="button" className="rounded-lg border border-white/20 px-3 py-2" disabled={busy} onClick={()=>void sign()}>{busy?"等待钱包确认…":"钱包签名验证"}</button>{notice&&<p role="status" className="text-emerald-300">{notice}</p>}{error&&<p role="alert" className="text-red-300">{error}</p>}</section>{status.mode==="observe"&&legacy}</div>;
}
