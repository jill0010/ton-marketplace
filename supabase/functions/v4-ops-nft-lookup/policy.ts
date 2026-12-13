export type Query={kind:"username"|"phone_number"|"nft_address"|"gift";value:string};
export type Collection={asset_type:string;collection_address:string;network:string;enabled:boolean};
export function raw(v:unknown):string|null{return typeof v==="string"&&/^0:[0-9a-fA-F]{64}$/.test(v)?v.toLowerCase():null}
export function validQuery(q:unknown):q is Query{
 if(!q||typeof q!=="object")return false;const x=q as Query;
 return typeof x.value==="string"&&((x.kind==="username"&&/^[a-z0-9_]{4,32}$/.test(x.value))||(x.kind==="phone_number"&&/^888[0-9]{8}$/.test(x.value))||(x.kind==="nft_address"&&raw(x.value)===x.value)||(x.kind==="gift"&&/^[a-z0-9]{1,64}-[1-9][0-9]{0,11}$/.test(x.value)));
}
type Item={address?:unknown;verified?:unknown;collection?:{address?:unknown};owner?:{address?:unknown};metadata?:{name?:unknown};dns?:unknown};
export function checkedItem(item:Item,address:string,q:Query,collections:Collection[],now:string){
 if(!item||raw(item.address)!==address||item.verified!==true)return null;
 const c=raw(item.collection?.address);if(!c)return null;
 const matches=collections.filter(x=>x.enabled===true&&String(x.network)==="-239"&&raw(x.collection_address)===c);
 if(matches.length!==1||!["username","phone_number","gift"].includes(matches[0].asset_type))return null;
 const kind=matches[0].asset_type;
 if(q.kind!=="nft_address"&&kind!==q.kind)return null;
 const name=typeof item.metadata?.name==="string"?item.metadata.name.trim():"";
 const dns=typeof item.dns==="string"?item.dns.toLowerCase():"";
 if(q.kind==="username"&&name.replace(/^@/,"").replace(/\.t\.me$/i,"").toLowerCase()!==q.value&&dns!==q.value+".t.me")return null;
 if(q.kind==="phone_number"&&(!/^\+?888[0-9 -]+$/.test(name)||name.replace(/\D/g,"")!==q.value))return null;
 const clean=name.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").slice(0,120);
 return {status:"observed",asset_type:kind,name:clean||address,nft_address:address,collection_address:c,owner_address:raw(item.owner?.address),observed_at:now,source:"TonAPI"};
}

 // Syntactic validation only. Authority is established solely by the caller-authenticated
 // PostgREST RPC. Never decode unverified claims or use the server service key as fallback.
export function callerBearer(header:string|null,apiKey:string|null):string|null{
 const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
 if(header!==null){
  const m=header.match(/^Bearer ([A-Za-z0-9_.-]+)$/i);
  return m&&m[1].length<=10000&&jwt.test(m[1])?"Bearer "+m[1]:null;
 }
 // Some gateways omit Authorization while retaining the supplied legacy API JWT.
 return apiKey&&apiKey.length<=10000&&jwt.test(apiKey)?"Bearer "+apiKey:null;
}
