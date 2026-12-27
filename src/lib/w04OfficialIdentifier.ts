import type {OfficialProductKind} from "./w04OfficialProducts";

export type OfficialLocator={kind:OfficialProductKind;identifier:string};
export type OfficialInputTarget={assetKey:string;identifier?:never}|{identifier:string;assetKey?:never};
export function parseOfficialInput(kind:OfficialProductKind,value:string,decodeFriendly?:(address:string)=>string):OfficialInputTarget{
 const input=value.trim();
 if(kind==="bot")throw Error("Bot 确权尚未开放，请单独上传其他五类。");
 if(!input||input.length>256)throw Error("请输入有效的商品标识。");
 if(["username","phone_number","gift"].includes(kind)){
  const address=input.replace(/^ton:nft:/,"");
  if(/^-?\d+:[0-9a-fA-F]{64}$/.test(address)||/^[A-Za-z0-9+/_-]{48}$/.test(address)){
   const raw=(address.includes(":")?address:decodeFriendly?.(address)??"").toLowerCase();
   if(!/^0:[0-9a-f]{64}$/.test(raw)||/^0:0{64}$/.test(raw))throw Error("请输入主网工作链 0 的 NFT 地址。");
   return {assetKey:"ton:nft:"+raw};
  }
 }
 if(kind==="phone_number"){
  if(/^\+?888(?:[ -]*[0-9]){8}$/.test(input))return {identifier:input.replace(/[+ -]/g,"")};
  throw Error("请输入完整 +888 号码或 TON NFT 地址。");
 }
 if(kind==="gift"){
  const slug=input.replace(/^(?:https:\/\/)?t\.me\/nft\//i,"").replace(/\/$/,"").toLowerCase();
  if(/^[a-z][a-z0-9]{0,100}-[0-9]{1,12}$/.test(slug))return {identifier:slug};
  throw Error("请输入 Telegram 礼物链接、礼物标识或 TON NFT 地址。");
 }
 if(kind==="channel"||kind==="group"){
  const peer=input.replace(/^telegram:chat:/,"");
  if(/^-[1-9][0-9]{0,18}$/.test(peer))return {assetKey:"telegram:chat:"+peer};
 }
 const name=input.replace(/^(?:https:\/\/)?t\.me\//i,"").replace(/\/$/,"").replace(/^@/,"").toLowerCase();
 if(!/^[a-z][a-z0-9_]{3,31}$/.test(name))throw Error("请输入 @用户名、Telegram 公开链接或相应资产地址/ID。");
 return {identifier:kind==="username"?name:"@"+name};
}

// Match every read-only resolution to the exact requested alias. No response
// ordering, client supplied owner, provider name or partial batch selection.
export function exactOfficialResolutions(rows:unknown[],requested:OfficialLocator[]):Map<string,string>{
 const id=(x:OfficialLocator)=>x.kind+":"+x.identifier;
 const expected=new Set(requested.map(id)),resolved=new Map<string,string>(),assets=new Set<string>();
 if(rows.length!==requested.length||expected.size!==requested.length)throw Error("IDENTIFIER_RESOLUTION_HOLD");
 for(const row of rows){
  if(!row||typeof row!=="object"||Object.keys(row).length!==3||!["kind","identifier","assetKey"].every(k=>Object.hasOwn(row,k)))throw Error("IDENTIFIER_RESOLUTION_HOLD");
  const r=row as OfficialLocator&{assetKey:string};
  if(typeof r.kind!=="string"||typeof r.identifier!=="string")throw Error("IDENTIFIER_RESOLUTION_HOLD");
  const key=id(r),pattern=["username","phone_number","gift"].includes(r.kind)?/^ton:nft:0:[0-9a-f]{64}$/:/^telegram:chat:-[1-9][0-9]{0,18}$/;
  if(!expected.has(key)||resolved.has(key)||typeof r.assetKey!=="string"||!pattern.test(r.assetKey)||assets.has(r.assetKey))throw Error("IDENTIFIER_RESOLUTION_HOLD");
  resolved.set(key,r.assetKey);assets.add(r.assetKey);
 }
 return resolved;
}
