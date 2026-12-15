import {businessLabel,rememberCopy,renderStoredCopy,renderCampaignNotice} from "../lib/public-business-copy";
import {useEffect,useRef,useState} from "react";
import {Address,beginCell} from "@ton/core";
import {useTonConnectUI} from "@tonconnect/ui-react";
import {useLanguage} from "../lib/useLanguage";
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";
import {cpcBudgetInput,cpcAuthorizationMatches} from "../lib/ads-cpc-feedback";
import {adsErrorFeedback} from "../lib/wallet-feedback";
import {adLanguages,adsCall,ton,nano,saveCsv,type Account,type FixedAds,type CpcSettings} from "../lib/ads";
import type {Language} from "../lib/language-context";
import {adsText} from "../lib/ads-copy";
import {AdMedia} from "../components/AdMedia";
import {adMediaUrl} from "../lib/ads-media";
import {isDepositCredited,shouldPollDeposit,waitForDepositWalletReply} from "../lib/ads-deposit-feedback";
const MEDIA_POLICY_VERSION="ads-media-2026-12-10-v1";
const mediaPolicy={"en":"Illegal content, child sexual abuse material, pornography, fraud, phishing, malware and infringement are prohibited. Serious violations may result in temporary or permanent Ads account suspension; frozen advertising credit cannot be spent or transferred. This does not seize on-chain wallet assets. Appeals and treatment of credit are subject to applicable law.","zh":"禁止违法内容、儿童性虐待材料、色情、诈骗、钓鱼、恶意软件及侵权内容。严重违规可能导致广告账户临时或永久封禁；冻结期间广告余额不得消费或转移，不涉及链上钱包资产的没收。申诉及余额处置依据适用法律。","zh-TW":"禁止違法內容、兒童性虐待材料、色情、詐騙、釣魚、惡意軟體及侵權內容。嚴重違規可能導致廣告帳戶暫時或永久停權；凍結期間廣告餘額不得消費或轉移，不涉及沒收鏈上錢包資產。申訴及餘額處置依適用法律。","ru":"Запрещены незаконные материалы, материалы сексуального насилия над детьми, порнография, мошенничество, фишинг, вредоносное ПО и нарушения прав. Серьёзные нарушения могут привести к временной или постоянной блокировке рекламного аккаунта; замороженный рекламный баланс нельзя тратить или переводить. Активы кошелька в блокчейне не конфискуются. Обжалование и распоряжение балансом регулируются применимым законом.","ja":"違法コンテンツ、児童性的虐待資料、ポルノ、詐欺、フィッシング、マルウェア、権利侵害は禁止です。重大な違反は広告アカウントの一時停止または永久停止につながる場合があります。凍結中の広告残高は利用・移転できません。オンチェーン資産を没収するものではありません。異議申立てと残高の処理は適用法に従います。","fr":"Les contenus illégaux, les contenus d’abus sexuels sur mineurs, la pornographie, la fraude, l’hameçonnage, les logiciels malveillants et les atteintes aux droits sont interdits. Une violation grave peut entraîner une suspension temporaire ou permanente du compte publicitaire ; le solde publicitaire gelé ne peut être dépensé ni transféré. Les actifs du portefeuille sur la blockchain ne sont pas confisqués. Les recours et le traitement du solde relèvent du droit applicable.","es":"Se prohíben los contenidos ilegales, el material de abuso sexual infantil, la pornografía, el fraude, el phishing, el malware y las infracciones de derechos. Las infracciones graves pueden provocar la suspensión temporal o permanente de la cuenta publicitaria; el saldo publicitario congelado no puede gastarse ni transferirse. No se confiscan activos de la cartera en cadena. Las apelaciones y el tratamiento del saldo se rigen por la ley aplicable.","ar":"يحظر المحتوى غير القانوني ومواد الاعتداء الجنسي على الأطفال والإباحية والاحتيال والتصيد والبرمجيات الضارة وانتهاك الحقوق. قد تؤدي المخالفات الجسيمة إلى تعليق حساب الإعلانات مؤقتًا أو دائمًا؛ لا يجوز إنفاق الرصيد الإعلاني المجمد أو تحويله. لا تُصادر أصول المحفظة على سلسلة الكتل. تخضع الطعون ومعالجة الرصيد للقانون المعمول به."};
const mediaPolicyLabel={"en":"I have read and agree to the media policy","zh":"我已阅读并同意素材发布及处罚规则","zh-TW":"我已閱讀並同意素材發布及處罰規則","ru":"Я прочитал и принимаю правила размещения материалов","ja":"素材掲載規則と処分に同意します","fr":"J’ai lu et j’accepte les règles de publication","es":"He leído y acepto las reglas de publicación","ar":"قرأت قواعد نشر المواد وأوافق عليها"};
const copy={
 en:["Ads Manager","Verify wallet","Paid balance","Gift balance","Coupon balance","Create campaign","Title","Description","HTTPS destination","Target languages","Pricing","Placement","Submit for review","My campaigns","Statistics (last 31 days)","Refresh","Export CSV","Payment and transfers not yet open. Approval does not start paid delivery.","No statistics collected yet","Pause","Ledger","All"],
 zh:["广告管理","验证钱包","充值余额","赠送余额","优惠券余额","创建广告","标题","简介","HTTPS 推广链接","目标语言","收费模式","广告位","提交审核","我的广告","统计（最近31天）","刷新","导出 CSV","充值、余额转移与商业计费尚未开放。审核通过不代表正式投放。","尚无统计数据","暂停","消费账本","全部"],
 "zh-TW":["廣告管理","驗證錢包","儲值餘額","贈送餘額","優惠券餘額","建立廣告","標題","簡介","HTTPS 推廣連結","目標語言","收費模式","廣告位","送交審核","我的廣告","統計（最近31天）","重新整理","匯出 CSV","儲值、轉移與商業計費尚未開放。審核通過不代表正式投放。","尚無統計資料","暫停","帳本","全部"],
 ru:["Реклама","Подтвердить кошелёк","Пополненный баланс","Подарочный баланс","Купоны","Создать объявление","Заголовок","Описание","HTTPS-ссылка","Языки","Оплата","Место","На проверку","Мои объявления","Статистика за 31 день","Обновить","Экспорт CSV","Пополнение, переводы и платный показ пока закрыты. Одобрение не запускает показ.","Нет статистики","Пауза","История","Все"],
 ja:["広告管理","ウォレット認証","入金残高","付与残高","クーポン","広告作成","タイトル","説明","HTTPS リンク","対象言語","料金方式","掲載枠","審査に提出","広告一覧","過去31日の統計","更新","CSV出力","入金・移転・有料配信は未開始です。承認は配信開始ではありません。","統計なし","停止","履歴","すべて"],
 fr:["Gestion des annonces","Vérifier le portefeuille","Solde rechargé","Solde offert","Coupons","Créer une annonce","Titre","Description","Lien HTTPS","Langues cibles","Tarification","Emplacement","Soumettre","Mes annonces","Statistiques sur 31 jours","Actualiser","Export CSV","Recharges, transferts et diffusion payante non ouverts. L'approbation ne lance pas la diffusion.","Aucune statistique","Pause","Historique","Tout"],
 es:["Gestión de anuncios","Verificar cartera","Saldo recargado","Saldo regalado","Cupones","Crear anuncio","Título","Descripción","Enlace HTTPS","Idiomas objetivo","Tarifa","Ubicación","Enviar a revisión","Mis anuncios","Estadísticas de 31 días","Actualizar","Exportar CSV","Recargas, transferencias y difusión de pago aún cerradas. Aprobar no inicia la difusión.","Sin estadísticas","Pausar","Historial","Todo"],
 ar:["إدارة الإعلانات","تحقق من المحفظة","الرصيد المدفوع","رصيد الهدايا","القسائم","إنشاء إعلان","العنوان","الوصف","رابط HTTPS","اللغات المستهدفة","التسعير","الموضع","إرسال للمراجعة","إعلاناتي","إحصاءات آخر 31 يوماً","تحديث","تصدير CSV","الشحن والتحويل والعرض المدفوع غير متاحة بعد. الموافقة لا تبدأ العرض.","لا توجد إحصاءات","إيقاف","السجل","الكل"]
} satisfies Record<Language,string[]>;
type DepositRow={id:string;amount_nano:string;created_at:string;expires_at:string;paid_at:string|null;tx_hash:string|null};
type DepositQuote={id:string;treasury:string;amount_nano:string;valid_until:number;payload:string};
type TransferDraft={request_id:string;to:string;amount_nano:string;expires:number;text:string};
const field="w-full rounded-lg border border-white/15 bg-[#151923] p-2 text-sm";
export function AdsPage(){
 const {language,t}=useLanguage(),l=copy[language],w=useVerifiedTonWallet();
 const [tonConnectUI]=useTonConnectUI();
 const [data,setData]=useState<{wallet:string;account:Account;imageUploadEnabled?:boolean;curatedMediaEnabled?:boolean;fixed?:FixedAds;transferEnabled?:boolean;depositEnabled?:boolean;depositPilot?:boolean;deposits?:DepositRow[];cpc?:CpcSettings|null}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[rev,setRev]=useState(0);
 const [title,setTitle]=useState(""),[description,setDescription]=useState(""),[url,setUrl]=useState(""),[langs,setLangs]=useState<Language[]>([language]),[filter,setFilter]=useState("all"),[device,setDevice]=useState("all"),[campaign,setCampaign]=useState("all");
 const [imagePng,setImagePng]=useState<string|null>(null),[imageBusy,setImageBusy]=useState(false);
 const [mediaConsent,setMediaConsent]=useState(false);
 const [mediaId,setMediaId]=useState(""),[library,setLibrary]=useState<{id:string;title:string}[]>([]);
 const previewGeneration=useRef(0);
 const [previewError,setPreviewError]=useState("");
 async function chooseCurated(id:string){
  const generation=++previewGeneration.current;setMediaId(id);setImagePng(null);setPreviewError("");
  if(!id||!identity){setImageBusy(false);return;}
  setImageBusy(true);setError("");
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{const r=await Promise.race([adsCall<{media:string}>({action:"curated-preview",wallet:identity,id}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error(t("Preview timed out. Retry or select another asset.","素材预览超时，请重试或选择其他素材。"))),12000)})]);if(!adMediaUrl(r.media))throw Error(t("Invalid preview response.","素材预览响应无效。"));if(previewGeneration.current===generation)setImagePng(r.media)}
  catch(e){if(previewGeneration.current===generation)setPreviewError(e instanceof Error?e.message:t("Media unavailable","素材暂不可用"))}
  finally{clearTimeout(timer);if(previewGeneration.current===generation)setImageBusy(false)}
 }
 const identity=w.isWalletVerified?w.walletVerification?.address:null;
 useEffect(()=>{previewGeneration.current++;setMediaConsent(false);setImagePng(null);setMediaId("");setLibrary([]);setImageBusy(false);setPreviewError("")},[identity]);
 useEffect(()=>{let active=true;if(identity&&data?.wallet===identity&&data.curatedMediaEnabled)void adsCall<{available:boolean;rows:{id:string;title:string}[]}>({action:"curated-list",wallet:identity}).then(r=>{if(active)setLibrary(r.rows)}).catch(()=>{if(active)setLibrary([])});else setLibrary([]);return()=>{active=false}},[identity,data?.wallet,data?.curatedMediaEnabled,rev]);
 useEffect(()=>{
  let active=true,timer:number|undefined,running=false,continuePolling=false;
  setData(previous=>previous?.wallet===identity?previous:null);
  async function refresh(){
   if(!active||!identity||running)return;running=true;
   try{
    const r=await adsCall<{wallet:string;account:Account;imageUploadEnabled?:boolean;curatedMediaEnabled?:boolean;fixed?:FixedAds;transferEnabled?:boolean;depositEnabled?:boolean;depositPilot?:boolean;deposits?:DepositRow[];cpc?:CpcSettings|null}>({action:"snapshot",wallet:identity});
    if(!active)return;
    setData(r);continuePolling=(r.deposits??[]).some(d=>shouldPollDeposit(d));
   }catch(e){if(active)setError(String(e instanceof Error?e.message:e))}
   finally{running=false;if(active&&continuePolling)timer=window.setTimeout(()=>void refresh(),5000)}
  }
  const focus=()=>{if(timer!==undefined)window.clearTimeout(timer);void refresh()};
  if(identity)void refresh();
  window.addEventListener("focus",focus);
  return()=>{active=false;if(timer!==undefined)window.clearTimeout(timer);window.removeEventListener("focus",focus)};
 },[identity,rev]);
 const account=identity&&data?.wallet===identity?data.account:null;
 const fixed=account?data?.fixed:undefined;
 const cpc=account?data?.cpc:null;
 const [cpcCampaign,setCpcCampaign]=useState(""),[daily,setDaily]=useState(""),[budget,setBudget]=useState(""),[guestCpc,setGuestCpc]=useState(false);
 const [cpcFeedback,setCpcFeedback]=useState<{kind:"pending"|"success"|"error"|"uncertain";text:string}|null>(null);
 const cpcLock=useRef(false),cpcGeneration=useRef(0);
 useEffect(()=>{++cpcGeneration.current;setCpcFeedback(null);return()=>{++cpcGeneration.current}},[identity,cpcCampaign]);
 const cpcDraft=cpc?.campaigns.find(c=>c.id===cpcCampaign);
 const cpcDesktop=cpcDraft?.desktop_nano??cpc?.rates.desktop_nano??"0",cpcMobile=cpcDraft?.mobile_nano??cpc?.rates.mobile_nano??"0";
 async function authorizeCpc(enabled:boolean){
  if(!identity||!account||!cpc||!cpcDraft||busy||cpcLock.current)return;
  cpcLock.current=true;setBusy(true);setError("");setCpcFeedback(null);
  const generation=cpcGeneration.current,owner=identity;
  const feedback=(kind:"pending"|"success"|"error"|"uncertain",text:string)=>{if(cpcGeneration.current===generation)setCpcFeedback({kind,text})};
  let submitted=false;
  try{
   const dailyNano=enabled?nano(cpcBudgetInput(daily)):"0",totalNano=enabled?nano(cpcBudgetInput(budget)):"0";
   const guest=enabled&&cpc.guestEnabled===true&&guestCpc;
   if(enabled&&(BigInt(totalNano)<BigInt(dailyNano)||BigInt(totalNano)<BigInt(cpcDraft.spent_nano)))throw Error("Invalid total budget");
   if(!window.confirm(enabled?t("Authorize CPC spend up to total budget ","授权 CPC 扣费，总预算上限 ")+ton(totalNano)+" TON · "+t("Desktop","桌面端")+" "+ton(cpcDesktop)+" TON · "+t("Mobile","手机端")+" "+ton(cpcMobile)+" TON / "+t("validated click","有效点击")+(guest?t(" · Includes verified guest clicks"," · 包含经核验的匿名点击"):""):t("Stop CPC delivery?","停止 CPC 投放？"))){feedback("error",rememberCopy("Cancelled. No changes were submitted.","已取消，未提交任何修改。"));return;}
   if(enabled){setDaily(ton(dailyNano));setBudget(ton(totalNano))}
   feedback("pending",rememberCopy("Saving CPC authorization…","正在保存 CPC 投放授权…"));
   submitted=true;
   await adsCall({action:"cpc-budget",wallet:owner,id:cpcDraft.id,enabled,daily_nano:dailyNano,total_nano:totalNano,desktop_nano:cpcDesktop,mobile_nano:cpcMobile,anonymous_cpc:guest,confirmation:"AUTHORIZE CPC"});
   const r=await adsCall<NonNullable<typeof data>>({action:"snapshot",wallet:owner});
   if(cpcGeneration.current!==generation)return;
   if(r.wallet!==owner||!cpcAuthorizationMatches(r.cpc?.campaigns.find(c=>c.id===cpcDraft.id),{id:cpcDraft.id,enabled,guest,daily:dailyNano,total:totalNano,desktop:cpcDesktop,mobile:cpcMobile})){
    feedback("uncertain",rememberCopy("Authorization result not confirmed. Refresh before submitting again.","授权结果尚未确认，请先刷新核对，不要重复提交。"));return;
   }
   setData(r);
   feedback("success",enabled?rememberCopy("CPC authorization saved and verified. Delivery requires available budget and eligible traffic.","CPC 授权成功，已核实保存。预算充足且符合投放条件时展示广告。"):rememberCopy("CPC delivery stopped and verified.","已停止 CPC 投放并核实保存。"));
  }catch(e){
   if(submitted){
    feedback("uncertain",rememberCopy("Request not confirmed. Refresh and check the saved authorization before retrying.","请求结果尚未确认，请先刷新并核对授权状态，不要重复提交。"));setRev(x=>x+1);
   }else feedback("error","request-error:"+(e instanceof Error?e.message:"Invalid TON amount"));
  }finally{cpcLock.current=false;setBusy(false)}
 }
 const depositEnabled=account&&data?.depositEnabled===true;
 const depositPilot=account&&data?.depositPilot===true;
 const deposits=account?data?.deposits??[]:[];
 const [depositAmount,setDepositAmount]=useState(""),[depositNotice,setDepositNotice]=useState("");
 const activeDeposit=deposits.some(d=>!d.tx_hash&&Date.parse(d.expires_at)>Date.now());
 const [preparedDeposit,setPreparedDeposit]=useState<{owner:string;quote:DepositQuote}|null>(null);
 const depositLock=useRef(false),attemptedDeposits=useRef(new Set<string>());
 const [feedbackId,setFeedbackId]=useState<string|null>(null);
 const feedbackGeneration=useRef(0);
 useEffect(()=>{++feedbackGeneration.current;setPreparedDeposit(null);setDepositNotice("");setFeedbackId(null);setError("");return()=>{++feedbackGeneration.current}},[identity]);
 const creditedFeedback=deposits.find(d=>d.id===feedbackId&&isDepositCredited(d));
 function checkDeposit(id:string){
  setFeedbackId(id);setDepositNotice(rememberCopy("Checking the original order. Do not pay again.","正在查询原充值订单，请勿重复付款。"));setRev(x=>x+1);
 }
 function checkedDeposit(q:DepositQuote,owner:string,amount:string){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(q.id)||q.amount_nano!==amount||
   !Number.isSafeInteger(q.valid_until)||q.valid_until<=Math.floor(Date.now()/1000)+30||
   tonConnectUI.wallet?.account.address!==owner||tonConnectUI.wallet?.account.chain!=="-239")throw Error(t("Payment quote expired or wallet changed","付款订单已过期或钱包已变更"));
  const target=Address.parseRaw(q.treasury);
  if(target.workChain!==0||target.toRawString()===owner)throw Error("Invalid treasury");
  const payload=beginCell().storeUint(0,32).storeStringTail("v4-ads-deposit:"+q.id).endCell().toBoc().toString("base64");
  if(q.payload!==payload)throw Error("Invalid deposit memo");
  return {network:"-239" as const,from:owner,validUntil:q.valid_until,messages:[{address:target.toString({bounceable:false,testOnly:false,urlSafe:true}),amount:q.amount_nano,payload:q.payload}]};
 }
 async function deposit(){
  if(!identity||!account||!depositEnabled||busy||activeDeposit||account.frozen||depositLock.current)return;
  depositLock.current=true;setBusy(true);setError("");setDepositNotice("");setPreparedDeposit(null);
  try{
   const amount=nano(depositPilot?"0.1":depositAmount);
   if(BigInt(amount)<100000000n)throw Error(t("Minimum deposit: 0.1 TON","最低充值：0.1 TON"));
   if(!window.confirm(t("Prepaid advertising credit is nonrefundable and cannot be withdrawn. Deposit ","广告费预存后不退款、不可提现。确认充值 ")+ton(amount)+" TON?"))return;
   const quote=await adsCall<DepositQuote>({action:"deposit-prepare",wallet:identity,request_id:crypto.randomUUID(),amount_nano:amount,confirmation:"NONREFUNDABLE"});
   checkedDeposit(quote,identity,amount);
   setPreparedDeposit({owner:identity,quote});
   setDepositNotice(rememberCopy("Order ready. Click Open wallet to pay.","订单已准备好，请点击打开钱包付款。")+" "+quote.id);
  }catch(e){setDepositNotice("payment:prepare")}
  finally{depositLock.current=false;setBusy(false);setRev(x=>x+1)}
 }
 async function resumeDeposit(d:DepositRow){
  if(!identity||!account||busy||depositLock.current||account.frozen||d.tx_hash||Date.parse(d.expires_at)<=Date.now())return;
  const key="ads-deposit-payment-attempt:"+d.id;
  if(attemptedDeposits.current.has(d.id)||localStorage.getItem(key)){setDepositNotice(rememberCopy("A previous wallet request may have been sent. Check your wallet; do not pay again.","此前钱包付款请求可能已发出，请核对钱包，不要重复付款。"));return}
  if(!window.confirm(t("Continue only if this order has never been sent to the wallet or paid. Do not pay twice.","仅在此订单从未发起钱包付款且未付款时继续，请勿重复付款。")))return;
  depositLock.current=true;setBusy(true);setPreparedDeposit(null);setDepositNotice("");
  try{
   const quote=await adsCall<DepositQuote>({action:"deposit-resume",wallet:identity,id:d.id,confirmation:"NOT_SENT"});
   if(quote.id!==d.id)throw Error("Order identity changed");
   checkedDeposit(quote,identity,d.amount_nano);
   setPreparedDeposit({owner:identity,quote});
   setDepositNotice(rememberCopy("Original order ready. Click Open wallet to pay.","原订单已准备好，请点击打开钱包付款。")+" "+quote.id);
  }catch(e){setDepositNotice("payment:unconfirmed")}
  finally{depositLock.current=false;setBusy(false)}
 }
 // No network or asynchronous preparation before the SDK call: keep browser user activation.
 async function launchDeposit(){
  const draft=preparedDeposit;
  if(!identity||!draft||draft.owner!==identity||!account||account.frozen||busy||depositLock.current)return;
  const q=draft.quote,key="ads-deposit-payment-attempt:"+q.id,generation=feedbackGeneration.current;
  depositLock.current=true;setError("");
  try{
   if(deposits.some(d=>d.id===q.id&&isDepositCredited(d)))throw Error(t("Order already credited","订单已经入账"));
   const tx=checkedDeposit(q,identity,q.amount_nano);
   if(attemptedDeposits.current.has(q.id)||localStorage.getItem(key))throw Error(t("Previous wallet request may have been sent. Do not pay again.","此前钱包请求可能已发出，请勿重复付款。"));
   localStorage.setItem(key,JSON.stringify({state:"requested",validUntil:tx.validUntil}));
   attemptedDeposits.current.add(q.id);setPreparedDeposit(null);setFeedbackId(q.id);
   setDepositNotice(rememberCopy("Wallet request sent. Confirm in your wallet; this page checks the original order automatically.","已发起钱包付款请求，请在钱包确认。网页将自动查询原订单到账状态，请勿重复付款。"));
   // No SDK blocking modal; no global busy flag while waiting for the wallet.
   // The send itself is still invoked within the user's click handler.
   const request=tonConnectUI.sendTransaction(tx,{modals:[],notifications:[],skipRedirectToWallet:"never"});
   setRev(x=>x+1);
   void waitForDepositWalletReply(request).then(outcome=>{
    if(outcome==="submitted"){
     try{localStorage.setItem(key,JSON.stringify({state:"submitted",validUntil:tx.validUntil}))}catch{/* retain in-memory attempt */}
    }
    if(generation!==feedbackGeneration.current)return;
    // Do not remove the attempt marker: even an explicit refusal must not
    // create another pilot intent. No wallet result can mark funds credited.
    setDepositNotice(outcome==="submitted"?rememberCopy("Wallet submitted payment. Verifying on-chain; do not pay again.","钱包已提交付款，正在链上核验，请勿重复付款。"):outcome==="rejected"?rememberCopy("Wallet declined. Check the original order before taking further action.","钱包返回拒绝，请先核对原订单状态，勿重复付款。"):rememberCopy("Wallet response not received yet. If you paid, no action is needed; the original order is being checked.","钱包回执尚未返回。如已付款，无需再次操作，系统正在查询原订单。"));
    setRev(x=>x+1);
   }).catch(()=>{if(generation===feedbackGeneration.current){setDepositNotice(rememberCopy("Wallet response uncertain. Check the original order; do not pay again.","钱包回执未确认，请查询原订单，勿重复付款。"));setRev(x=>x+1)}});
  }catch(e){
   setPreparedDeposit(null);setDepositNotice("payment:unconfirmed");
   setRev(x=>x+1);
  }finally{depositLock.current=false}
 }
 const transferEnabled=account&&data?.transferEnabled===true;
 const [to,setTo]=useState(""),[transferAmount,setTransferAmount]=useState("");
 const [signed,setSigned]=useState<{owner:string;draft:TransferDraft;proof:unknown;stateInit:string}|null>(null);
 const [transferNotice,setTransferNotice]=useState("");
 const [transferDraft,setTransferDraft]=useState<{owner:string;draft:TransferDraft}|null>(null);
 const transferLock=useRef(false);
 const transferAbort=useRef<AbortController|null>(null);
 const [unresolvedTransfer,setUnresolvedTransfer]=useState<{owner:string;draft:TransferDraft}|null>(null);
 useEffect(()=>{transferAbort.current?.abort();setTransferDraft(null);setTransferNotice("")},[identity]);
 useEffect(()=>()=>transferAbort.current?.abort(),[]);

 async function prepareTransfer(){
  if(!identity||!account||!transferEnabled||busy||account.frozen||signed||unresolvedTransfer||transferLock.current)return;
  transferLock.current=true;setBusy(true);setError("");setTransferNotice("");setTransferDraft(null);
  try{
   const amount=nano(transferAmount),recipient=Address.parse(to.trim()).toRawString().toLowerCase();
   if(recipient===identity||BigInt(amount)>BigInt(account.paid_nano))throw Error(t("Invalid recipient or insufficient balance","接收地址无效或充值余额不足"));
   const draft=await adsCall<TransferDraft>({action:"transfer-prepare",wallet:identity,request_id:crypto.randomUUID(),to:recipient,amount_nano:amount});
   if(draft.to!==recipient||draft.amount_nano!==amount||!Number.isSafeInteger(draft.expires)||draft.expires<=Math.floor(Date.now()/1000)||typeof draft.text!=="string")throw Error("Transfer quote mismatch");
   setTransferDraft({owner:identity,draft});setTransferNotice(rememberCopy("Transfer ready. Check the recipient and click Sign in wallet.","转移已准备好，请核对接收地址并点击钱包签名。"));
  }catch(e){setTransferNotice("transfer:unconfirmed")}
  finally{transferLock.current=false;setBusy(false)}
 }
 async function submitTransfer(){
  if(!identity||!account||!transferEnabled||busy||account.frozen||transferLock.current)return;
  transferLock.current=true;setBusy(true);setError("");setTransferNotice("");
  try{
   let entry=signed;
   if(entry&&entry.owner!==identity)throw Error("Wallet changed");
   if(!entry){
    if(!transferDraft||transferDraft.owner!==identity)throw Error(t("Prepare transfer first","请先准备余额转移"));
    const {draft}=transferDraft;
    const stateInit=tonConnectUI.wallet?.account.walletStateInit;
    if(!stateInit||tonConnectUI.wallet?.account.address!==identity||tonConnectUI.wallet?.account.chain!=="-239"||draft.expires<=Math.floor(Date.now()/1000)+10)throw Error(t("Wallet changed or signature window expired","钱包已变更或签名窗口已过期"));
    // Keep the request ID even if the wallet never returns its bridge response.
    // UI 5.0.1 signData options do not expose AbortSignal. Abort only the local wait;
    // an abandoned wallet promise cannot reach transfer-commit through this code.
    const controller=new AbortController();
    transferAbort.current=controller;
    setUnresolvedTransfer({owner:identity,draft});
    setTransferDraft(null);
    const timeout=Math.max(1,Math.min(90000,draft.expires*1000-Date.now()-5000));
    const timer=window.setTimeout(()=>controller.abort(),timeout);
    let proof:unknown;
    try{
     const request=tonConnectUI.signData({type:"text",text:draft.text,network:"-239",from:identity},{modals:[],notifications:[],skipRedirectToWallet:"never"});
     proof=await Promise.race([request,new Promise<never>((_,reject)=>{
      if(controller.signal.aborted)reject(Error("Signature response timeout"));
      else controller.signal.addEventListener("abort",()=>reject(Error("Signature response timeout or cancelled")),{once:true});
     })]);
     if(controller.signal.aborted)throw Error("Signature request cancelled");
     if(!proof||typeof proof!=="object"||!("signature" in proof)||typeof proof.signature!=="string"||!proof.signature)throw Error("Wallet signature response missing");
    }finally{window.clearTimeout(timer);if(transferAbort.current===controller)transferAbort.current=null;}
    entry={owner:identity,draft,proof,stateInit};setSigned(entry);
    if(tonConnectUI.wallet?.account.address!==identity||tonConnectUI.wallet?.account.chain!=="-239")throw Error("Wallet changed; signed request retained");
   }
   const {draft,proof,stateInit}=entry;
   await adsCall({action:"transfer-commit",wallet:identity,request_id:draft.request_id,to:draft.to,amount_nano:draft.amount_nano,expires:draft.expires,proof,state_init:stateInit});
   setSigned(null);setUnresolvedTransfer(null);setTransferDraft(null);setTo("");setTransferAmount("");setTransferNotice(rememberCopy("Transfer recorded.","余额已转移。"));setRev(x=>x+1);
  }catch(e){setTransferNotice("transfer:unconfirmed")}
  finally{transferLock.current=false;setBusy(false)}
 }
 async function checkTransfer(){
  const pendingTransfer=signed??unresolvedTransfer;
  if(!identity||!pendingTransfer||pendingTransfer.owner!==identity||busy||transferLock.current)return;
  transferLock.current=true;setBusy(true);setError("");
  try{
   const r=await adsCall<{completed:boolean}>({action:"transfer-status",wallet:identity,request_id:pendingTransfer.draft.request_id});
   if(r.completed){setSigned(null);setUnresolvedTransfer(null);setTo("");setTransferAmount("");setTransferNotice(rememberCopy("Transfer recorded.","余额已转移。"))}
   else if(!signed){
    // No commit was initiated without a signature. The abandoned response cannot commit.
    setUnresolvedTransfer(null);
    setTransferNotice(rememberCopy("No recorded transfer or usable signature. Close the old request in the wallet and reconnect before preparing again.","未查到转移记录，也未收到可用签名。请关闭钱包中的旧请求，重新连接钱包后再准备转移。"));
   }else if(pendingTransfer.draft.expires<=Math.floor(Date.now()/1000)){
    // An expired signature is no longer usable. Do not create a new financial intent
    // if its previous commit response was uncertain.
    setTransferNotice(rememberCopy("Signature expired; status not recorded. Contact support with the request ID before starting another transfer.","签名已过期且未查到记录。请保留请求编号并联系支持，不要发起新的转移。"));
   }else setTransferNotice(rememberCopy("No recorded transfer. Retry only the same signed request.","未查到转移记录，仅可重试同一签名请求。"));
   setRev(x=>x+1);
  }catch(e){setTransferNotice("transfer:unconfirmed")}finally{transferLock.current=false;setBusy(false)}
 }
 const [campaignNotice,setCampaignNotice]=useState("");
 const campaignLock=useRef(false);
 const act=async(b:Record<string,unknown>)=>{if(!identity||busy||campaignLock.current)return;campaignLock.current=true;setBusy(true);setError("");setCampaignNotice("");try{const result=await adsCall<{id?:string;status?:string}>({...b,wallet:identity});if(b.action==="penalty-appeal"){setCampaignNotice(rememberCopy("Account appeal submitted.","封禁申诉已提交。"))}if(b.action==="submit"){setCampaignNotice(rememberCopy("Application saved. Status: ","广告已提交。审核状态：")+(result.status??"pending")+" · "+(result.id??""));setTitle("");setDescription("");setUrl("");setImagePng(null);setMediaId("");setMediaConsent(false)}setRev(x=>x+1)}catch(e){setError(e instanceof Error?e.message:"Request failed");if(b.action==="submit"){setCampaignNotice(rememberCopy("Submission outcome unconfirmed. Check My campaigns before retrying.","提交结果未确认，请先查看我的广告，不要重复提交。"));setRev(x=>x+1)}}finally{campaignLock.current=false;setBusy(false)}};
 const stats=account?.stats.filter(s=>(filter==="all"||s.language===filter)&&(device==="all"||s.device===device)&&(campaign==="all"||s.campaign_id===campaign))??[];
 return <div className="space-y-5"><h1 className="text-3xl font-semibold">{l[0]}</h1><p className="rounded-lg border border-white/10 p-3 text-sm text-zinc-400">{transferEnabled||depositEnabled||cpc?.rates.enabled?t("Only enabled controls are available. Review alone does not start paid delivery.","仅下方已启用的功能可用，审核通过不代表开始付费投放。"):l[17]}</p>
 {!identity?<button disabled={w.connecting||w.verifying} className="rounded-lg bg-sky-800 px-4 py-2" onClick={()=>void w.connectAndVerifyWallet()}>{l[1]}</button>:<div className="flex flex-wrap items-center gap-3"><span className="break-all text-xs text-zinc-400">{identity}</span><button className="rounded border px-3 py-2 text-sm" onClick={()=>setRev(x=>x+1)}>{l[15]}</button><button className="rounded border px-3 py-2 text-sm" onClick={()=>void w.connectAndVerifyWallet(true)}>{l[1]}</button></div>}
 {error&&<p role="alert" className="text-red-300">{adsErrorFeedback(error,language)}</p>}
 {account&&<>{account.frozen&&<section className="space-y-2 rounded-xl border border-red-400/40 p-4" role="status"><h2 className="font-semibold text-red-300">{t("Advertising account suspended","广告账户已封禁")}</h2><p>{t("Advertising credit cannot be spent or transferred during suspension. Your on-chain assets are unaffected.","封禁期间广告余额不可消费或转移，不影响链上钱包资产。")}</p>{account.penalty?.active&&<><p>{account.penalty.active.reason}</p><p>{account.penalty.active.expires_at?t("Scheduled expiry: ","计划解除时间：")+new Date(account.penalty.active.expires_at).toLocaleString():t("Indefinite suspension","永久封禁")}</p>{account.penalty.active.appeal_state?<p>{t("Appeal status: ","申诉状态：")}{businessLabel("appeal",account.penalty.active.appeal_state,t)}{account.penalty.active.decision_reason&&" · "+account.penalty.active.decision_reason}</p>:<button disabled={busy} className="rounded border px-3 py-2" onClick={()=>{const reason=window.prompt(t("Explain your appeal (10–500 characters)","请输入申诉理由（10–500字）"));if(!reason||reason.trim().length<10||reason.length>500)return;void act({action:"penalty-appeal",id:account.penalty?.active?.id,reason})}}>{t("Appeal suspension","申诉封禁")}</button>}</>}</section>}{!!account.penalty?.history.length&&<details className="rounded border border-white/10 p-3"><summary>{t("Suspension history","封禁历史")}</summary>{account.penalty.history.map(h=><p key={h.id} className="mt-2 text-sm">{new Date(h.created_at).toLocaleString()} · {h.reason} · {h.ended_at?t("Ended","已结束"):h.expires_at?new Date(h.expires_at).toLocaleString():t("Indefinite","永久")}{h.decision_reason&&" · "+h.decision_reason}</p>)}</details>}<div className="grid gap-3 sm:grid-cols-3">{[[l[2],account.paid_nano],[l[3],account.gift_nano],[l[4],account.coupon_nano]].map(([name,value])=><div key={name} className="rounded-xl border border-white/10 bg-[#151923] p-4"><p className="text-sm text-zinc-400">{name}</p><p className="mt-2 text-xl font-semibold">{ton(value)} TON</p></div>)}</div>
 {<section className="space-y-2 rounded-xl border border-white/10 p-4"><h2 className="text-xl font-semibold">{t("Deposit advertising credit","充值广告余额")}</h2><p className="text-xs text-zinc-400">{t("TON mainnet · minimum 0.1 TON · nonrefundable · no withdrawal","TON 主网 · 最低 0.1 TON · 不退款 · 不可提现")}</p>{!depositEnabled&&!activeDeposit&&<p className="text-sm text-zinc-400">{t("New deposits are currently unavailable for this wallet.","当前钱包暂未开放新充值，请勿直接转账。")}</p>}{depositEnabled&&<><label className="block">{t("Deposit amount (TON)","充值金额（TON）")}<input className={field} value={depositPilot?"0.1":depositAmount} inputMode="decimal" disabled={busy||activeDeposit||!!depositPilot} onChange={e=>setDepositAmount(e.target.value)}/></label><button disabled={busy||activeDeposit||account.frozen||(!depositPilot&&!depositAmount.trim())} onClick={()=>void deposit()} className="rounded border px-3 py-2 disabled:opacity-50">{t("Prepare deposit order","准备充值订单")}</button></>}{(preparedDeposit&&preparedDeposit.owner===identity)&&<div className="space-y-2 rounded-lg border border-sky-400/30 p-3"><p className="text-sm">{ton(preparedDeposit.quote.amount_nano)} TON · {preparedDeposit.quote.id}</p><button disabled={busy||account.frozen} onClick={()=>void launchDeposit()} className="rounded bg-sky-700 px-4 py-2 text-white disabled:opacity-50">{t("Open wallet to pay","打开钱包付款")}</button></div>}{creditedFeedback?<div role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-300"><p className="font-semibold">{t("Deposit credited","充值到账成功")} · {ton(creditedFeedback.amount_nano)} TON</p><p className="text-xs">{t("Verified on-chain. Advertising balance updated.","链上核验通过，广告余额已更新。")}</p></div>:depositNotice&&<p role="status" className="rounded-lg border border-sky-400/30 p-3 text-sm break-all">{depositNotice==="payment:unconfirmed"?adsErrorFeedback(depositNotice,language,"payment"):depositNotice==="payment:prepare"?adsErrorFeedback(depositNotice,language,"prepare"):renderStoredCopy(depositNotice,t)}</p>}{deposits.map(d=><article key={d.id} className="rounded border border-white/10 p-2 text-xs break-all"><p>{ton(d.amount_nano)} TON · {isDepositCredited(d)?t("Credited","已入账"):Date.parse(d.expires_at)>Date.now()?t("Awaiting verification","等待链上核验"):t("Expired window; contact support if already paid","付款窗口已过期；如已付款请联系支持")}</p><p>{d.id}</p>{!isDepositCredited(d)&&<button type="button" className="mt-2 mr-2 rounded border border-sky-400/40 px-3 py-1" onClick={()=>checkDeposit(d.id)}>{t("Check payment status","已付款，查询到账")}</button>}{!depositPilot&&!d.tx_hash&&!attemptedDeposits.current.has(d.id)&&Date.parse(d.expires_at)>Date.now()&&preparedDeposit?.quote.id!==d.id&&<button disabled={busy||account.frozen} className="mt-2 rounded border px-3 py-1" onClick={()=>void resumeDeposit(d)}>{t("Continue original order","继续原充值订单")}</button>}{d.tx_hash&&<p>{d.tx_hash}</p>}</article>)}</section>}
 {transferEnabled&&<section className="space-y-2 rounded-xl border border-white/10 p-4"><h2 className="text-xl font-semibold">{t("Transfer prepaid credit","转移充值余额")}</h2><p className="text-xs text-zinc-400">{t("Only prepaid balance can be transferred. Gifts and coupons are excluded. No withdrawal or refund.","仅充值余额可转移，赠送余额及优惠券不可转移，不可提现或退款。")}</p><label className="block">{t("Recipient wallet","接收钱包")}<input className={field} value={to} disabled={busy||!!signed||!!unresolvedTransfer} onChange={e=>{setTo(e.target.value);setTransferDraft(null)}}/></label><label className="block">{t("Amount (TON)","金额（TON）")}<input className={field} value={transferAmount} inputMode="decimal" disabled={busy||!!signed||!!unresolvedTransfer} onChange={e=>{setTransferAmount(e.target.value);setTransferDraft(null)}}/></label><button disabled={busy||account.frozen||(!signed&&(!!unresolvedTransfer||!to.trim()||!transferAmount.trim()))||!!signed&&signed.owner!==identity} onClick={()=>void (signed?submitTransfer():prepareTransfer())} className="rounded border px-3 py-2 disabled:opacity-50">{signed?t("Retry same signed request","重试同一签名请求"):t("Prepare transfer","准备余额转移")}</button>{transferDraft?.owner===identity&&transferDraft&&<div className="space-y-2 rounded border border-sky-400/30 p-3"><p className="break-all text-sm">{ton(transferDraft.draft.amount_nano)} TON → {transferDraft.draft.to}</p><p className="text-xs text-zinc-400">{t("This is internal ad credit, not an on-chain transfer.","仅转移内部广告余额，不是链上转账。")}</p><button disabled={busy||account.frozen} onClick={()=>void submitTransfer()} className="rounded bg-sky-700 px-4 py-2 text-white disabled:opacity-50">{t("Sign in wallet","打开钱包签名")}</button></div>}{(signed||unresolvedTransfer)&&<><button disabled={busy||(signed??unresolvedTransfer)?.owner!==identity} onClick={()=>void checkTransfer()} className="ml-2 rounded border px-3 py-2">{t("Check status","核对状态")}</button><p className="break-all text-xs">{(signed??unresolvedTransfer)?.draft.request_id}</p></>}{busy&&unresolvedTransfer&&!signed&&unresolvedTransfer.owner===identity&&<button className="ml-2 rounded border px-3 py-2" onClick={()=>transferAbort.current?.abort()}>{t("Stop waiting for wallet","停止等待钱包")}</button>}{busy&&unresolvedTransfer&&!signed&&<p role="status" className="text-sm">{t("Waiting for wallet signature response. Return to this page after signing.","等待钱包返回签名。签名后请返回本页面。")}</p>}{transferNotice&&<p role="status" className="text-sm">{transferNotice==="transfer:unconfirmed"?adsErrorFeedback(transferNotice,language,"transfer"):renderStoredCopy(transferNotice,t)}</p>}</section>}
 <form className="space-y-3 rounded-xl border border-white/10 p-4" onSubmit={e=>{e.preventDefault();if(busy||imageBusy||account.frozen||!langs.length||!!mediaId&&(!data?.curatedMediaEnabled||!mediaConsent||!imagePng||!library.some(m=>m.id===mediaId)))return;void act({action:"submit",title,description,target_url:url,languages:langs,mode:"cpc",placement:"shared",curated_media_id:mediaId||null,media_policy_version:mediaId&&mediaConsent?MEDIA_POLICY_VERSION:null,media_policy_accepted:!!mediaId&&mediaConsent})}}><h2 className="text-xl font-semibold">{l[5]}</h2><label className="block text-sm">{l[6]}<input required maxLength={80} className={field} value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="block text-sm">{l[7]}<textarea maxLength={180} className={field} value={description} onChange={e=>setDescription(e.target.value)}/></label><label className="block text-sm">{l[8]}<input required type="url" className={field} value={url} onChange={e=>setUrl(e.target.value)}/></label>{data?.curatedMediaEnabled&&<><div className="space-y-2 rounded border border-amber-500/30 p-3 text-sm"><p>{mediaPolicy[language]}</p><label className="flex items-start gap-2"><input type="checkbox" checked={mediaConsent} disabled={busy} onChange={e=>{setMediaConsent(e.target.checked);if(!e.target.checked)void chooseCurated("")}}/>{mediaPolicyLabel[language]}</label></div><label className="block text-sm">{t("Pre-approved image / GIF","已预审图片 / GIF")}<select className={field} value={mediaId} disabled={busy||!mediaConsent} onChange={e=>void chooseCurated(e.target.value)}><option value="">{t("Text only","纯文字")}</option>{library.map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select></label>{imageBusy&&<p role="status" className="text-sm text-sky-200">{t("Loading media preview…","正在加载素材预览…")}</p>}{previewError&&<div role="alert" className="space-y-2 text-sm text-amber-300"><p>{adsErrorFeedback(previewError,language,"preview")}</p><button type="button" disabled={busy||imageBusy||!mediaConsent||!mediaId} className="rounded border px-3 py-1" onClick={()=>void chooseCurated(mediaId)}>{t("Retry preview","重试预览")}</button></div>}{imagePng&&<AdMedia value={imagePng} className="mt-2 max-h-48"/>}</>}<p className="text-xs text-zinc-400">{t("Custom media upload is closed. Selected media and the advertisement still require review.","客户自定义素材上传关闭；所选素材及广告仍需审核。")}</p><fieldset><legend>{l[9]}</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{adLanguages.map(([id,name])=><label key={id} className="text-sm"><input type="checkbox" checked={langs.includes(id)} onChange={e=>setLangs(old=>e.target.checked?[...old,id]:old.filter(x=>x!==id))}/> {name}</label>)}</div></fieldset><p className="text-sm text-zinc-400">{t("CPC · Shared ad pool","CPC · 全局广告池")}</p><button disabled={busy||imageBusy||account.frozen||langs.length===0||!!mediaId&&(!data?.curatedMediaEnabled||!mediaConsent||!imagePng||!library.some(m=>m.id===mediaId))} className="rounded-lg bg-sky-800 px-4 py-2 disabled:opacity-50">{busy?t("Processing…","处理中…"):imageBusy?t("Loading preview…","正在加载预览…"):l[12]}</button>{campaignNotice&&<p role="status" className="break-all text-sm text-sky-200">{renderCampaignNotice(campaignNotice,t)}</p>}</form>
 {cpc&&<section className="space-y-2 rounded-xl border border-white/10 p-4"><h2 className="text-xl font-semibold">{t("CPC budget and delivery","CPC 预算及投放")}</h2>{cpcDraft&&<p>{t("Desktop","桌面端")}: {ton(cpcDesktop)} TON · {t("Mobile","手机端")}: {ton(cpcMobile)} TON / {t("validated click","有效点击")}</p>}<p className="text-xs text-zinc-400">{t("Wallet-verified clicks and explicitly authorized guest clicks may be billed after verification. Repeat and rejected clicks are not billed. Higher prices require renewed authorization.","已验证钱包及明确授权的匿名访客点击经核验后可计费。重复或被拒绝的点击不扣费。价格上涨须重新授权。")}</p><select disabled={busy} className={field} value={cpcCampaign} onChange={e=>{const id=e.target.value;setCpcCampaign(id);const old=cpc.campaigns.find(c=>c.id===id);setDaily(old?ton(old.daily_budget_nano):"");setBudget(old?ton(old.total_budget_nano):"");setGuestCpc(old?.anonymous_cpc_enabled===true)}}><option value="">{t("Select approved CPC campaign","选择已审核 CPC 广告")}</option>{account.campaigns.filter(c=>c.mode==="cpc"&&c.status==="approved").map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select>{cpcDraft&&<><p className="text-sm">{cpcDraft.cpc_enabled?t("Authorized","已授权"):t("Not authorized","未授权")} · {t("Lifetime spend","累计消费")} {ton(cpcDraft.spent_nano)} TON</p><label className="block">{t("Daily limit (UTC)","每日预算（UTC）")}<input className={field} value={daily} disabled={busy} inputMode="decimal" placeholder="0.001" onChange={e=>{setDaily(e.target.value);setCpcFeedback(null)}}/></label><label className="block">{t("Lifetime total budget","累计总预算")}<input className={field} value={budget} disabled={busy} inputMode="decimal" placeholder="0.001" onChange={e=>{setBudget(e.target.value);setCpcFeedback(null)}}/></label>{cpc.guestEnabled&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={guestCpc} disabled={busy} onChange={e=>{setGuestCpc(e.target.checked);setCpcFeedback(null)}}/>{t("Also authorize verified guest clicks within the same budget (up to 10 per campaign per UTC day).","同时授权经核验的匿名点击，沿用同一预算（每广告每日 UTC 最多10次）。")}</label>}<button disabled={busy||account.frozen||!cpc.rates.enabled||cpcDesktop==="0"&&cpcMobile==="0"} className="rounded border px-3 py-2" onClick={()=>void authorizeCpc(true)}>{cpcFeedback?.kind==="pending"?t("Saving…","正在保存…"):t("Authorize rates and start delivery","授权当前单价并开始投放")}</button>{cpcDraft.cpc_enabled&&<button disabled={busy} className="ml-2 rounded border px-3 py-2" onClick={()=>void authorizeCpc(false)}>{t("Stop CPC","停止投放")}</button>}{cpcFeedback&&<div role={cpcFeedback.kind==="error"?"alert":"status"} className={"rounded border p-3 text-sm "+(cpcFeedback.kind==="success"?"border-emerald-500/30 text-emerald-300":cpcFeedback.kind==="error"?"border-red-500/30 text-red-300":"border-white/15 text-amber-200")}>{cpcFeedback.text.startsWith("request-error:")?adsErrorFeedback(cpcFeedback.text.slice(14),language):renderStoredCopy(cpcFeedback.text,t)}</div>}</>}</section>}
 {fixed&&fixed.bookings.length>0&&<section className="space-y-2 rounded-xl border border-white/10 p-4"><h2 className="text-xl font-semibold">{adsText(language,"bookingHistory")}</h2>{fixed.bookings.map(b=><article key={b.id} className="rounded border border-white/10 p-3 text-sm break-words"><p>{businessLabel("placement",b.placement,t)} · {ton(b.amount_nano)} TON · {new Date(b.starts_at).toLocaleString(language)} – {new Date(b.ends_at).toLocaleString(language)}</p>{b.stopped_at&&<p>{adsText(language,"stopped")} · {new Date(b.stopped_at).toLocaleString(language)} · {adsText(language,b.compensation_state==="credited"?"credited":b.compensation_state==="denied"?"denied":"pendingCompensation")}{b.compensation_state==="credited"&&b.credited_nano!=null?" · "+ton(b.credited_nano)+" TON":""}</p>}{b.decision_reason&&<p className="text-zinc-400">{b.decision_reason}</p>}</article>)}</section>}
 <section className="space-y-3"><h2 className="text-xl font-semibold">{l[13]}</h2>{account.campaigns.map(c=><article className="rounded border border-white/10 p-3" key={c.id}><p className="font-medium">{c.title}</p><p className="text-xs text-zinc-400">{businessLabel("pricing",c.mode,t)} · {businessLabel("placement",c.placement,t)} · {c.languages.map(code=>adLanguages.find(([id])=>id===code)?.[1]??code).join(", ")} · {businessLabel("campaign",c.status,t)}</p>{["pending","approved"].includes(c.status)&&<button disabled={busy} onClick={()=>void act({action:"pause",id:c.id})} className="mt-2 rounded border px-3 py-1 text-sm">{l[19]}</button>}{["rejected","paused"].includes(c.status)&&<button disabled={busy} className="ml-2 mt-2 rounded border px-3 py-1 text-sm" onClick={()=>{const reason=window.prompt(t("Explain your appeal (10–500 characters)","请输入申诉理由（10–500字符）"));if(reason&&reason.trim().length>=10&&reason.length<=500)void act({action:"appeal",id:c.id,reason})}}>{adsText(language,"appeal")}</button>}{account.appeals?.filter(a=>a.campaign_id===c.id).map(a=><p key={a.id} className="mt-2 text-xs">{adsText(language,"appeal")} v{a.version} · {businessLabel("appeal",a.state,t)}{a.decision_reason?" · "+a.decision_reason:""}</p>)}</article>)}</section>
 <section className="space-y-3 rounded-xl border border-white/10 p-4"><h2 className="text-xl font-semibold">{l[14]}</h2><div className="grid gap-2 sm:grid-cols-3"><select aria-label={l[9]} className={field} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">{l[21]}</option>{adLanguages.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select><select aria-label={t("Device","设备")} className={field} value={device} onChange={e=>setDevice(e.target.value)}><option value="all">{l[21]}</option><option value="desktop">{t("Desktop","桌面端")}</option><option value="mobile">{t("Mobile","手机端")}</option></select><select aria-label={l[13]} className={field} value={campaign} onChange={e=>setCampaign(e.target.value)}><option value="all">{l[21]}</option>{account.campaigns.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></div>
 {stats.length===0?<p className="text-sm text-zinc-400">{l[18]}</p>:<div className="grid grid-cols-2 gap-2 text-sm">{(["impressions","valid_clicks","invalid_clicks","spend_nano"] as const).map(k=><div key={k}>{businessLabel("stats",k,t)}: {k==="spend_nano"?ton(String(stats.reduce((n,s)=>n+BigInt(s[k]),0n))):String(stats.reduce((n,s)=>n+BigInt(s[k]),0n))}</div>)}</div>}
 <button onClick={()=>saveCsv("ads-statistics.csv",[["campaign","day","language","device","impressions","valid_clicks","invalid_clicks","spend_nano"],...stats.map(s=>[s.campaign_id,s.day,s.language,s.device,s.impressions,s.valid_clicks,s.invalid_clicks,s.spend_nano])])} className="rounded border px-3 py-2 text-sm">{l[16]}</button></section>
 <section><h2 className="text-xl font-semibold">{l[20]}</h2>{account.ledger.map(x=><p className="border-b border-white/10 py-2 text-sm" key={x.id}>{businessLabel("ledger",x.kind,t)} · {x.kind==="growth_debit"?"−":""}{ton(x.amount_nano)} TON · {new Date(x.created_at).toLocaleString(language)}</p>)}</section></>}
 </div>;
}
