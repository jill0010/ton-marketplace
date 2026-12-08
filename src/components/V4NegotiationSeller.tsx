import {useState} from "react";
import {anonymousSupabase,ensureAnonymousSession} from "../lib/supabase";
export function V4NegotiationSeller({productId,t}:{productId:string;t:(en:string,zh:string)=>string}){
 const [enabled,setEnabled]=useState(false),[contact,setContact]=useState(""),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function run(save:boolean){
  if(busy)return;setBusy(true);setMessage("");
  try{
   await ensureAnonymousSession();
   const {data,error}=await anonymousSupabase.functions.invoke("v4-negotiation",{body:save?{action:"seller-set",product_id:productId,enabled,contact:enabled?contact:null}:{action:"seller-status",product_id:productId}});
   if(error||data?.success!==true)throw Error(t("Unable to save or read contact settings. Verify your wallet and retry.","无法保存或读取联系方式，请验证钱包后重试。"));
   setEnabled(data.enabled===true);setContact(data.contact?"@"+data.contact:"");setLoaded(true);
   if(save)setMessage(t("Contact preference saved. Paid unlock is not yet released.","联系方式设置已保存，付费解锁尚未开放。"));
  }catch(e){setMessage(e instanceof Error?e.message:"Unavailable");}finally{setBusy(false);}
 }
 return <section className="space-y-3 rounded-xl border border-white/10 p-4">
 <h3 className="font-semibold">{t("Negotiate price","商议价格")}</h3>
 {!loaded?<button className="rounded border px-3 py-2 text-sm" disabled={busy} onClick={()=>void run(false)}>{t("Manage private contact","管理私有联系方式")}</button>:<>
 <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>{t("Allow price negotiation","允许买家商议价格")}</label>
 {enabled&&<input className="w-full rounded bg-zinc-900 p-3 text-sm" placeholder="@username" value={contact} maxLength={33} onChange={e=>setContact(e.target.value)}/>}
 <p className="text-xs text-zinc-400">{t("Contact stays private. Future 1 TON unlock fee belongs to the platform. No guarantee of a reply or sale.","联系方式私有保存。未来解锁费用 1 TON 归平台所有，不保证回复或成交。")}</p>
 <button className="rounded border px-3 py-2 text-sm disabled:opacity-40" disabled={busy||(enabled&&!/^@?[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$/.test(contact.trim()))} onClick={()=>void run(true)}>{t("Save","保存")}</button></>}
 {message&&<p role="status" className="text-sm text-zinc-300">{message}</p>}
 </section>
}
