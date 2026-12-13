
import { useEffect, useState } from "react"
import { Link, NavLink, Navigate, Outlet, useNavigate } from "react-router-dom"
import { supabase } from "../lib/supabase"

const ADMIN_UID = "0744f173-3f36-438f-b265-9cb3be95ad78"

export function AdminRoute() {
  const navigate = useNavigate()

  const [status, setStatus] = useState<
    "loading" | "allowed" | "denied"
  >("loading")
  const [logoutError, setLogoutError] = useState("")

  useEffect(() => {
    let active = true

    async function checkSession() {
      const { data, error } = await supabase.auth.getUser()

      if (!active) return

      if (error || data.user?.id !== ADMIN_UID) {
        if (data.user && data.user.id !== ADMIN_UID) {
          await supabase.auth.signOut()
        }

        if (active) setStatus("denied")
        return
      }

      setStatus("allowed")
    }

    void checkSession()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return

      setStatus(
        session?.user.id === ADMIN_UID ? "allowed" : "denied",
      )
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  async function handleLogout() {
    setLogoutError("")

    const { error } = await supabase.auth.signOut()

    if (error) {
      setLogoutError("退出失败，请重试：" + error.message)
      return
    }

    navigate("/admin/login", { replace: true })
  }

  if (status === "loading") {
    return (
      <main className="flex min-h-svh items-center justify-center bg-[#0b0d12] text-zinc-300">
        正在验证管理员身份…
      </main>
    )
  }

  if (status === "denied") {
    return <Navigate to="/admin/login" replace />
  }

  const sections=[
    {title:"工作中心",links:[["/admin/tasks","总待办中心"],["/admin/dashboard","运营总览"]]},
    {title:"商品中心",links:[["/admin/products","快速上传"],["/admin/manage-products","商品管理"]]},
    {title:"交易中心",links:[["/admin/product-orders","人工交付"],["/admin/marketplace-orders","链上托管"],["/admin/auctions","NFT 拍卖"]]},
    {title:"未上链频道",links:[["/admin/channels","频道与异常订单"]]},
    {title:"Premium",links:[["/admin/premium-orders","订阅订单"],["/admin/premium-pricing","订阅定价"]]},
    {title:"资金与系统",links:[["/admin/wallet-settings","钱包与资金"],["/admin/marketplace-v3-testnet","测试网诊断"]]},
  ]
  return (
    <div className="min-h-svh bg-[#0b0d12] text-zinc-100 lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="border-b border-white/10 bg-[#11151e] p-4 lg:sticky lg:top-0 lg:h-svh lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <Link to="/admin/dashboard" className="block px-2 py-3"><span className="text-lg font-bold tracking-wide">FREEGMENT</span><span className="mt-1 block text-xs text-zinc-400">超级管理员控制中心</span></Link>
        <nav aria-label="管理员导航" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          {sections.map(s=><div key={s.title}><p className="px-2 text-xs font-medium text-zinc-500">{s.title}</p><div className="mt-1 grid gap-1">{s.links.map(([url,label])=><NavLink key={url} to={url} end className={({isActive})=>"rounded-lg px-3 py-2 text-sm "+(isActive?"bg-sky-500/15 text-sky-200":"text-zinc-300 hover:bg-white/5")}>{label}</NavLink>)}</div></div>)}
        </nav>
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4"><span className="text-sm font-medium text-zinc-300">管理后台</span><div className="flex items-center gap-3"><Link to="/" className="text-sm text-zinc-400 hover:text-white">返回商城</Link><button type="button" onClick={()=>void handleLogout()} className="rounded-lg border border-white/15 px-3 py-2 text-sm">退出登录</button></div></header>
        {logoutError&&<p role="alert" className="p-4 text-sm text-red-300">{logoutError}</p>}
        <main className="mx-auto w-full p-4 sm:p-6 lg:p-8"><Outlet/></main>
      </div>
    </div>
  )
}
