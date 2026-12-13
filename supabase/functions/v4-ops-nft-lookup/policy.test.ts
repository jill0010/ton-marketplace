import {checkedItem,validQuery,callerBearer} from "./policy.ts";
const a="0:"+"a".repeat(64),c="0:"+"b".repeat(64),o="0:"+"c".repeat(64);
const allow=[{asset_type:"username",collection_address:c.toUpperCase(),network:"-239",enabled:true}];
const item={address:a,verified:true,collection:{address:c},owner:{address:o},metadata:{name:"@Example"}};
const q={kind:"username" as const,value:"example"};
Deno.test("only exact approved verified NFT and username",()=>{
 const result=checkedItem(item,a,q,allow,"2026-12-14T00:00:00Z");
 if(result?.owner_address!==o||result.status!=="observed")throw Error("expected observation");
 for(const bad of [{...item,verified:false},{...item,address:o},{...item,collection:{address:o}},{...item,metadata:{name:"@different"}}])if(checkedItem(bad,a,q,allow,"2026-12-14T00:00:00Z"))throw Error("unverified item accepted");
 if(checkedItem(item,a,q,[{...allow[0],enabled:false}],"2026-12-14T00:00:00Z"))throw Error("disabled collection");
 if(validQuery({kind:"username",value:"../evil"})||validQuery({kind:"nft_address",value:"https://evil"}))throw Error("unsafe query");
});

Deno.test("caller credential forwarded, never elevated or substituted after rejection",()=>{
 const jwt="fixture.payload.signature",other="another.payload.signature";
 if(callerBearer("Bearer "+jwt,other)!=="Bearer "+jwt)throw Error("caller changed");
 if(callerBearer(null,jwt)!=="Bearer "+jwt)throw Error("legacy header missing");
 for(const [h,k] of [["Bearer invalid",jwt],["Basic "+jwt,jwt],[null,"sb_publishable_x"],[null,null],["Bearer "+jwt+"\n",null]]){
  if(callerBearer(h,k)!==null)throw Error("malformed caller accepted");
 }
});
