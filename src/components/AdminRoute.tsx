import { Outlet, useLocation, Link } from "react-router-dom"
import { AdminShell, adminNavigation, navActive } from "./AdminShell"
import {useAdminSession} from "./AdminSessionProvider"
import {legacyAdminAllowed} from "../lib/admin-session-view"
import {RouteErrorBoundary} from "./RouteErrorBoundary"

export function AdminRoute() {
 const location=useLocation(),session=useAdminSession()
 const status=session.view.formal
 if(status==="denied"||status==="allowed"&&session.view.phase==="ready"&&!legacyAdminAllowed(session.view))return <AdminShell groups={[]} title="管理员授权"><div className="grid place-items-center p-6"><section className="max-w-md rounded-xl border border-[#29323D] bg-[#141A23] p-6 space-y-3"><h1 className="text-xl font-semibold">此业务需要管理员授权</h1><p className="text-sm text-[#929EAD]">当前账户不能进入旧业务后台。不会因此注销其他已登录账户。</p><Link className="block text-sky-300" to="/admin/tasks">返回运营中心</Link><Link className="block text-sky-300" to="/admin/login">重新验证管理员身份</Link></section></div></AdminShell>
 const groups=adminNavigation(true,[],true)
 const title=groups.flatMap(g=>g.items).find(i=>navActive(i.to,location.pathname,location.search))?.label??"业务管理"
 if(status!=="allowed"||session.view.phase!=="ready")return <div className="rounded-lg border border-[#29323D] bg-[#141A23] p-5 space-y-3"><p>{session.view.phase==="checking"?"正在连接管理工作区…":"暂时无法读取授权会话，未主动退出登录。"}</p>{session.view.phase==="retry"&&<button className="rounded border border-[#29323D] px-4 py-2" onClick={()=>void session.restore()}>重试读取</button>}<Link className="block text-sky-300" to="/admin/tasks">返回运营中心</Link></div>
 // Legacy pages use the formal root Auth client and their own server gates.
 // Never mount the public customer proof listener here: it can disconnect the
 // shared TON Connect wallet when the unrelated anonymous proof is absent.
 return <AdminShell groups={groups} title={title} status="现有业务后台 · 各业务保留原身份校验及敏感操作门禁"><RouteErrorBoundary key={location.pathname} admin><Outlet/></RouteErrorBoundary></AdminShell>
}
