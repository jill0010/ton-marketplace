import {useLayoutEffect,useMemo} from "react";
import {createTelegramChildFence} from "../lib/anonymous-operation-scope";
export type TelegramChildScope={scopeKey:string;isScopeCurrent:(key:string)=>boolean};
// Parent supplies a stable predicate backed by its synchronous snapshot fence.
export function useTelegramChildFence(scopeKey:string,isScopeCurrent:(key:string)=>boolean){
 const fence=useMemo(()=>createTelegramChildFence(scopeKey,isScopeCurrent),[scopeKey,isScopeCurrent]);
 useLayoutEffect(()=>{fence.mount();return()=>fence.unmount()},[fence]);
 return fence;
}
