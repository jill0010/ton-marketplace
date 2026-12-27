import { useEffect,useRef,useState } from "react"
import { useNavigate } from "react-router-dom"
import { supabase,adminRecoveryGrant,ROOT_ADMIN_UID } from "../lib/supabase"
import {adminNativeScope,type AdminNativeScope} from "../lib/admin-native-scope"
import {sameAdminAuthority} from "../lib/admin-operation-scope"
import {runAdminRecoveryWrite} from "../lib/admin-email-recovery"
import {exclusiveAdminAuth,subscribeAdminInvalidation} from "../lib/admin-auth-coordination.mjs"
import {withAdminReadDeadline} from "../lib/admin-session-recovery"

async function read(){const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session}

export function AdminResetPasswordPage() {
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)
  const [hasSession, setHasSession] = useState(false)
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const lifetime=useRef({active:false,epoch:0,busy:false,expected:null as AdminNativeScope|null});
  useEffect(()=>{
    const s=lifetime.current;s.active=true;++s.epoch;
    const invalidate=()=>{adminRecoveryGrant.invalidate();++s.epoch;s.expected=null;setHasSession(false);setChecking(false);setPassword("");setConfirmPassword("");setError("恢复授权已失效，请使用新的恢复链接。")};
    let closed=false;
    const sync=(session:unknown)=>{
      if(closed||!s.active)return;
      const grant=adminRecoveryGrant.current(),actual=adminNativeScope(session,Date.now());
      if(grant&&sameAdminAuthority(grant,actual)){
       if(!s.expected){s.expected=grant;setHasSession(true);setChecking(false)}
      }else if(s.expected)invalidate();
    };
    let off=()=>{};
    try{off=subscribeAdminInvalidation(()=>{adminRecoveryGrant.invalidate();invalidate()})}catch{adminRecoveryGrant.invalidate();invalidate()}
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>sync(session));
    const timer=window.setTimeout(()=>{if(!closed&&s.active&&!s.expected)invalidate()},15000);
    const leave=()=>{if(!closed&&s.active)invalidate()};
    window.addEventListener("pagehide",leave);
    const clock=window.setInterval(()=>{if(!closed&&s.active&&s.expected&&!adminRecoveryGrant.current())invalidate()},1000);
    void read().then(sync).catch(()=>{if(!closed&&s.active)invalidate()});
    return()=>{closed=true;adminRecoveryGrant.invalidate();s.active=false;++s.epoch;s.expected=null;off();window.clearTimeout(timer);window.clearInterval(clock);window.removeEventListener("pagehide",leave);subscription.unsubscribe()};
  },[])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const s=lifetime.current,expected=s.expected;
    if(!s.active||s.busy||!expected||adminRecoveryGrant.current()!==expected)return;
    setError("");
    if(password.length<8||password!==confirmPassword){setError("密码至少8个字符，且两次输入必须一致。");return}
    const value=password,epoch=++s.epoch;
    const live=()=>s.active&&epoch===s.epoch&&s.expected===expected&&adminRecoveryGrant.current()===expected;
    s.busy=true;setSaving(true);setPassword("");setConfirmPassword("");
    try{
      await exclusiveAdminAuth(live,()=>runAdminRecoveryWrite({
       actor:ROOT_ADMIN_UID,expected,read,live,now:Date.now,
       update:async token=>{
        // Exact authenticated Auth user endpoint, not SDK selection of a
        // later shared session. Server validates the bearer and password.
        const r=await fetch(import.meta.env.VITE_SUPABASE_URL+"/auth/v1/user",{method:"PUT",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({password:value}),signal:AbortSignal.timeout(10000)});
        const user=await r.json();
        if(!r.ok||user?.id!==ROOT_ADMIN_UID)throw Error("密码更新未确认。");
        return true;
       }
      }));
      if(live()){
       adminRecoveryGrant.invalidate();s.expected=null;setHasSession(false);
       navigate("/admin/login",{replace:true});
      }
    }catch{if(s.active){adminRecoveryGrant.invalidate();s.expected=null;setHasSession(false);setError("密码更新未确认。请勿重复提交，返回登录页核对或重新申请恢复。")}}
    finally{s.busy=false;if(s.active)setSaving(false)}
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-[#0b0d12] px-4 py-10 text-zinc-100">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
        <p className="text-xs uppercase tracking-widest text-zinc-500">TON MARKETPLACE</p>
        <h1 className="mt-3 text-2xl font-semibold">设置管理员新密码</h1>
        {checking ? (
          <p className="mt-4 text-sm text-zinc-400">正在验证重置链接…</p>
        ) : !hasSession ? (
          <div className="mt-5 space-y-4">
            <p role="alert" className="text-sm text-zinc-300">
              {error || "重置链接无效、已过期，或不是管理员账号的链接。请返回登录页重新发送密码重置邮件。"}
            </p>
            <button type="button" onClick={() => navigate("/admin/login")} className="w-full rounded-full bg-white px-5 py-3 text-sm font-semibold text-black">返回管理员登录</button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label htmlFor="new-admin-password" className="mb-2 block text-sm text-zinc-300">新密码（至少 8 个字符）</label>
              <input id="new-admin-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3 text-white outline-none focus:border-white/40" placeholder="输入新密码" />
            </div>
            <div>
              <label htmlFor="confirm-admin-password" className="mb-2 block text-sm text-zinc-300">确认新密码</label>
              <input id="confirm-admin-password" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3 text-white outline-none focus:border-white/40" placeholder="再次输入新密码" />
            </div>
            {error && <p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-sm text-red-300">{error}</p>}
            <button type="submit" disabled={saving} className="w-full rounded-full bg-white px-5 py-3 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50">{saving ? "正在保存…" : "保存新密码"}</button>
          </form>
        )}
      </section>
    </main>
  )
}
