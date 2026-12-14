import {Address} from "@ton/core";
export function adsFriendlyWallet(value:string|null|undefined,bounceable=false):string{
 if(!value)return "—";
 try{const a=/^-?\d+:/.test(value)?Address.parseRaw(value):Address.parseFriendly(value).address;if(a.workChain!==0||(!/^-?\d+:/.test(value)&&Address.parseFriendly(value).isTestOnly))return "地址格式异常";return a.toString({bounceable,testOnly:false,urlSafe:true})}catch{return "地址格式异常"}
}
export function adsWalletMatches(raw:string,query:string):boolean{
 const q=query.trim();if(!q)return true;
 try{return Address.parse(raw).equals(Address.parse(q))}catch{return adsFriendlyWallet(raw).includes(q)||adsFriendlyWallet(raw,true).includes(q)||raw.toLowerCase().includes(q.toLowerCase())}
}
export const adReviewLabels={pending:"待审核",reviewed:"已审核",exception:"异常",all:"全部"} as const;
export type AdReviewGroup=Exclude<keyof typeof adReviewLabels,"all">;
export function adReviewGroup(c:{status:string;has_media?:boolean;image_png?:string|null;external_verdict?:string|null}):AdReviewGroup{
 if(c.has_media===true&&!c.image_png||["paused","quarantined","flagged","suspended","blocked","review_required"].includes(c.status)||["unsafe","flagged","blocked","rejected","error","review_required"].includes(c.external_verdict??""))return "exception";
 if(c.status==="pending")return "pending";
 if(["approved","rejected"].includes(c.status))return "reviewed";
 return "exception";
}
export function adReviewStatus(s:string){const labels:Record<string,string>={pending:"待审核",approved:"已通过",rejected:"已拒绝",paused:"已暂停",quarantined:"已隔离",flagged:"已标记",suspended:"已停投",blocked:"已阻止",review_required:"待复审"};return labels[s]??"未知状态（待核查）"}
