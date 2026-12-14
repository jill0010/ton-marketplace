import {useState} from "react";
import {Link} from "react-router-dom";
import {tonConnect,connectedWallet} from "./FragmentConnectStyle";
function TonIcon(){return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0 fill-none stroke-current" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 5.2h17L12 20.3 3.5 5.2Z"/><path d="M12 5.2v15.1"/></svg>}
export function AdminWalletToolbar({address,onConnect,onDisconnect,disabled=false}:{address?:string;onConnect?:()=>void;onDisconnect?:()=>void;disabled?:boolean}){
 const [open,setOpen]=useState(false);
 if(address&&onDisconnect)return <div className="relative"><button type="button" className={connectedWallet} aria-expanded={open} aria-label="已核验管理钱包" title={address} disabled={disabled} onClick={()=>setOpen(x=>!x)}><TonIcon/><span>{address.slice(0,6)}…{address.slice(-5)}</span><span aria-hidden="true">⌄</span></button>{open&&<div className="absolute right-0 z-50 mt-2 w-52 rounded-lg border border-[#29323D] bg-[#2d3948] p-2 shadow-xl"><p className="px-2 py-1 text-xs text-zinc-300">已核验的管理钱包</p><button className="w-full rounded p-2 text-left text-sm hover:bg-white/10" disabled={disabled} onClick={()=>{setOpen(false);onDisconnect()}}>退出管理会话</button></div>}</div>;
 if(onConnect)return <button type="button" className={tonConnect} disabled={disabled} onClick={onConnect}><TonIcon/><span translate="no">Connect TON</span></button>;
 return <Link to="/admin/tasks#admin-wallet-login" className={tonConnect} title="进入管理员钱包登录"><TonIcon/><span translate="no">Connect TON</span></Link>;
}
