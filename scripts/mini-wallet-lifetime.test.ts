import {createMiniWalletLifetime,miniSnapshotCurrent} from "../src/mini-app/wallet-lifetime.ts";
const at=1700000000000;
const check=(v:unknown,m:string)=>{if(!v)throw Error(m)};
Deno.test("Mini App identity context replacement rejects old async ticket",()=>{
 const old=createMiniWalletLifetime(at/1000+60,()=>at),ticket=old.begin();
 old.close();const next=createMiniWalletLifetime(at/1000+60,()=>at);
 check(!old.current(ticket)&&next.current(next.begin()),"old identity still current");
});
Deno.test("Mini App disconnect or wallet switch invalidates old proof and unlink results",()=>{
 const scope=createMiniWalletLifetime(at/1000+60,()=>at),proof=scope.begin();
 scope.invalidate();const unlink=scope.begin();check(!scope.current(proof)&&scope.current(unlink),"old proof survived");
 scope.invalidate();check(!scope.current(unlink),"late unlink survived");
});
Deno.test("Mini App expired or malformed lifetime cannot publish an authorization",()=>{
 let now=at;const scope=createMiniWalletLifetime(at/1000+60,()=>now),id=scope.begin();
 check(scope.current(id),"initial ticket denied");now+=60000;check(!scope.current(id),"expired ticket accepted");
 for(const bad of [NaN,Infinity,-1,at/1000+0.5]){const s=createMiniWalletLifetime(bad,()=>at);check(!s.current(s.begin()),"bad expiry accepted")}
});

Deno.test("Mini App expired or replaced identity denies chained ads read",async()=>{
 const old=createMiniWalletLifetime(at/1000+60,()=>at),ticket=old.begin();let release!:(v:boolean)=>void,reads=0,published=false;
 const work=(async()=>{const authorized=await new Promise<boolean>(r=>release=r);if(!old.current(ticket))return;if(authorized)reads++;if(old.current(ticket))published=true})();
 old.close();release(true);await work;check(reads===0&&!published,"old authorization dispatched a read");
});

Deno.test("Mini App account snapshot cannot extend identity lifetime or survive replacement",()=>{
 let now=at;const deadline=at/1000+60,life=createMiniWalletLifetime(deadline,()=>now),ticket=life.begin();
 check(miniSnapshotCurrent(life,ticket,deadline,deadline,now),"valid snapshot denied");
 for(const expiry of [deadline+1,at/1000,NaN,"1700000060",Infinity])check(!miniSnapshotCurrent(life,ticket,expiry,deadline,now),"invalid snapshot accepted");
 life.close();check(!miniSnapshotCurrent(life,ticket,deadline,deadline,now),"closed snapshot accepted");
 const newer=createMiniWalletLifetime(deadline,()=>now),next=newer.begin();now+=60000;check(!miniSnapshotCurrent(newer,next,deadline,deadline,now),"expired snapshot accepted");
});
Deno.test("Mini App late account response cannot publish under new identity",async()=>{
 const deadline=at/1000+60,old=createMiniWalletLifetime(deadline,()=>at),id=old.begin();
 let release!:(expiry:number)=>void,published=false;
 const work=(async()=>{const expiry=await new Promise<number>(r=>release=r);if(miniSnapshotCurrent(old,id,expiry,deadline,at))published=true})();
 old.close();const next=createMiniWalletLifetime(deadline,()=>at);next.begin();release(deadline);await work;
 check(!published,"previous identity account response published");
});
