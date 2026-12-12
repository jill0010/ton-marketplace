import {useRef,useState} from "react"
import {TonConnectUIProvider,useTonConnectUI,useTonWallet} from "@tonconnect/ui-react"
import {Address} from "@ton/core"
import {FIXTURE,validateTestnetBuyNowRequest,type TestnetBuyNowRequest} from "../lib/nftAuctionWallet"
const journal="freegment-testnet-auction-buy-now:"+FIXTURE.auctionId
function TestnetForm(){
 const [ui]=useTonConnectUI(),wallet=useTonWallet(),[raw,setRaw]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false),[request,setRequest]=useState<TestnetBuyNowRequest|null>(null)
 const inFlight=useRef(false)
 async function connect(){try{if(ui.connected)await ui.disconnect();ui.setConnectionNetwork("-3");await ui.openModal()}catch{setStatus("Unable to connect Testnet wallet.")}}
 function review(){try{const envelope=JSON.parse(raw);if(envelope.networkGlobalId!==-3||envelope.auctionId!==FIXTURE.auctionId||envelope.action!=="buy-now"||envelope.submittedOrUnknown!==true||envelope.mayRetry!==false)throw Error("Wrong operator record");setRequest(validateTestnetBuyNowRequest(envelope.request,Math.floor(Date.now()/1000)));setStatus("")}catch{setRequest(null);setStatus("Invalid or expired operator request.")}}
 const matches=wallet?.account.chain==="-3"&&Address.parse(wallet.account.address).toRawString()===FIXTURE.buyer
 async function send(){
  if(!request||!matches||inFlight.current)return
  inFlight.current=true;setBusy(true)
  try{
   if(!navigator.locks)throw Error("Browser locking unavailable")
   await navigator.locks.request(journal,{ifAvailable:true},async lock=>{
    if(!lock||localStorage.getItem(journal))throw Error("Prior attempt exists. Reconcile on chain; do not resend.")
    const current=validateTestnetBuyNowRequest(request,Math.floor(Date.now()/1000))
    if(ui.wallet?.account.chain!=="-3"||Address.parse(ui.wallet.account.address).toRawString()!==FIXTURE.buyer)throw Error("Wallet changed")
    localStorage.setItem(journal,JSON.stringify({attemptedAt:Date.now(),validUntil:current.validUntil,mayRetry:false}))
    try{await ui.sendTransaction(current,{modals:[],notifications:[]});setStatus("Wallet response received. Await actual chain verification. Do not resend.")}
    catch{setStatus("Wallet outcome uncertain or cancelled. Reconcile with operator. Do not resend.")}
   })
  }catch(e){setStatus(e instanceof Error?e.message:"Unable to open wallet")}finally{setBusy(false);inFlight.current=false}
 }
 return <main className="mx-auto max-w-xl space-y-4 p-6 text-white"><h1 className="text-2xl font-semibold">Freegment · Testnet auction wallet</h1><p className="text-amber-200">Private local acceptance only. Synthetic NFT, Buyer A, Bid 3. Never use a Mainnet wallet.</p><p>Only use the operator-admitted request after the first refund is verified. The VPS journal prevents reissuing it; do not copy it to another browser.</p><button onClick={()=>void connect()} disabled={busy} className="rounded-lg bg-sky-700 p-3">{matches?"Reconnect Testnet wallet":"Connect Testnet wallet"}</button><p>{matches?"Expected Testnet buyer connected":"Expected Testnet buyer not connected"}</p><textarea disabled={busy} className="h-40 w-full rounded-lg bg-[#202734] p-3" placeholder="Paste the exact operator JSON record" value={raw} onChange={e=>{setRaw(e.target.value);setRequest(null)}}/><button onClick={review} disabled={busy} className="rounded-lg bg-sky-700 p-3">Review request</button>{request&&<section className="space-y-2 rounded-lg border border-white/10 p-4"><p>Buy now: 1 TON</p><p>Reserve: 0.2 TON</p><p>Total: 1.2 Testnet TON + wallet fee</p><p className="break-all text-xs">{FIXTURE.auction}</p><button disabled={!matches||busy} onClick={()=>void send()} className="rounded-lg bg-sky-700 p-3 disabled:opacity-40">Confirm in Testnet wallet</button></section>}<p role="status">{status}</p></main>
}
export function AuctionTestnetWallet(){
 if(!import.meta.env.DEV||!["localhost","127.0.0.1"].includes(window.location.hostname))return null
 return <TonConnectUIProvider manifestUrl="https://ton-marketplace-cvj.pages.dev/tonconnect-manifest.json"><TestnetForm/></TonConnectUIProvider>
}
