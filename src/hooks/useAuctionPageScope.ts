import {useLayoutEffect,useState} from "react";
import {anonymousSupabase} from "../lib/supabase";
import {nativeSessionScope} from "../lib/admin-native-scope";
import {createAuctionPageScope,auctionPageMatches,type AuctionPageScope} from "../lib/auction-page-scope";
// A new wallet/resource or an explicitly reopened page must establish a new
// observation. Auth replacement never refreshes the old page's authority.
export function useAuctionPageScope(wallet:string|null,target:string|null){
 const [scope,setScope]=useState<AuctionPageScope|null>(null);
 useLayoutEffect(()=>{
  setScope(null);
  if(!wallet||!target)return;
  let mounted=true,sealed=false,observed:AuctionPageScope|null=null,timer:number|undefined;
  const seal=()=>{sealed=true;observed?.seal();if(timer!==undefined)window.clearTimeout(timer);if(mounted)setScope(null)};
  const arm=(expiry:number)=>{if(timer!==undefined)window.clearTimeout(timer);timer=window.setTimeout(seal,Math.max(0,Math.min(2147483647,expiry-Date.now())))};
  const verify=(session:unknown)=>{
   if(!observed)return;
   const current=nativeSessionScope(session,Date.now(),true);
   if(!current||!auctionPageMatches(observed,session,Date.now()))seal();else arm(current.expiresAt);
  };
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange((event,session)=>{
   if(!mounted||sealed)return;
   if(event==="SIGNED_OUT"){seal();return}
   if(observed)verify(session);else if(event!=="INITIAL_SESSION")seal();
  });
  const focus=()=>{if(!mounted||sealed||!observed)return;void anonymousSupabase.auth.getSession().then(r=>{if(!mounted||sealed)return;if(r.error)seal();else verify(r.data.session)}).catch(()=>{if(mounted)seal()})};
  window.addEventListener("focus",focus);
  void anonymousSupabase.auth.getSession().then(r=>{
   if(!mounted||sealed)return;
   if(r.error){seal();return}
   observed=createAuctionPageScope(wallet,target,r.data.session,Date.now());
   if(!observed){seal();return}
   arm(observed.authority.expiresAt);setScope(observed);
  }).catch(()=>{if(mounted)seal()});
  return()=>{mounted=false;seal();subscription.unsubscribe();window.removeEventListener("focus",focus)};
 },[wallet,target]);
 return scope?.wallet===wallet&&scope.target===target&&scope.live()?scope:null;
}
