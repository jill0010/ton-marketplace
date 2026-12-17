// In-memory read lease only. Every refresh goes through the same authenticated
// server RPC; the 30s data lease and existing proof/launch deadlines never extend
// from a timer alone. No automatic signing or durable client storage.
type Snapshot={state:"verify"|"link"|"ready";expiresAt:number;proofExpiresAt?:number}
type Ports<T extends Snapshot>={
 now:()=>number;schedule:(fn:()=>void,ms:number)=>number;cancel:(id:number)=>void
 request:(signal:AbortSignal)=>Promise<T>;publish:(value:T|null)=>void
 busy:(value:boolean)=>void;error:(value:boolean)=>void;expired:()=>void
}
export class LinkedAssetRefresh<T extends Snapshot>{
 private wanted=false
 private visible=true
 private pending:AbortController|null=null
 private refreshTimer:number|undefined
 private expiryTimer:number|undefined
 private deadline=0
 private identityDeadline=0
 private ports:Ports<T>
 constructor(ports:Ports<T>){this.ports=ports}
 private clearTimers(){
  if(this.refreshTimer!==undefined)this.ports.cancel(this.refreshTimer)
  if(this.expiryTimer!==undefined)this.ports.cancel(this.expiryTimer)
  this.refreshTimer=this.expiryTimer=undefined
 }
 private clear(){
  this.pending?.abort();this.pending=null;this.clearTimers();this.deadline=0;this.identityDeadline=0
  this.ports.publish(null);this.ports.busy(false)
 }
 stop(){this.wanted=false;this.clear()}
 pause(){this.visible=false;this.clear()}
 resume(){
  if(!this.visible){this.visible=true;if(this.wanted)void this.run();return}
  if(this.wanted&&this.deadline&&this.ports.now()>=this.deadline)this.expire()
 }
 start(){this.wanted=true;this.ports.error(false);if(this.visible)void this.run()}
 fresh(){return this.visible&&this.deadline>this.ports.now()}
 private expire(){
  this.ports.publish(null);this.deadline=0
  if(this.ports.now()>=this.identityDeadline){this.stop();this.ports.expired();return}
  if(this.wanted&&this.visible&&!this.pending)void this.run()
 }
 private async run(){
  if(!this.visible||!this.wanted||this.pending)return
  const c=new AbortController();this.pending=c;this.ports.busy(true)
  // If the current lease expires while the replacement read is pending,
  // expire() hides data immediately; a replacement must still pass the current proof deadline.
  try{
   const p=await this.ports.request(c.signal)
   if(this.pending!==c||!this.visible||!this.wanted)return
   this.clearTimers()
   if(p.state!=="ready"){
    this.wanted=false;this.deadline=0;this.identityDeadline=0;this.ports.publish(p);return
   }
   const now=this.ports.now()
   this.identityDeadline=Math.min(p.expiresAt,p.proofExpiresAt??0)*1000
   if(this.identityDeadline<=now){this.wanted=false;this.ports.publish(null);this.ports.expired();return}
   this.deadline=Math.min(now+30000,this.identityDeadline)
   this.ports.publish(p)
   this.expiryTimer=this.ports.schedule(()=>this.expire(),this.deadline-now)
   if(now+20000<this.identityDeadline)this.refreshTimer=this.ports.schedule(()=>void this.run(),20000)
  }catch{
   if(this.pending===c){this.wanted=false;this.clearTimers();this.deadline=0;this.identityDeadline=0;this.ports.publish(null);this.ports.error(true)}
  }finally{if(this.pending===c){this.pending=null;this.ports.busy(false)}}
 }
}
