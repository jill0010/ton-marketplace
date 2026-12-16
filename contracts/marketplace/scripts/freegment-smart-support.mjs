import {copy} from "./freegment-customer-copy.mjs";
import {menuWords} from "./freegment-smart-menu.mjs";
const categories={trade:["order","delivery","refund","other"],premium:["payment","delivery","other"],ads:["deposit","review","display","other"],account:["login","identity","assets","other"],other:["general"]};
const validCategory=k=>typeof k==="string"&&Object.hasOwn(categories,k);
const validIssue=(category,issue)=>validCategory(category)&&categories[category].includes(issue);
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const safeReply=s=>typeof s==="string"&&s.length<=300&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]|https?:\/\/|www\.|t\.me\//iu.test(s);
export async function supportPanel(lang,uid,action,rpc){
 const c=k=>copy(lang,k),offers=[],rows=[];
 const button=(text,offer)=>{const index=offers.push(offer)-1;return {text,callback_data:"fgs:"+index}};
 const categoriesRow=()=>rows.push([button(c("back"),{kind:"home"})]);
 const footer=()=>rows.push([{text:c("website"),url:"https://freegment.com/support"}]);
 let lines=[menuWords(lang)[4]];
 if(action.kind==="home"){
  lines.push(c("supportChoose"),c("warning"));
  const buttons=Object.keys(categories).map(category=>button(c(category),{kind:"category",category}));
  for(let i=0;i<buttons.length;i+=2)rows.push(buttons.slice(i,i+2));
  rows.push([button(c("refresh"),{kind:"status"})]);footer();
 }else if(action.kind==="category"&&validCategory(action.category)){
  lines.push(c(action.category),c("supportIssue"),c("warning"));
  for(const issue of categories[action.category])rows.push([button(c(issue),{kind:"confirm",category:action.category,issue})]);
  categoriesRow();footer();
 }else if(action.kind==="confirm"&&validIssue(action.category,action.issue)){
  lines.push(c(action.category)+" · "+c(action.issue),c("supportConfirm"),c("warning"));
  rows.push([button(c("submit"),{kind:"submit",category:action.category,issue:action.issue})]);
  rows.push([button(c("back"),{kind:"category",category:action.category})]);footer();
 }else if(action.kind==="status"||action.kind==="submit"&&validIssue(action.category,action.issue)){
  try{
   const result=await rpc("v4_ops_support_bot_v2",{p_id:uid,p_category:action.kind==="submit"?action.category:null,p_issue:action.kind==="submit"?action.issue:null});
   if(result?.state==="rate_limited")lines.push(c("rate"));
   else if(result===null)lines.push(action.kind==="submit"?c("unavailable"):c("noTicket"));
   else if(uuid.test(result?.id??"")&&validCategory(result.category)&&["open","claimed","reviewed"].includes(result.state)){
    lines.push(c("ticket")+": "+result.id,c(result.category)+(validIssue(result.category,result.issue)?" · "+c(result.issue):""),c(result.state));
    // Staff-authored reply stays in its submitted language; no unsafe links or markup.
    if(safeReply(result.response))lines.push(result.response);
   }else lines.push(c("unavailable"));
  }catch{lines.push(c("unavailable"))}
  rows.push([button(c("refresh"),{kind:"status"}),button(c("back"),{kind:"home"})]);footer();
 }else{lines.push(c("unavailable"));categoriesRow();footer()}
 return {payload:{text:lines.join("\n\n"),reply_markup:{inline_keyboard:rows},link_preview_options:{is_disabled:true}},offers};
}
