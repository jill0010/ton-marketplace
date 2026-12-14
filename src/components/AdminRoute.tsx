import { useEffect, useState } from "react"
import {VerifiedTonWalletProvider} from "../hooks/useVerifiedTonWallet"
import { Outlet, useNavigate, useLocation, Link } from "react-router-dom"
import { AdminShell, adminNavigation, navActive } from "./AdminShell"
import {AdminWalletToolbar} from "./AdminWalletToolbar"
import { supabase } from "../lib/supabase"
import {adminSessionRejected,retryAdminRead} from "../lib/admin-session-recovery"
const ADMIN_UID = "0744f173-3f36-438f-b265-9cb3be95ad78"

export function AdminRoute() {
 const navigate=useNavigate(),location=useLocation()
 const [status,setStatus]=useState<"loading"|"allowed"|"denied"|"unavailable">("loading")
 const [attempt,setAttempt]=useState(0),[logoutError,setLogoutError]=useState("")
 useEffect(()=>{
  let active=true,revision=0
  async function checkSession(){
   const request=++revision
   try{
    const {data,error}=await retryAdminRead(()=>supabase.auth.getUser())
    if(!active||request!==revision)return
    if(error){setStatus(adminSessionRejected(error)?"denied":"unavailable");return}
    if(data.user?.id!==ADMIN_UID||data.user.is_anonymous){setStatus("denied");return}
    setStatus("allowed")
   }catch(e){if(active&&request===revision)setStatus(adminSessionRejected(e)?"denied":"unavailable")}
  }
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
   if(!active)return
   if(event==="SIGNED_OUT"||(session&&session.user.id!==ADMIN_UID)){revision++;setStatus("denied")}
   // Admission still requires a successful getUser; never grant from local cache
   // and never sign out another account merely for visiting a restricted page.
  })
  void checkSession()
  const timeout=window.setTimeout(()=>{if(active)setStatus(s=>{if(s!=="loading")return s;return "unavailable"})},12000)
  return()=>{active=false;revision++;window.clearTimeout(timeout);subscription.unsubscribe()}
 },[attempt])
 async function handleLogout(){
  setLogoutError("")
  const {error}=await supabase.auth.signOut({scope:"local"})
  if(error){setLogoutError("退出失败，请重试："+error.message);return}
  navigate("/admin/login",{replace:true})
 }
 if(status==="denied")return <AdminShell groups={[]} title="管理员授权"><div className="grid place-items-center p-6"><section className="max-w-md rounded-xl border border-[#29323D] bg-[#141A23] p-6 space-y-3"><h1 className="text-xl font-semibold">此业务需要管理员授权</h1><p className="text-sm text-[#929EAD]">当前账户不能进入旧业务后台。不会因此注销其他已登录账户。</p><Link className="block text-sky-300" to="/admin/tasks">返回运营中心</Link><Link className="block text-sky-300" to="/admin/login">重新验证管理员身份</Link></section></div></AdminShell>
 const groups=adminNavigation(true,[],true)
 const title=groups.flatMap(g=>g.items).find(i=>navActive(i.to,location.pathname,location.search))?.label??"业务管理"
 if(status!=="allowed")return <div className="grid place-items-center p-6"><section className="max-w-md rounded-lg border border-[#29323D] p-6 space-y-3"><p>{status==="loading"?"正在验证管理员会话…":"暂时无法核验会话，未主动退出登录。"}</p>{status==="unavailable"&&<button className="rounded border border-[#29323D] px-4 py-2" onClick={()=>{setStatus("loading");setAttempt(v=>v+1)}}>重试验证</button>}<Link className="block text-sky-300" to="/admin/tasks">返回运营中心</Link></section></div>
 return <AdminShell groups={groups} title={title} status="现有业务后台 · 各业务保留原身份校验及敏感操作门禁" actions={<><AdminWalletToolbar/><button type="button" onClick={()=>void handleLogout()} className="rounded-lg border border-[#29323D] px-3 py-2 text-sm">退出登录</button></>}>{logoutError&&<p role="alert" className="p-4 text-sm text-red-300">{logoutError}</p>}<VerifiedTonWalletProvider legacy><Outlet/></VerifiedTonWalletProvider></AdminShell>
}
