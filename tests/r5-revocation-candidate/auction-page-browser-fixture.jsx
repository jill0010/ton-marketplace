// Mount the real production pages and real scope/client modules in Chrome.
// Only external ports are replaced at bundle resolution. No real wallet SDK
// or real backend operations; no actual notification, signing or transaction.
import "../../src/polyfills/buffer";
import {createRoot} from "react-dom/client";
import {MemoryRouter,Routes,Route} from "react-router-dom";
import {AuctionPage,AuctionDraftDialog} from "../../src/pages/AuctionPage.tsx";
import {MyBidsPage} from "../../src/pages/MyBidsPage.tsx";
import {asset,auctionId,sid,other,wallet,secondWallet,session,authEvent,walletEvent,calls,errors,delayNext,resetState} from "./auction-page-fixture-ports.mjs";
const results=[],check=(v,m)=>{if(!v)throw Error(m)};
let root=null;
function mount(kind){
 root?.unmount();const node=document.createElement("div");document.body.replaceChildren(node);root=createRoot(node);
 root.render(<MemoryRouter initialEntries={["/auction/"+auctionId]}>{kind==="draft"?<AuctionDraftDialog asset={asset} onClose={()=>root.unmount()}/>:kind==="history"?<MyBidsPage/>:<Routes><Route path="/auction/:id" element={<AuctionPage/>}/></Routes>}</MemoryRouter>);
}
const tick=()=>new Promise(r=>setTimeout(r,30));
async function until(fn,message){const end=performance.now()+5000;while(!fn()){if(performance.now()>end)throw Error(message);await tick()}}
const btn=label=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim().startsWith(label));
const ready=label=>until(()=>btn(label)&&!btn(label).disabled,"button not ready: "+label);
async function click(label){await ready(label);btn(label).click()}
const count=a=>calls.filter(c=>c.action===a).length;
async function settled(){for(let n=0;n<4;n++)await tick()}
const report=async value=>{check(typeof globalThis.reportAuctionFixture==="function","Missing fail-closed fixture bootstrap");await globalThis.reportAuctionFixture(value)};
try{
 authEvent("SIGNED_IN",session());mount("draft");
 await until(()=>count("my-listing-requests")===1&&document.querySelector("input"),"draft snapshot missing");
 const input=document.querySelector("input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"1");input.dispatchEvent(new Event("input",{bubbles:true}));
 await click("Save auction draft");await until(()=>document.body.textContent.includes("Draft saved after checking"),"draft success missing");
 await click("Submit listing request");await ready("Cancel listing request");
 await click("Cancel listing request");await until(()=>document.body.textContent.includes("Listing request cancelled."),"cancel success missing");
 check(count("save-draft")===1&&count("submit-listing")===1&&count("cancel-listing")===1,"draft lifecycle count");results.push("actual draft submit and exact cancellation");
 mount("detail");await ready("Add to watchlist");
 authEvent("TOKEN_REFRESHED",session(sid,3600,"refreshed"));await settled();
 await click("Add to watchlist");await ready("Remove from watchlist");
 check(calls.filter(c=>c.action==="set-subscription").at(-1).phase==="refreshed","same-session bearer not rotated");
 await click("Remove from watchlist");await ready("Add to watchlist");results.push("actual watchlist uses refreshed same-session bearer");
 await click("Preview buy now");await until(()=>btn("Payment not released"),"quote missing");
 check(btn("Payment not released").disabled,"payment button enabled");results.push("actual quote remains nonpayable");
 const n=count("set-subscription");authEvent("SIGNED_IN",session(other,3600,"replacement"));await settled();
 check(btn("Add to watchlist")?.disabled&&btn("Preview buy now")?.disabled,"old detail actions not sealed");
 btn("Add to watchlist").click();await settled();check(count("set-subscription")===n,"replacement dispatched old click");results.push("old detail sealed after native replacement");
 mount("detail");await ready("Add to watchlist");
 const release=delayNext("set-subscription"),start=count("set-subscription");btn("Add to watchlist").click();
 await until(()=>count("set-subscription")===start+1,"delayed operation missing");
 check(btn("Add to watchlist")?.disabled,"mutation not busy");btn("Add to watchlist").click();
 authEvent("SIGNED_OUT",null);await settled();release();await settled();
 check(count("set-subscription")===start+1&&btn("Add to watchlist")?.disabled&&!btn("Remove from watchlist"),"late result or duplicate mutation accepted");results.push("logout seals delayed mutation and duplicate click");
 resetState();authEvent("SIGNED_IN",session(sid,3600,"new-page"));mount("history");
 await until(()=>document.body.textContent.includes("No bids yet."),"history missing");
 check(count("my-bids")===1&&count("my-drafts")===1&&count("my-subscriptions")===1,"history scope calls");
 walletEvent(secondWallet);await until(()=>count("my-bids")===2&&document.body.textContent.includes("No bids yet."),"new wallet history missing");
 check(calls.filter(c=>c.action==="my-bids").at(-1).body.wallet===secondWallet,"history reused prior wallet");
 authEvent("SIGNED_OUT",null);await settled();check(!document.body.textContent.includes("No bids yet."),"old history visible after logout");results.push("actual history wallet change and logout isolation");
 walletEvent(wallet);authEvent("SIGNED_IN",session(sid,3,"expiry"));mount("detail");await ready("Add to watchlist");
 await until(()=>btn("Add to watchlist")?.disabled,"expired page not sealed");results.push("actual page expiry seals actions");
 authEvent("SIGNED_IN",session());mount("detail");await ready("Add to watchlist");
 const release2=delayNext("set-subscription"),before=count("set-subscription");btn("Add to watchlist").click();await until(()=>count("set-subscription")===before+1,"unmount delay missing");
 root.unmount();root=null;release2();await settled();check(document.body.textContent===""&&errors.length===0,"unmounted result or forbidden port call");results.push("actual unmount discards pending result");
 await report({ok:true,results});
}catch(error){await report({ok:false,stage:"auction DOM assertions",error:String(error?.stack??error).slice(0,2500),results,actions:calls.map(x=>x.action),errors})}finally{root?.unmount()}
