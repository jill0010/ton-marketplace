import type {Wallet} from "@tonconnect/sdk"
import type {ProofInput,WalletContext,WalletStatus} from "./wallet-api"

export type ProofPhase="idle"|"preparing"|"waiting"|"verifying"
type Attempt={ctx:WalletContext;phase:Exclude<ProofPhase,"idle">;deadline:number;payload?:string;returnDeadline?:number;disconnected?:boolean}
type Ports={
 now:()=>number
 wallet:()=>Wallet|null
 disconnect:()=>Promise<void>
 issue:(ctx:WalletContext)=>Promise<WalletStatus>
 verify:(ctx:WalletContext,proof:ProofInput)=>Promise<WalletStatus>
 status:(ctx:WalletContext)=>Promise<WalletStatus>
 unlink:(ctx:WalletContext)=>Promise<WalletStatus>
 setChallenge:(p:WalletStatus)=>void
 open:()=>Promise<void>
 reset:(success:boolean)=>void
 phase:(phase:ProofPhase)=>void
 result:(p:WalletStatus)=>void
 failure:()=>void
}

const challengePattern=/^mini-app-v1:[0-9a-f]{64}$/
const PREPARE_MS=30000,CHALLENGE_MS=115000,RETURN_MS=25000,VERIFY_MS=40000
// The UI's wallet-info enrichment is not the source of truth. Only the raw
// SDK connection and the server's response can complete this attempt.
export class WalletProofFlow{
 private current:Attempt|null=null
 private readonly ports:Ports
 constructor(ports:Ports){this.ports=ports}
 get phase():ProofPhase{return this.current?.phase??"idle"}
 private isCurrent(a:Attempt){return this.current===a}
 private ctxLive(ctx:WalletContext){return Number.isSafeInteger(ctx.expiresAt)&&Number.isSafeInteger(ctx.expiresAt*1000)&&this.ports.now()<ctx.expiresAt*1000}
 private responseLive(a:Attempt,p:WalletStatus){return this.ctxLive(a.ctx)&&Number.isSafeInteger(p.expiresAt)&&p.expiresAt<=a.ctx.expiresAt&&p.expiresAt*1000>this.ports.now()}
 private setPhase(a:Attempt,phase:Attempt["phase"],deadline:number){
  a.phase=phase;a.deadline=deadline;this.ports.phase(phase)
 }
 private finish(a:Attempt,failed:boolean,success=false){
  if(!this.isCurrent(a))return
  this.current=null
  try{this.ports.reset(success)}finally{this.ports.phase("idle");if(failed)this.ports.failure()}
 }
 async start(ctx:WalletContext){
  if(this.current||!this.ctxLive(ctx))return
  const a:Attempt={ctx,phase:"preparing",deadline:Math.min(this.ports.now()+PREPARE_MS,ctx.expiresAt*1000)}
  this.current=a;this.ports.phase("preparing")
  try{
   if(this.ports.wallet())await this.ports.disconnect()
   if(!this.isCurrent(a))return
   if(!this.ctxLive(ctx)||this.ports.wallet())throw Error("Expired or still connected")
   const issuedBefore=this.ports.now()
   const p=await this.ports.issue(ctx)
   if(!this.isCurrent(a))return
   if(!this.responseLive(a,p)||typeof p.payload!=="string"||!challengePattern.test(p.payload)||p.verified||p.adsAuthorized)throw Error("Invalid identity challenge")
   this.ports.result(p)
   a.payload=p.payload
   this.setPhase(a,"waiting",Math.min(issuedBefore+CHALLENGE_MS,ctx.expiresAt*1000))
   if(this.ports.now()>=a.deadline){this.finish(a,true);return}
   this.ports.setChallenge(p)
   // open() resolves when the chooser opens, not when the wallet responds.
   void this.ports.open().catch(()=>{if(this.isCurrent(a)&&a.phase==="waiting")this.finish(a,true)})
  }catch{this.finish(a,true)}
 }
 // Called by raw SDK status events and by foreground/timer reconciliation.
 // A stale or duplicated callback cannot consume a newer challenge.
 observe(wallet:Wallet|null){
  const a=this.current
  if(!a)return
  if(!this.ctxLive(a.ctx)){this.finish(a,true);return}
  if(a.phase==="verifying"){
   if(!wallet||wallet.account.chain!=="-239")a.disconnected=true
   return
  }
  if(a.phase!=="waiting"||!wallet)return
  if(this.ports.now()>=a.deadline){this.finish(a,true);return}
  const expected=a.payload,item=wallet.connectItems?.tonProof
  if(!item||!("proof" in item)){this.finish(a,true);return}
  if(item.proof.payload!==expected)return
  const account=wallet.account
  if(account.chain!=="-239"||!account.walletStateInit){this.finish(a,true);return}
  this.setPhase(a,"verifying",Math.min(this.ports.now()+VERIFY_MS,a.ctx.expiresAt*1000))
  const input:ProofInput={network:account.chain,address:account.address.toLowerCase(),state_init:account.walletStateInit,public_key:account.publicKey?.toLowerCase()??null,proof:item.proof}
  void this.complete(a,input)
 }
 private async complete(a:Attempt,input:ProofInput){
  try{
   let p:WalletStatus
   try{p=await this.ports.verify(a.ctx,input)}
   catch{
    if(!this.isCurrent(a))return
    if(!this.ctxLive(a.ctx)){this.finish(a,true);return}
    // A response may have been lost after atomic proof consumption. Query
    // the exact signed Telegram launch; never resend the proof.
    p=await this.ports.status(a.ctx)
   }
   if(!this.isCurrent(a))return
   if(!this.responseLive(a,p)){this.finish(a,true);return}
   const raw=this.ports.wallet()
   if(a.disconnected||raw?.account.chain!=="-239"||raw.account.address.toLowerCase()!==input.address){
    await this.ports.unlink(a.ctx)
    if(this.isCurrent(a))this.finish(a,true)
    return
   }
   if(!p.verified||p.wallet!==input.address||p.adsAuthorized||!Number.isSafeInteger(p.proofExpiresAt)||p.proofExpiresAt!*1000<=this.ports.now()||p.proofExpiresAt!>p.expiresAt){this.finish(a,true);return}
   this.ports.result(p);this.finish(a,false,true)
  }catch{this.finish(a,true)}
 }
 // Returning from another app gives the bridge a bounded foreground grace.
 // Repeated focus/visibility events cannot prolong it or mint a new challenge.
 returned(){
  this.tick()
  const a=this.current
  if(a?.phase==="waiting"&&a.returnDeadline===undefined)a.returnDeadline=this.ports.now()+RETURN_MS
 }
 tick(){
  const a=this.current
  if(!a)return
  if(this.ports.now()>=a.deadline){this.finish(a,true);return}
  this.observe(this.ports.wallet())
  if(this.isCurrent(a)&&a.phase==="waiting"&&a.returnDeadline!==undefined&&this.ports.now()>=a.returnDeadline)this.finish(a,true)
 }
 cancel(){
  const a=this.current
  if(a?.phase==="waiting")this.finish(a,false)
 }
 dispose(){
  const a=this.current
  this.current=null
  if(a)this.ports.reset(false)
 }
}
