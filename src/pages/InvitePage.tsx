import {useEffect,useRef,useState} from "react";
import {useLocation} from "react-router-dom";
import {anonymousSupabase} from "../lib/supabase";
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";
import {useLanguage} from "../lib/useLanguage";
import {readExistingTelegramIdentity,telegramIdentityChanged} from "../lib/telegram-login";

type Referral={code:string;website:string;bot:string;captured_invites:number;reward_execution_enabled:false};
const btn="rounded-lg border border-white/15 px-4 py-2 text-sm disabled:opacity-40";
type RewardProgress={pending_ads_nano:string;pending_ton_nano:string;unposted_ads_nano:string;unposted_ton_nano:string;items:{id:string;reward_kind:string;amount_nano:string;state:string;review_after:string;event_at:string;campaign_title:string}[]};
type Rewards={progress?:RewardProgress;available_nano:string;locked_nano:string;ads_credited_nano:string;withdrawal_enabled:boolean;ton_frozen?:boolean;min_nano:string;max_nano:string;daily_limit:number;credits:{claim_id:string;kind:string;amount_nano:string;credited_at:string;reversed_nano?:string}[];withdrawals:{id:string;amount_nano:string;state:string;created_at:string}[]};
function formatNano(v:string){if(!/^[0-9]+$/.test(v))return "—";const n=BigInt(v),f=(n%1000000000n).toString().padStart(9,"0").replace(/0+$/,"");return (n/1000000000n).toString()+(f?"."+f:"")}
function parseNano(v:string){if(!/^[0-9]{1,10}(?:\.[0-9]{1,9})?$/.test(v))throw Error("INVALID_AMOUNT");const [w,f=""]=v.split(".");return (BigInt(w)*1000000000n+BigInt(f.padEnd(9,"0"))).toString()}

export function InvitePage(){
 const {t,language}=useLanguage(),{search}=useLocation(),w=useVerifiedTonWallet();
 const code=new URLSearchParams(search).get("ref")??"";
 const valid=/^[a-f0-9]{32}$/.test(code);
 const [telegram,setTelegram]=useState(false),[result,setResult]=useState<Referral|null>(null),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const generation=useRef(0),rewardRead=useRef(0),locked=useRef(false),withdrawRequest=useRef<{amount:string;id:string}|null>(null);
 const [rewards,setRewards]=useState<Rewards|null>(null),[withdrawAmount,setWithdrawAmount]=useState("");
 const [botAccessNotice,setBotAccessNotice]=useState("");
 useEffect(()=>{
  let alive=true;const refresh=()=>{const g=++generation.current;setResult(null);setRewards(null);setBotAccessNotice("");setWithdrawAmount("");withdrawRequest.current=null;setTelegram(false);void readExistingTelegramIdentity().then(async v=>{
   if(!alive||g!==generation.current)return;
   setTelegram(!!v);
   if(!v||!w.isWalletVerified||!w.walletAddress)return;
   const read=++rewardRead.current;
   // Read only: no qualification, posting, or withdrawal is triggered on entry.
   const {data,error}=await anonymousSupabase.rpc("v4_growth_my_rewards");
   if(alive&&g===generation.current&&read===rewardRead.current&&!error&&data&&typeof data.available_nano==="string")setRewards(data as Rewards);
  }).catch(()=>{})};
  refresh();window.addEventListener(telegramIdentityChanged,refresh);
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange((e)=>{if(e==="SIGNED_IN"||e==="SIGNED_OUT")window.setTimeout(()=>{if(alive)refresh()},0)});
  return()=>{alive=false;++generation.current;subscription.unsubscribe();window.removeEventListener(telegramIdentityChanged,refresh)};
 },[w.walletAddress,w.isWalletVerified,search]);
 async function act(capture:boolean){
  if(locked.current||!w.isWalletVerified||!telegram)return;
  if(capture&&(!valid||!window.confirm(t("Confirm your first referral attribution? This does not grant rewards.","确认首次邀请归因？此操作不会发放奖励。"))))return;
  locked.current=true;setBusy(true);setNotice("");const g=generation.current;
  try{
   const {data,error}=capture?await anonymousSupabase.rpc("v4_growth_capture_referral",{p_code:code}):await anonymousSupabase.rpc("v4_growth_my_referral");
   if(error)throw Error(error.message);
   if(g!==generation.current)return;
   if(capture)setNotice(data===true?t("Referral recorded. Reward eligibility is not confirmed.","邀请归因已记录，尚未确认奖励资格。"):t("Referral not recorded: invalid, self-referral or already attributed.","未记录：无效、自邀或已有归因。"));
   else if(data&&/^[a-f0-9]{32}$/.test(data.code)&&data.website==="https://freegment.com/?ref="+data.code&&data.bot==="https://t.me/FgmtBot?start=ref_"+data.code)setResult(data as Referral);
   else throw Error("INVALID_REFERRAL_RESPONSE");
  }catch{if(g===generation.current)setNotice(t("Referral service unavailable or identity verification required.","推广服务暂不可用，或需重新验证身份。"))}finally{locked.current=false;setBusy(false)}
 }
 async function loadRewards(withdraw=false){
  if(locked.current||!w.isWalletVerified||!telegram)return;
  locked.current=true;setBusy(true);setNotice("");const g=generation.current,read=++rewardRead.current;
  try{
   if(withdraw){
    if(!rewards?.withdrawal_enabled||rewards.ton_frozen)return;
    const amount=parseNano(withdrawAmount);
    if(BigInt(amount)<BigInt(rewards.min_nano)||BigInt(amount)>BigInt(rewards.max_nano)||BigInt(amount)>BigInt(rewards.available_nano))throw Error("INVALID_AMOUNT");
    if(!window.confirm(t("Lock this reward amount for withdrawal review? This does not send a payment.","确认锁定本次奖励金额并申请提现审核？此操作不会发送链上付款。")))return;
    if(withdrawRequest.current?.amount!==amount)withdrawRequest.current={amount,id:crypto.randomUUID()};
    const {error}=await anonymousSupabase.rpc("v4_growth_request_withdrawal",{p_request:withdrawRequest.current.id,p_amount:amount});
    if(error)throw Error(error.message);
    if(g!==generation.current)return;
    withdrawRequest.current=null;setWithdrawAmount("");setNotice(t("Withdrawal request recorded. Awaiting review, not paid.","提现申请已记录，等待审核，尚未付款。"));
   }
   const {data,error}=await anonymousSupabase.rpc("v4_growth_my_rewards");
   if(error||!data||typeof data.available_nano!=="string")throw Error("REWARDS_UNAVAILABLE");
   if(g===generation.current&&read===rewardRead.current)setRewards(data as Rewards);
  }catch{if(g===generation.current){setRewards(null);setNotice(t("Unable to update rewards. Verify your identity and amount, then refresh.","奖励查询或申请未能确认。请核对身份及金额后刷新。"))}}finally{locked.current=false;setBusy(false)}
 }
 async function botReadAccess(enabled:boolean){
  if(locked.current||!w.isWalletVerified||!telegram)return;
  if(enabled&&!window.confirm(t("Allow your verified Telegram account to display reward amounts and recent records in the Bot for up to 15 minutes? Messages already sent cannot be recalled.","允许已验证的 Telegram 账号在 Bot 私聊中查看奖励金额和近期记录，最长15分钟？已发送的消息无法通过取消授权撤回。")))return;
  locked.current=true;setBusy(true);setBotAccessNotice("");const g=generation.current;
  try{
   const {data,error}=await anonymousSupabase.rpc("v4_growth_bot_read_access",{p_enabled:enabled});
   if(error||data?.enabled!==enabled)throw Error("BOT_ACCESS_UNCONFIRMED");
   if(g!==generation.current)return;
   setBotAccessNotice(enabled?t("Read access granted until ","只读授权有效至 ")+new Date(data.expires_at).toLocaleString(language==="zh"?"zh-CN":language)+t(". Open @FgmtBot and send /rewards.","。打开 @FgmtBot 发送 /rewards。"):t("Bot read access revoked. Previously sent messages remain.","Bot 只读授权已取消，已发送消息仍保留。"));
  }catch{if(g===generation.current)setBotAccessNotice(t("Unable to confirm access change. Please retry.","未能确认授权变更，请重试。"))}finally{locked.current=false;setBusy(false)}
 }
 async function copy(value:string){try{await navigator.clipboard.writeText(value);setNotice(t("Copied.","已复制。"))}catch{setNotice(t("Copy manually.","请手动复制。"))}}
 return <section className="mx-auto max-w-3xl space-y-4">
  <h1 className="text-2xl font-semibold">{t("Invite & Earn","邀请推广")}</h1>
  <p className="text-zinc-400 text-sm">{t("Referral attribution and recorded rewards. Eligibility depends on active campaigns and review.","邀请归因及已记录奖励。奖励资格以有效活动和审核结果为准。")}</p>
  <div className="rounded-xl border border-white/10 p-4 space-y-3">
   <p>{t("Verify your TON wallet and Telegram account using the header controls.","请使用页顶按钮完成 TON 钱包与 Telegram 身份验证。")}</p>
   <p>{t("Wallet verification","钱包验证")}：{w.isWalletVerified?t("Verified","已验证"):t("Required","待验证")} · Telegram：{telegram?t("Verified","已验证"):t("Required","待验证")}</p>
   {code&&<div className="space-y-2"><p>{valid?t("Invitation detected. Confirm after identity verification.","已检测到邀请，请验证身份后确认。"):t("Invalid referral code.","无效推广码。")}</p><button className={btn} disabled={!valid||busy||!telegram||!w.isWalletVerified} onClick={()=>void act(true)}>{t("Confirm invitation","确认邀请")}</button></div>}
   <button className={btn} disabled={busy||!telegram||!w.isWalletVerified} onClick={()=>void act(false)}>{t("Get my referral links","获取我的推广链接")}</button>
   {result&&w.isWalletVerified&&telegram&&<div className="space-y-2 border-t border-white/10 pt-3"><p>{t("Recorded referrals","已记录归因")}：{result.captured_invites}</p>{[result.website,result.bot].map(url=><div key={url} className="space-y-1"><p dir="ltr" className="break-all text-sky-300">{url}</p><button className={btn} onClick={()=>void copy(url)}>{t("Copy link","复制链接")}</button></div>)}</div>}
   {notice&&<p role="status">{notice}</p>}
  </div>
  <section id="rewards" className="rounded-xl border border-white/10 p-4 space-y-3">
   <h2 className="text-xl font-semibold">{t("My Rewards","我的奖励")}</h2>
   <p className="text-sm text-zinc-400"><a className="text-sky-300" href="https://t.me/FgmtBot" target="_blank" rel="noopener noreferrer">@FgmtBot</a> · {t("Reward notification preferences: /rewardson or /rewardsoff in private chat when available.","奖励通知设置（服务开放后）：在 Bot 私聊发送 /rewardson 或 /rewardsoff。")}</p>
   {w.isWalletVerified&&telegram&&<div className="space-y-2"><p className="text-sm text-zinc-400">{t("Bot reward details require separate temporary read access. No withdrawal or payment permission is granted.","Bot 查询奖励详情需单独临时授权，不授予提现或付款权限。")}</p><div className="flex flex-wrap gap-2"><button className={btn} disabled={busy} onClick={()=>void botReadAccess(true)}>{t("Allow Bot read access (15 min)","授权 Bot 只读查询（15分钟）")}</button><button className={btn} disabled={busy} onClick={()=>void botReadAccess(false)}>{t("Revoke Bot read access","取消 Bot 查询授权")}</button></div>{botAccessNotice&&<p role="status" className="text-sm">{botAccessNotice}</p>}</div>}
   <button className={btn} disabled={busy||!telegram||!w.isWalletVerified} onClick={()=>void loadRewards()}>{t("Refresh rewards","刷新奖励")}</button>
   {rewards&&w.isWalletVerified&&telegram&&<>
    <div className="grid gap-2 sm:grid-cols-3">{[[t("Available TON rewards","可申请 TON 奖励"),rewards.available_nano],[t("Locked for review","提现锁定"),rewards.locked_nano],[t("Lifetime Ads rewards credited","累计已入账广告金"),rewards.ads_credited_nano]].map(([label,n])=><div key={label} className="rounded-lg bg-white/5 p-3"><p className="text-sm text-zinc-400">{label}</p><p className="text-xl">{formatNano(n)} TON</p></div>)}</div>
    <p className="text-sm text-zinc-400">{t("Ads rewards are non-transferable credit in your Ads account, not a withdrawable balance.","Ads 奖励为原广告账户不可转移广告金，不计入提现余额。")}</p>
    <div className="space-y-2 border-t border-white/10 pt-3">
     <h3 className="font-semibold">{t("Reward progress","奖励进度")}</h3>
     {!rewards.progress?<p className="text-sm text-zinc-400">{t("Reward progress is not available yet.","奖励进度暂不可用。")}</p>:<>
      <div className="grid gap-2 sm:grid-cols-2">{[[t("Ads awaiting review","待审核广告金"),rewards.progress.pending_ads_nano],[t("TON awaiting review","待审核 TON 奖励"),rewards.progress.pending_ton_nano],[t("Approved Ads awaiting credit","已审核待入账广告金"),rewards.progress.unposted_ads_nano],[t("Approved TON awaiting credit","已审核待入账 TON 奖励"),rewards.progress.unposted_ton_nano]].map(([label,n])=><div key={label} className="rounded-lg bg-white/5 p-3"><p className="text-sm text-zinc-400">{label}</p><p>{formatNano(n)} TON</p></div>)}</div>
      <p className="text-xs text-zinc-400">{t("Pending or approved-but-uncredited amounts are not spendable or withdrawable. No claim button is required after crediting.","待审核及待入账金额不可消费或提现，实际入账后无需手动领取。")}</p>
      {rewards.progress.items.length===0?<p className="text-sm text-zinc-400">{t("No uncredited reward records.","暂无未入账奖励记录。")}</p>:rewards.progress.items.map(c=><article key={c.id} className="rounded-lg border border-white/10 p-3 text-sm space-y-1"><strong className="break-words">{c.campaign_title}</strong><p>{c.reward_kind==="ton"?"TON":"Ads"} · {formatNano(c.amount_nano)} TON · {c.state==="pending"?t("Awaiting review","待审核"):c.state==="reviewed"?t("Approved, awaiting credit","已审核，等待入账"):t("Rejected","已拒绝")}</p><p className="text-xs text-zinc-400">{t("Business event","业务发生时间")}：{new Date(c.event_at).toLocaleString(language==="zh"?"zh-CN":language)}</p>{c.state==="pending"&&<p className="text-xs text-zinc-400">{t("Earliest review","最早审核时间")}：{new Date(c.review_after).toLocaleString(language==="zh"?"zh-CN":language)}</p>}</article>)}
     </>}
    </div>
    <p>{t("Withdrawal range","单笔提现范围")}：{formatNano(rewards.min_nano)} – {formatNano(rewards.max_nano)} TON · {t("Daily limit","每日次数上限")} {rewards.daily_limit}</p>
    {rewards.ton_frozen?<p role="status">{t("TON reward withdrawals are frozen. Your recorded reward balance remains unchanged.","TON 奖励提现已冻结，已记录奖励余额不变。")}</p>:!rewards.withdrawal_enabled?<p>{t("Withdrawal requests are disabled.","提现申请尚未开放。")}</p>:BigInt(rewards.available_nano)<BigInt(rewards.min_nano)?<p className="text-sm text-zinc-400">{t("Continue promoting to reach the minimum withdrawal amount.","继续推广，达到最低提现金额后即可申请。")}</p>:<div className="space-y-2"><label className="block">{t("Amount (TON)","申请金额（TON）")}<input className="block rounded-lg bg-[#11151e] border border-white/15 p-2" dir="ltr" inputMode="decimal" value={withdrawAmount} onChange={e=>setWithdrawAmount(e.target.value)}/></label><button className={btn} disabled={busy||!withdrawAmount||BigInt(rewards.available_nano)<BigInt(rewards.min_nano)} onClick={()=>void loadRewards(true)}>{t("Withdraw TON","申请 TON 提现")}</button></div>}
    <h3 className="font-semibold">{t("Reward history","奖励入账记录")}</h3>{rewards.credits.map(c=><p key={c.claim_id} className="text-sm">{c.kind==="ton"?"TON":"Ads"} · {formatNano(c.amount_nano)} TON · {new Date(c.credited_at).toLocaleString(language==="zh"?"zh-CN":language)}{c.reversed_nano&&c.reversed_nano!=="0"&&<> · {t("Reversed","已撤销")} {formatNano(c.reversed_nano)} TON</>}</p>)}
    <h3 className="font-semibold">{t("Withdrawal history","提现记录")}</h3>{rewards.withdrawals.map(c=><p key={c.id} className="text-sm">{formatNano(c.amount_nano)} TON · {c.state==="paid"?t("Payment verified","到账已核验"):c.state==="approved"?t("Approved, payment not confirmed","已审核，付款待核验"):c.state==="requested"?t("Awaiting review","待审核"):t("Rejected, unlocked","已拒绝，已解锁")} · {new Date(c.created_at).toLocaleString(language==="zh"?"zh-CN":language)}</p>)}
   </>}
  </section>
 </section>
}
