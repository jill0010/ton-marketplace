import {scheduleAds,desktopSlots,rotationDelay} from "../src/lib/ads-scheduler.ts";
const row=(id:string,placement:string,kind="cpc")=>({id,placement,kind,ends_at:null,sort_order:0});
Deno.test("shared pool fills alternately without simultaneous duplicates",()=>{
 const items=desktopSlots.flatMap(s=>["a","b","c"].map(id=>row(id,s)));
 for(let round=0;round<6;round++){
 const r=scheduleAds(items,round,0);
 if(Object.keys(r).join(",")!=="L1,R1,L2"||new Set(Object.values(r).map(x=>x.id)).size!==3)throw Error("duplicate or gap");
 if(r.L1.id!==["a","b","c"][round%3])throw Error("unfair rotation");
 }
});
Deno.test("reserved and hidden positions are respected; legacy position remains eligible",()=>{
 const r=scheduleAds([row("fixed","L1","fixed"),row("a","L1"),row("a","R1"),row("b","L2"),row("official","R2","official")],0,0,new Set(["R2"]));
 if(r.L1.id!=="fixed"||r.R1.id!=="a"||r.L2.id!=="b"||r.R2.id!=="official")throw Error("reservation mismatch");
 if(rotationDelay(0,0)!==20000||rotationDelay(100,100)>40000)throw Error("timing");
});

Deno.test("pin reserves eligible slot without duplicate and CTR changes cadence",()=>{const items=desktopSlots.flatMap(s=>[{...row("a",s),delivery_pin:"R2"},{...row("b",s),ctr:0.2}]);const r=scheduleAds(items,0,0);if(r.R2.id!=="a"||r.L1.id!=="b"||Object.keys(r).length!==2)throw Error("pin");if(rotationDelay(1,0,items)<=rotationDelay(1,0))throw Error("CTR");});
