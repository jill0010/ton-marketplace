import {walletFeedback,adsErrorFeedback} from "../src/lib/wallet-feedback.ts";
import type {Language} from "../src/lib/language-context.ts";
const langs:Language[]=["en","zh","zh-TW","ru","ja","fr","es","ar"];
function assert(v:boolean,m:string){if(!v)throw Error(m)}
Deno.test("wallet feedback is translated on render and unknown provider details are not exposed",()=>{
 for(const code of ["required","failed","timeout","network","unsupported","changed","verified","restoring","preparing"] as const){
  const values=langs.map(l=>walletFeedback(code,l));
  assert(values.every(Boolean)&&new Set(values).size===8,code);
 }
 assert(walletFeedback("none","en")==="","silent status");
 assert(walletFeedback("verified","ja","V4R2").endsWith("V4R2"),"version missing");
 assert(!/[\u4e00-\u9fff]/.test(walletFeedback("failed","en")),"Chinese in English mode");
});
Deno.test("Ads errors and payment uncertainty follow the selected language",()=>{
 for(const context of ["request","preview","payment","transfer"] as const){
  const values=langs.map(l=>adsErrorFeedback("RAW_PROVIDER_SECRET",l,context));
  assert(new Set(values).size===8&&values.every(x=>!x.includes("RAW_PROVIDER_SECRET")),context);
 }
 assert(adsErrorFeedback("钱包验证已过期，请重新验证钱包。","en")===walletFeedback("required","en"),"known wallet error");
 assert(adsErrorFeedback("payment:unconfirmed","en","payment").includes("Do not pay again"),"payment caution missing");
});
