
import { useEffect, useState } from "react"
import { Navigate, Outlet, useNavigate, useLocation } from "react-router-dom"
import { AdminShell, adminNavigation } from "./AdminShell"
import { supabase } from "../lib/supabase"

const ADMIN_UID = "0744f173-3f36-438f-b265-9cb3be95ad78"

export function AdminRoute() {
  const navigate = useNavigate()
  const location=useLocation()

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

  const groups=adminNavigation(true,[],true)
  const title=groups.flatMap(g=>g.items).find(i=>i.to===location.pathname+location.search)?.label??groups.flatMap(g=>g.items).find(i=>i.to===location.pathname)?.label??"业务管理"
  return <AdminShell groups={groups} title={title} status="现有业务后台 · 各业务保留原身份校验及敏感操作门禁" actions={<button type="button" onClick={()=>void handleLogout()} className="rounded-lg border border-[#29323D] px-3 py-2 text-sm">退出登录</button>}>{logoutError&&<p role="alert" className="p-4 text-sm text-red-300">{logoutError}</p>}<Outlet/></AdminShell>
}
