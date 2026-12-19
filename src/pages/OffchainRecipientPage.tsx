import {useState} from "react";
import {Link,useParams} from "react-router-dom";
import {useLanguage} from "../lib/useLanguage";
import {callObservedTelegram,readExistingTelegramIdentity} from "../lib/telegram-login";
export function OffchainRecipientPage(){
 const {t}=useLanguage(),{orderId}=useParams();
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[ok,setOk]=useState(false);
 async function verify(){
  if(busy||!orderId||!/^[a-f0-9-]{36}$/i.test(orderId))return;
  setBusy(true);setMessage("");
  try{
   const identity=await readExistingTelegramIdentity();
   if(!identity){setMessage(t("Connect the intended Telegram account using the top button first.","请先通过顶部按钮登录指定的 Telegram 账号。"));return}
   await callObservedTelegram({action:"bind-offchain-recipient",order_id:orderId},identity);setOk(true);
   setMessage(t("Recipient identity verified. Tell the buyer to refresh their order.","接收者身份核验成功，请通知买家刷新订单。"));
  }catch{setMessage(t("Unable to verify. Check the account, private link and reservation expiry.","无法核验，请检查登录账号、私密链接和预订有效期。"))}
  finally{setBusy(false)}
 }
 return <section className="space-y-4"><h1 className="text-2xl font-semibold">{t("Verify channel recipient","核验频道接收者")}</h1><p className="text-zinc-400">{t("Only confirm a reservation you recognize. No payment or channel transfer is required.","仅确认你认识的预订，无需付款或转移频道。")}</p><button disabled={busy||ok} onClick={()=>void verify()} className="rounded bg-sky-600 px-4 py-2 disabled:opacity-50">{t("Verify my Telegram identity","核验我的 Telegram 身份")}</button>{message&&<p role="status">{message}</p>}<Link className="block text-sky-300" to="/?category=offchain">{t("Back to channel market","返回频道市场")}</Link></section>
}
