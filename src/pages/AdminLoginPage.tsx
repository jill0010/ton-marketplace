import { useLayoutEffect,useRef,useState } from "react"
import { useNavigate } from "react-router-dom"
import { supabase,authenticateAdminEmail,ROOT_ADMIN_UID } from "../lib/supabase"
import {exclusiveAdminAuth,subscribeAdminInvalidation} from "../lib/admin-auth-coordination.mjs"
import {runAdminEmailLogin} from "../lib/admin-email-recovery"
import {withAdminReadDeadline} from "../lib/admin-session-recovery"
import { AdminWalletLogin } from "../components/AdminWalletLogin"

async function read(){const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session}

export function AdminLoginPage() {
  const navigate = useNavigate()

  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  const lifetime=useRef({active:false,epoch:0,busy:false,wallet:false})
  useLayoutEffect(()=>{
    const s=lifetime.current;s.active=true;++s.epoch;
    let off=()=>{},noticeTimer:number|undefined;
    try{off=subscribeAdminInvalidation(()=>{++s.epoch;setPassword("");setError("其他页面授权已变化，请重新登录。")})}
    catch{s.active=false;noticeTimer=window.setTimeout(()=>setError("安全会话协调不可用。"),0)}
    return()=>{s.active=false;++s.epoch;off();if(noticeTimer!==undefined)window.clearTimeout(noticeTimer)}
  },[])
  function begin(){
    const s=lifetime.current;if(!s.active||s.busy||s.wallet)return null;
    s.busy=true;const epoch=++s.epoch;
    return {live:()=>s.active&&epoch===s.epoch&&!s.wallet,finish:()=>{s.busy=false;return s.active}};
  }

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const op=begin();if(!op)return;
    const credentials={email:email.trim(),password};
    setError("");setNotice("");setLoading(true);setPassword("");
    try{
      await exclusiveAdminAuth(op.live,()=>runAdminEmailLogin({
       actor:ROOT_ADMIN_UID,read,live:op.live,now:Date.now,
       authenticate:()=>authenticateAdminEmail(credentials.email,credentials.password),
       establish:async tokens=>{const r=await supabase.auth.setSession(tokens);if(r.error)throw r.error;return r.data.session}
      }));
      if(op.live())navigate("/admin/tasks?recovery=1",{replace:true});
    }catch{if(op.live())setError("登录未确认。请核对管理员身份及当前会话后重新登录。")}
    finally{if(op.finish())setLoading(false)}
  }

  async function handlePasswordReset() {
    const address=email.trim();if(!address){setError("请先输入管理员邮箱。");return}
    const op=begin();if(!op)return;
    setError("");setNotice("");setResetLoading(true);
    try{
      await exclusiveAdminAuth(op.live,async()=>{
        if(!op.live())throw Error("Recovery request invalidated");
        const r=await supabase.auth.resetPasswordForEmail(address,{redirectTo:window.location.origin+"/admin/reset-password"});
        if(r.error)throw r.error;
      });
      if(op.live())setNotice("如邮箱符合恢复条件，请使用最新邮件中的链接。");
    }catch{if(op.live())setError("密码恢复请求未确认。")}
    finally{if(op.finish())setResetLoading(false)}
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-[#0b0d12] px-4 py-10 text-zinc-100">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
        <p className="text-xs uppercase tracking-widest text-zinc-500">
          FREEGMENT
        </p>

        <h1 className="mt-3 text-2xl font-semibold">
          管理员 / 员工登录
        </h1>

        <p className="mt-2 text-sm text-zinc-400">
          已激活账户直接连接钱包。新员工先填写根管理员提供的一次性邀请，再扫码签名。
        </p>

        <div className="mt-6">{!loading&&!resetLoading&&<AdminWalletLogin onBegin={()=>{lifetime.current.wallet=true;++lifetime.current.epoch}} onFinish={()=>{lifetime.current.wallet=false}} onSuccess={()=>{if(lifetime.current.active&&!lifetime.current.busy)navigate("/admin/tasks",{replace:true})}}/>}</div>
        <details className="mt-6 border-t border-white/10 pt-4"><summary className="cursor-pointer text-sm text-zinc-400">邮箱登录 / 紧急恢复</summary>
        <form onSubmit={handleLogin} className="mt-6 space-y-5">
          <div>
            <label htmlFor="admin-email" className="mb-2 block text-sm text-zinc-300">
              管理员邮箱
            </label>
            <input
              id="admin-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3 text-white outline-none focus:border-white/40"
              placeholder="输入管理员邮箱"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="mb-2 block text-sm text-zinc-300">
              密码
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3 text-white outline-none focus:border-white/40"
              placeholder="输入管理员密码"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-sm text-red-300">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-3 text-sm text-emerald-300">
              {notice}
            </p>
          )}

          <button
            type="submit"
            disabled={loading||resetLoading}
            className="w-full rounded-full bg-white px-5 py-3 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "正在登录…" : "登录管理后台"}
          </button>
        </form>
        <button type="button" className="mt-4 w-full rounded-lg border border-white/15 px-3 py-2 text-sm" onClick={()=>navigate("/admin/tasks")}>钱包管理员 / 员工登录</button>
        <button
          type="button"
          onClick={() => void handlePasswordReset()}
          disabled={loading||resetLoading}
          className="mt-4 w-full text-center text-sm text-zinc-400 underline decoration-zinc-600 underline-offset-4 hover:text-white disabled:opacity-50"
        >
          {resetLoading ? "正在发送…" : "忘记密码？发送重置邮件"}
        </button>
        </details>
      </section>
    </main>
  )
}
