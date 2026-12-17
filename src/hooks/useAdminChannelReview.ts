import {useCallback,useLayoutEffect,useRef} from "react";
import {useAdminWalletConfirmation,type AdminReviewContext} from "../components/useAdminWalletConfirmation";
// The snapshot lease is retained from the exact authorized read, never rebuilt
// from whatever native session happens to be current at decision time.
export function useAdminChannelReview(orderId:string){
 const auth=useAdminWalletConfirmation(),{captureReview}=auth,lifetime=useRef(0),active=useRef(false),locked=useRef(false),snapshot=useRef<AdminReviewContext|null>(null);
 useLayoutEffect(()=>{
  const reset=()=>{++lifetime.current;active.current=false;snapshot.current=null;locked.current=false};
  reset();active.current=true;return reset;
 },[orderId]);
 const capture=useCallback(async()=>{
  const id=lifetime.current,base=await captureReview();
  const live=()=>active.current&&id===lifetime.current&&base.live();
  if(!live())throw Error("审核对象已变化。");
  return {...base,live};
 },[captureReview]);
 const current=()=>{
  const c=snapshot.current;if(!c||!c.live())throw Error("审核快照已失效，请刷新。");return c;
 };
 const begin=()=>{
  if(!active.current||locked.current)return null;
  const id=lifetime.current;locked.current=true;
  const live=()=>active.current&&id===lifetime.current;
  return {live,finish(){if(live())locked.current=false}};
 };
 return {...auth,capture,current,begin,snapshot};
}
