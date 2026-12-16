import pack from "./copy-data.json"
export type Page=keyof typeof pack.pages
export const pages=Object.keys(pack.pages) as Page[]
type Key=keyof typeof pack.keys
export const dictionary=pack.dictionary
export type Locale=keyof typeof dictionary
export const isLocale=(x:unknown):x is Locale=>typeof x==="string"&&Object.hasOwn(dictionary,x)
export const isPage=(x:unknown):x is Page=>typeof x==="string"&&Object.hasOwn(pack.pages,x)
export function tr(locale:Locale,key:Key){return dictionary[locale][pack.keys[key]]}
export function label(locale:Locale,value:string|undefined){const normalized=value==="phone_number"?"number":value;return normalized&&Object.hasOwn(pack.keys,normalized)?tr(locale,normalized as Key):tr(locale,"unknown")}
export const hints:Record<Page,Key>={marketplace:"marketHint",assets:"assetsHint",orders:"ordersHint",auctions:"auctionsHint",store:"storeHint"}
export const errorKeys:Record<string,Key>={disabled:"disabled",identity:"identity",unavailable:"unavailable",rate:"rate",page_disabled:"page_disabled",openTelegram:"openTelegram"}
