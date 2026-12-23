import {useSyncExternalStore} from "react"

function mediaStore(query:string){
  function subscribe(update:()=>void){
    const media=window.matchMedia(query)
    media.addEventListener("change",update)
    return ()=>media.removeEventListener("change",update)
  }
  return function useMedia(){
    return useSyncExternalStore(subscribe,()=>window.matchMedia(query).matches,()=>false)
  }
}

// Header space and the one-column content breakpoint are independent.
export const useMarketPhone=mediaStore("(max-width: 767px)")
export const useCompactHeader=mediaStore("(width < 1240px)")
