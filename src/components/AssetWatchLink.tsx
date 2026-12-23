import {useLanguage} from "../lib/useLanguage"

import {usernameCopy} from "../lib/username-copy"

export function AssetWatchLink({id,source}:{id:string;source:"product"|"auction"}) {
  const {language}=useLanguage()
  if(import.meta.env.VITE_V4_CUSTOMER_WATCH_ALERTS_ENABLED!=="true"||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))return null
  const label=usernameCopy(language)("watch")
  const href="https://t.me/FgmtBot?start="+(source==="auction"?"auction_watch_":"watch_")+id
  return <a href={href} target="_blank" rel="noopener noreferrer"
    className="ud-link inline-flex items-center py-1">{label}</a>
}
