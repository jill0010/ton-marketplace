import base from "./public-language-pack.json"
import extra from "./public-ui-copy.json"
import type {LanguageContextValue} from "./language-context"
type Translate=LanguageContextValue["t"]
const copy=new Map<string,string>([...Object.values(base),...Object.values(extra)].map(v=>[v.en,v.zh]))
// Store canonical message keys rather than the language active when an asynchronous request started.
export function rememberCopy(english:string,_chinese:string){return english}
export function renderStoredCopy(message:string,t:Translate){
 const zh=copy.get(message)
 if(zh!==undefined)return t(message,zh)
 for(const prefix of ["Order ready. Click Open wallet to pay.","Original order ready. Click Open wallet to pay.","Reservation rejected. Refresh and retry."]){
  if(message.startsWith(prefix+" ")){const fallback=copy.get(prefix);if(fallback!==undefined)return t(prefix,fallback)+message.slice(prefix.length)}
 }
 return message
}
type Label=readonly [string,string]
const labels={
 campaign:{pending:["Awaiting review","待审核"],approved:["Approved","已审核通过"],rejected:["Rejected","已拒绝"],paused:["Paused","已暂停"]},
 appeal:{open:["Open appeal","申诉处理中"],accepted:["Appeal accepted","申诉通过"],denied:["Appeal denied","申诉驳回"],closed:["Appeal closed","申诉已关闭"],upheld:["Original decision upheld","维持原裁决"],reopened:["Review reopened","已重新审核"],superseded:["Decision superseded","裁决已被替代"]},
 ledger:{gift:["Gift credit","赠送余额"],coupon:["Coupon credit","优惠券余额"],verified_deposit:["Verified deposit","已核验充值"],transfer_in:["Incoming credit transfer","余额转入"],transfer_out:["Outgoing credit transfer","余额转出"],cpc:["CPC charge","CPC 扣费"],fixed:["Fixed placement charge","固定广告位扣费"],reversal:["Ledger reversal","账本冲正"],growth_debit:["Reward reversal","推广奖励撤销"]},
 pricing:{cpc:["CPC","CPC"],fixed:["Fixed placement","固定广告位"]},
 placement:{shared:["Shared ad pool","共享广告池"],mobile:["Mobile","手机端"]},
 stats:{impressions:["Impressions","曝光次数"],valid_clicks:["Valid clicks","有效点击"],invalid_clicks:["Invalid clicks","无效点击"],spend_nano:["Advertising spend","广告消耗"]},
 auction:{waiting_bid:["Starts with the first bid","首笔出价后开始"],active:["On Auction","拍卖中"],ended:["Ended","已结束"],delivering:["Delivering NFT","正在交付 NFT"],settlement_pending:["Settlement pending","等待结算"],settled:["Settlement verified","结算已核验"],cancelled:["Cancelled","已取消"],quarantined:["Needs review","需要复核"]}
} satisfies Record<string,Record<string,Label>>
const fallback:Record<keyof typeof labels,Label>={campaign:["Unknown status","未知状态"],appeal:["Unknown status","未知状态"],ledger:["Unknown ledger entry","未知账本类型"],pricing:["Unknown pricing mode","未知收费模式"],placement:["Unknown placement","未知广告位"],stats:["Unknown status","未知状态"],auction:["Unknown status","未知状态"]}
export function businessLabel(group:keyof typeof labels,value:string,t:Translate){
 if(group==="placement"&&/^[LR][1-6]$/.test(value))return value
 const entries:Record<string,Label>=labels[group]
 const label=Object.prototype.hasOwnProperty.call(entries,value)?entries[value]:fallback[group]
 return t(label[0],label[1])
}
export function renderCampaignNotice(message:string,t:Translate){
 const prefix="Application saved. Status: "
 if(!message.startsWith(prefix))return renderStoredCopy(message,t)
 const tail=message.slice(prefix.length),sep=tail.indexOf(" · "),status=sep<0?tail:tail.slice(0,sep)
 return t(prefix,"广告已提交。审核状态：")+businessLabel("campaign",status,t)+(sep<0?"":tail.slice(sep))
}
