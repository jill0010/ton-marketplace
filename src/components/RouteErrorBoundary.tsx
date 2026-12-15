import { Component } from "react"
import type { ContextType, ErrorInfo, ReactNode } from "react"
import { LanguageContext } from "../lib/language-context"
import { isRouteChunkFailure } from "../lib/route-chunk-recovery"

type Props = { children: ReactNode; admin?: boolean }
type State = { error: Error | null }

export class RouteErrorBoundary extends Component<Props, State> {
  static contextType=LanguageContext
  declare context: ContextType<typeof LanguageContext>
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Route rendering failed:", error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      const chunkFailure=isRouteChunkFailure(this.state.error)
      const t=this.props.admin?((_en:string,zh:string)=>zh):(this.context?.t??((en:string)=>en))
      return (
        <section className="mx-auto max-w-2xl rounded-2xl border border-red-400/20 bg-[#151923] p-6 text-zinc-100">
          <h1 className="text-xl font-semibold">{this.props.admin?"当前管理板块暂时无法加载":t("This page is temporarily unavailable","当前页面暂时无法加载")}</h1>
          <p className="mt-3 text-sm leading-6 text-zinc-300">
            {chunkFailure?t("Page resources may have changed or the network may be unavailable. Reload this page. Saved listings will not be deleted.","页面资源更新或网络暂时异常，请重新加载当前页面。已保存的上架记录不会被删除。"):t("The page could not initialize. Reload and contact support if the problem persists.","页面初始化异常，请刷新重试；如果问题持续，请联系管理员。")}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-full bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-400"
          >
            {t("Reload","刷新页面")}
          </button>
        </section>
      )
    }

    return this.props.children
  }
}
