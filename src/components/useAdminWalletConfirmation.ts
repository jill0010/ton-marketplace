import {useAdminSession} from "./AdminSessionProvider";
import {useTonConnectUI} from "@tonconnect/ui-react";
import {supabase} from "../lib/supabase";
// Used only inside the persistent admin shell. No change to customer login.
// No operation retries and no fabricated native AAL2.
export function useAdminWalletConfirmation(){
 const {admission}=useAdminSession(),[ton]=useTonConnectUI();
 const walletOnly=admission?.walletOnly===true;
 async function confirmWallet(){
  if(!walletOnly||!admission)throw Error("当前会话尚未建立钱包签名授权。");
  const account=ton.wallet?.account;
  if(!account||account.chain!=="-239"||account.address!==admission.address||!account.walletStateInit)throw Error("请连接原已授权管理钱包。");
  const status=await supabase.rpc("v4_ops_wallet_step_status");
  if(status.error||status.data?.mode!=="wallet")throw Error("钱包签名复核尚不可用。");
  if(status.data.verified===true&&Date.parse(status.data.expires_at??"")>Date.now())return;
  const c=await supabase.rpc("v4_ops_wallet_step_challenge");
  if(c.error||typeof c.data?.nonce!=="string"||typeof c.data?.text!=="string"||c.data.wallet!==account.address)throw Error("无法取得钱包签名挑战。");
  const result=await ton.signData({type:"text",text:c.data.text,network:"-239",from:account.address});
  if(ton.wallet?.account.address!==account.address||ton.wallet.account.chain!=="-239")throw Error("钱包已切换，请重新登录。");
  const r=await supabase.functions.invoke("v4-ops-wallet-step",{body:{nonce:c.data.nonce,result,state_init:account.walletStateInit}});
  if(r.error||r.data?.success!==true)throw Error("钱包签名未获服务器确认。");
  const checked=await supabase.rpc("v4_ops_wallet_step_status");
  if(checked.error||checked.data?.mode!=="wallet"||checked.data?.verified!==true||!(Date.parse(checked.data.expires_at??"")>Date.now()))throw Error("签名回执未确认。");
 }
 return {walletOnly,confirmWallet}
}
