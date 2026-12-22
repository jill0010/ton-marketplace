import type {ReactNode} from "react"
import {useLanguage} from "../lib/useLanguage"

type IntroProps={connected:boolean;connect:()=>void;busy?:boolean;children?:ReactNode}
export function AssetsIntro({connected,connect,busy=false,children}:IntroProps){
  const {t}=useLanguage()
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-zinc-500">{t("Wallet portfolio", "钱包资产")}</p>
          <h1 className="mt-1 text-3xl font-semibold text-white">{t("My Assets", "我的资产")}</h1>
          <p className="mt-2 text-sm text-zinc-400">{t("Official Telegram collectibles held by your connected TON wallet.", "自动读取当前连接 TON 钱包持有的 Telegram 官方收藏品。")}</p>
        </div>
        {children}
      </div>

      {!connected && (
        <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-lg font-medium text-white">{t("Connect your TON wallet", "连接 TON 钱包")}</h2>
          <p className="mt-2 text-sm text-zinc-400">{t("Connect your TON wallet to automatically load its public NFT assets.", "连接 TON 钱包后，系统将自动读取该地址的公开 NFT 资产。")}</p>
          <button type="button" onClick={connect} disabled={busy} className="mt-5 rounded-full bg-sky-500 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
            {t("Connect wallet", "连接钱包")}
          </button>
        </section>
      )}
    </>
  )
}
