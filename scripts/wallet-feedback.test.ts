import {walletFeedback,adsErrorFeedback,mayResetRestoredWallet,type WalletFeedbackLanguage as Language} from "../src/lib/wallet-feedback.ts";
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

Deno.test("automatic logout applies only to the stale marketplace connection",()=>{
 const base={admin:false,requestCurrent:true,scanPending:false,restoredAddress:"old",restoredNetwork:"-239",currentAddress:"old",currentNetwork:"-239"};
 assert(mayResetRestoredWallet(base),"stale connection should reset");
 for(const change of [{admin:true},{requestCurrent:false},{scanPending:true},{currentAddress:"new"},{currentNetwork:"-3"},{restoredAddress:undefined},{currentAddress:undefined}])assert(!mayResetRestoredWallet({...base,...change}),"new scan or admin connection was affected");
});
