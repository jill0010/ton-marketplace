import {useLanguage} from "../lib/useLanguage"
import type {KeyboardEvent} from "react"
import "./account-menu.css"

const extraIcons={
  store:<path d="M4 10v11h16V10M2 9l2-6h16l2 6a3.34 3.34 0 0 1-6.67 0 3.33 3.33 0 0 1-6.66 0A3.34 3.34 0 0 1 2 9ZM9 21v-6h6v6"/>,
  offers:<path d="M2 7l4-3 5 2 5-2 6 3-2 9-3 1M2 7l2 9 3 1m3-10-3 4c-1 2 1 3 3 2l3-3 6 6c1 1-1 3-2 2l-3-3m3 3c0 2-2 3-3 2l-3-3m3 3c-1 2-3 1-5-1l-3-3"/>,
  invite:<><circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 6 0 0 1 14 0v2M19 7v6m-3-3h6"/></>,
  usernames:<><circle cx="12" cy="12" r="4"/><path d="M16 8v6c0 4 6 2 6-2a10 10 0 1 0-4 8"/></>,
  subscriptions:<path d="M5 10a7 7 0 0 1 14 0c0 4 1 5 2 7H3c1-2 2-3 2-7ZM10 20a2.3 2.3 0 0 0 4 0"/>,
  mini:<><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
  support:<path d="M3 15v-4a9 9 0 0 1 18 0v5a5 5 0 0 1-5 5h-4M3 11h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a1 1 0 0 1-1-1Zm18 0h-2a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1"/>
}

export type MenuItem = {
  label:string
  path?:string
  action?:"logout"
  icon:"profile"|"assets"|"orders"|"bids"|"sessions"|"logout"|keyof typeof extraIcons
}

// Keep planned entries visible without inventing destinations or implying permission.
const MENU_ITEMS: MenuItem[] = [
  { label: "My Profile", path: "/profile", icon: "profile" },
  { label: "My Assets", path: "/assets", icon: "assets" },
  { label: "My Store", icon: "store" },
  { label: "My Orders", path: "/channels/orders", icon: "orders" },
  { label: "My Bids", path: "/my-bids", icon: "bids" },
  { label: "My Offers", icon: "offers" },
  { label: "Account invitation rewards", path: "/invite", icon: "invite" },
  { label: "Active Sessions", path: "/active-sessions", icon: "sessions" },
  { label: "Disconnect TON", action: "logout", icon: "logout" },
]
const TELEGRAM_ITEMS: MenuItem[] = [
  { label:"My Usernames",path:"/offchain",icon:"usernames" },
  { label:"Open Mini App",icon:"mini" },
  { label:"My Subscriptions",icon:"subscriptions" },
  { label:"Account support",path:"/support",icon:"support" },
  { label:"Log Out",action:"logout",icon:"logout" },
]

function MenuIcon({ name }: { name: MenuItem["icon"] }) {
  const common = { className: "h-6 w-6 shrink-0 fill-none stroke-current", strokeWidth: 1.55, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const }
  if(Object.hasOwn(extraIcons,name))return <svg viewBox="0 0 24 24" {...common}>{extraIcons[name as keyof typeof extraIcons]}</svg>
  switch (name) {
    case "profile":
      return <svg viewBox="0 0 24 24" {...common}><circle cx="12" cy="12" r="9.5" /><circle cx="12" cy="9" r="3" /><path d="M6.8 18.2a5.7 5.7 0 0 1 10.4 0" /></svg>
    case "assets":
      return <svg viewBox="0 0 24 24" {...common}><rect x="2.8" y="3.7" width="18.4" height="16.6" rx="1.4" /><path d="M9.2 3.7v4.6h5.6V3.7" /><path d="M9.2 8.3h5.6" /><path d="M11.1 12.1h1.8" /></svg>
    case "orders":
      return <svg viewBox="0 0 24 24" {...common}><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8m-8 4h8m-8 4h5"/></svg>
    case "bids":
      return <svg viewBox="0 0 24 24" {...common}><circle cx="12" cy="12" r="9.5" /><path d="M7.3 6.6h9.4L12 17.4 7.3 6.6Z" /><path d="M12 6.6v10.8" /></svg>
    case "sessions":
      return <svg viewBox="0 0 24 24" {...common}><rect x="4.1" y="2.8" width="15.1" height="14.2" rx="1.3" /><path d="M1.8 20.1h14.4" /><rect x="17.2" y="8.3" width="5" height="11.2" rx="1" /></svg>
    case "logout":
      return <svg viewBox="0 0 24 24" {...common}><path d="M13.2 3.1H5.1a2 2 0 0 0-2 2v13.8a2 2 0 0 0 2 2h8.1" /><path d="M13.1 8.1 17 12l-3.9 3.9" /><path d="M8.2 12H17" /></svg>
  }
}


// Both dropdowns use the existing trigger as the Escape focus target.
export function accountKeys(event:KeyboardEvent<HTMLDivElement>,setOpen:(v:boolean)=>void){
  const key=event.key, root=event.currentTarget
  if(key==="Escape"){
    setOpen(false)
    root.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus()
    return
  }
  if(!["ArrowDown","ArrowUp","Home","End"].includes(key))return
  event.preventDefault()
  setOpen(true)
  requestAnimationFrame(()=>{
    const rows=Array.from(root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled'))
    if(!rows.length)return
    const current=rows.indexOf(document.activeElement as HTMLButtonElement)
    const next=key==="Home"?0:key==="End"?rows.length-1:current<0?(key==="ArrowUp"?rows.length-1:0):
      (current+(key==="ArrowUp"?-1:1)+rows.length)%rows.length
    rows[next].focus()
  })
}

export function WalletNavigation({inline=false,loggingOut=false,onChoose,telegram=false,guest=false,counts}:{
  inline?:boolean; loggingOut?:boolean; onChoose:(item:MenuItem)=>void
  telegram?:boolean;guest?:boolean;counts?:Partial<Record<"assets"|"orders"|"bids"|"offers",number>>
}){
  const {t,language}=useLanguage()
  const rows=telegram?TELEGRAM_ITEMS.filter(item=>guest?item.icon==="support":!inline||!item.action):MENU_ITEMS
  return <div role={inline?"group":"menu"} dir={language==="ar"?"rtl":"ltr"}
    id={telegram?"telegram-account-menu":"wallet-account-menu"}
    aria-label={telegram?"Telegram":t("Wallet navigation","钱包导航")}
    className={inline?"account-links":"account-links account-dropdown"}>
    {rows.map(item=>{
      const pending=!item.path&&!item.action
      const key=item.icon
      const count=(key==="assets"||key==="orders"||key==="bids"||key==="offers")?counts?.[key]:undefined
      return <button key={key} type="button" role={inline?undefined:"menuitem"} data-entry={key}
        disabled={loggingOut||pending} title={pending?t("Unavailable","暂不可用"):undefined}
        onClick={event=>{event.stopPropagation();onChoose(item)}}>
        <MenuIcon name={key}/><span>{t(item.label,item.label)}</span>
        {count!==undefined&&Number.isSafeInteger(count)&&count>0&&<bdi className="account-count">{count}</bdi>}
        {item.action==="logout"&&loggingOut&&<span className="account-count">…</span>}
      </button>
    })}
  </div>
}
