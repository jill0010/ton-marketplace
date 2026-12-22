import {useSyncExternalStore} from "react"

const phoneQuery="(max-width: 767px)"
function watchPhone(update:()=>void){
  const media=window.matchMedia(phoneQuery)
  media.addEventListener("change",update)
  return ()=>media.removeEventListener("change",update)
}
function onPhone(){return window.matchMedia(phoneQuery).matches}

export function useMarketPhone(){return useSyncExternalStore(watchPhone,onPhone,()=>false)}
