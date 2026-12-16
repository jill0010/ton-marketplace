import {useLanguage} from "../lib/useLanguage"

const labels = {
  en:"Subscribe to alerts", zh:"订阅提醒", "zh-TW":"訂閱提醒", ru:"Подписаться на уведомления",
  es:"Recibir avisos", ja:"通知を登録", fr:"S’abonner aux alertes", ar:"الاشتراك في التنبيهات"
} as const

export function AssetWatchLink({id,source}:{id:string;source:"product"|"auction"}) {
  const {language}=useLanguage()
  if(import.meta.env.VITE_V4_CUSTOMER_WATCH_ALERTS_ENABLED!=="true"||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))return null
  const label=labels[language]??labels.en
  const href="https://t.me/FgmtBot?start="+(source==="auction"?"auction_watch_":"watch_")+id
  return <a href={href} target="_blank" rel="noopener noreferrer"
    className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-zinc-400 hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
    {label}
  </a>
}
