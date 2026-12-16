import defaults from "./freegment-customer-menu-defaults.json" with {type:"json"};
// Private-chat presentation only. Existing identity, lookup and transaction gates are not replaced.
export const languages=Object.freeze({en:"English",zh:"简体中文","zh-TW":"繁體中文",ru:"Русский",es:"Español",ja:"日本語",fr:"Français",ar:"العربية"});
const words={
 en:["NFT Lookup","Market Updates","My Subscriptions","Invite & Earn","Support","Language","Exit Lookup","Main Menu","Your Assets. Your Freedom.","Marketplace","My Assets","My Orders","Top Auctions","My Store","Open Freegment","Choose an action below.","Send @username, +888, TON address or a gift link.","Lookup ended.","Market updates","Your subscriptions are not available in the Bot yet.","Review your invitation on Freegment.","Open support","Verify your Telegram identity on Freegment before lookup.","Language could not be saved. Please try /language again."],
 zh:["NFT 查询","市场动态","我的订阅","邀请推广","客户服务","语言设置","退出查询","主菜单","您的资产，您的自由。","商城","我的资产","我的订单","热门拍卖","我的店铺","打开 Freegment","请选择下方功能。","发送 @用户名、+888、TON 地址或礼物链接。","已退出查询。","市场动态","Bot 暂未开放订阅管理。","前往 Freegment 核验身份并查看邀请。","打开客服","请先在 Freegment 核验 Telegram 身份。","未能保存语言，请重新使用 /language。"],
 "zh-TW":["NFT 查詢","市場動態","我的訂閱","邀請推廣","客戶服務","語言設定","退出查詢","主選單","您的資產，您的自由。","商城","我的資產","我的訂單","熱門拍賣","我的店舖","開啟 Freegment","請選擇下方功能。","傳送 @使用者名稱、+888、TON 地址或禮物連結。","已退出查詢。","市場動態","Bot 暫未開放訂閱管理。","前往 Freegment 驗證身分並查看邀請。","開啟客服","請先在 Freegment 驗證 Telegram 身分。","無法儲存語言，請重新使用 /language。"],
 ru:["Поиск NFT","Новости рынка","Мои подписки","Пригласить и заработать","Поддержка","Язык","Выйти из поиска","Главное меню","Ваши активы. Ваша свобода.","Маркетплейс","Мои активы","Мои заказы","Топ аукционов","Мой магазин","Открыть Freegment","Выберите действие.","Отправьте @имя, +888, TON-адрес или ссылку на подарок.","Поиск завершён.","Новости рынка","Управление подписками в боте пока недоступно.","Проверьте приглашение в Freegment.","Открыть поддержку","Подтвердите Telegram в Freegment перед поиском.","Язык не сохранён. Повторите /language."],
 es:["Buscar NFT","Novedades del mercado","Mis suscripciones","Invitar y ganar","Soporte","Idioma","Salir de la búsqueda","Menú principal","Tus activos. Tu libertad.","Mercado","Mis activos","Mis pedidos","Subastas destacadas","Mi tienda","Abrir Freegment","Elige una acción.","Envía @usuario, +888, dirección TON o enlace de regalo.","Búsqueda finalizada.","Novedades del mercado","La gestión de suscripciones aún no está disponible en el bot.","Revisa tu invitación en Freegment.","Abrir soporte","Verifica tu identidad de Telegram en Freegment antes de buscar.","No se guardó el idioma. Reintenta /language."],
 ja:["NFT 検索","市場情報","購読一覧","招待して稼ぐ","サポート","言語設定","検索を終了","メインメニュー","あなたの資産。あなたの自由。","マーケット","マイ資産","マイ注文","人気オークション","マイストア","Freegment を開く","下から機能を選択してください。","@ユーザー名、+888、TON アドレス、またはギフトリンクを送信。","検索を終了しました。","市場情報","Bot の購読管理はまだ利用できません。","Freegment で招待を確認してください。","サポートを開く","検索前に Freegment で Telegram の本人確認をしてください。","言語を保存できません。/language で再試行してください。"],
 fr:["Recherche NFT","Actualités du marché","Mes abonnements","Inviter et gagner","Assistance","Langue","Quitter la recherche","Menu principal","Vos actifs. Votre liberté.","Marché","Mes actifs","Mes commandes","Enchères populaires","Ma boutique","Ouvrir Freegment","Choisissez une action.","Envoyez @pseudo, +888, une adresse TON ou un lien de cadeau.","Recherche terminée.","Actualités du marché","La gestion des abonnements n’est pas encore disponible dans le bot.","Consultez votre invitation sur Freegment.","Ouvrir l’assistance","Vérifiez votre identité Telegram sur Freegment avant la recherche.","Langue non enregistrée. Réessayez /language."],
 ar:["بحث NFT","أخبار السوق","اشتراكاتي","ادعُ واربح","الدعم","اللغة","إنهاء البحث","القائمة الرئيسية","أصولك. حريتك.","السوق","أصولي","طلباتي","أفضل المزادات","متجري","فتح Freegment","اختر إجراءً أدناه.","أرسل اسم مستخدم @ أو +888 أو عنوان TON أو رابط هدية.","تم إنهاء البحث.","أخبار السوق","إدارة الاشتراكات غير متاحة في البوت بعد.","راجع دعوتك على Freegment.","فتح الدعم","تحقق من هويتك في Telegram على Freegment قبل البحث.","تعذر حفظ اللغة. أعد المحاولة باستخدام /language."]
};
export const validLanguage=s=>typeof s==="string"&&Object.hasOwn(languages,s);
export const menuWords=lang=>words[validLanguage(lang)?lang:"en"];
const origin="https://freegment.com";
export function languagePrompt(lang,slogans){
 const p=welcome(lang,slogans);
 p.reply_markup={inline_keyboard:Object.entries(languages).reduce((rows,[code,text],i)=>{if(i%2===0)rows.push([]);rows.at(-1).push({text,callback_data:"fgml:"+code});return rows},[])};
 return p;
}
export function welcome(lang,slogans={}){
 const title="Welcome to Freegment!";
 const safe=s=>typeof s==="string"&&s.trim().length>=5&&s.length<=160&&!/[\x00-\x1f\x7f<>@{}\u202a-\u202e\u2066-\u2069]/.test(s)&&!/(https?:\/\/|www\.|\.[a-z]{2,})/i.test(s);
 const custom=slogans?.["slogan_"+lang],fallback=slogans?.slogan_en;
 const slogan=safe(custom)?custom:safe(fallback)?fallback:menuWords(lang)[8];
 return {text:title+"\n"+slogan,entities:[{type:"bold",offset:0,length:title.length},{type:"text_link",offset:0,length:title.length,url:origin}],link_preview_options:{is_disabled:true}};
}
export const customerActions=["lookup","market","subscriptions","invite","support","language"];
const actionMarks={lookup:"🔎",market:"📈",subscriptions:"🔔",invite:"🎁",support:"💬",language:"🌐"};
const safeLabel=value=>typeof value==="string"&&value.trim()===value&&value.length>=1&&[...value].length<=32&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>@{}\/]|www\.|\.[a-z]{2,}/iu.test(value);
export function customerMenuConfig(lang,config={}){
 const base=defaults[validLanguage(lang)?lang:"en"],order=typeof config?.menu_order==="string"?config.menu_order.split(","):[];
 const sorted=order.length===6&&new Set(order).size===6&&order.every(a=>customerActions.includes(a))?order:customerActions;
 const labels={...base};
 for(const action of customerActions){
  const value=config?.["menu_"+action+"_"+lang];
  // Old default labels remain recognized, so a customized label cannot equal another action's default.
  if(safeLabel(value)&&!Object.entries(base).some(([a,t])=>a!==action&&t.toLowerCase()===value.toLowerCase()))labels[action]=value;
 }
 if(new Set(Object.values(labels).map(s=>s.toLowerCase())).size!==Object.keys(labels).length)return {order:sorted,labels:base};
 return {order:sorted,labels:Object.fromEntries(Object.entries(labels).map(([a,v])=>[a,v!==base[a]&&Object.hasOwn(actionMarks,a)?actionMarks[a]+" "+v:v]))};
}
export function smartKeyboard(lang,lookup=false,config={}){
 const {order,labels}=customerMenuConfig(lang,config),rows=lookup?[[labels.exit,labels.menu]]:[order.slice(0,2),order.slice(2,4),order.slice(4,6)].map(r=>r.map(a=>labels[a]));
 return {keyboard:rows.map(r=>r.map(text=>({text}))),resize_keyboard:true,is_persistent:true};
}
export function smartAction(text,lang,config={}){
 if(typeof text!=="string")return null;
 const cmd=text.match(/^\/(nft|lookup|market|alerts|subscriptions|invite|support|language|exit|menu|app|assets|orders)(?:@FgmtBot)?$/i)?.[1]?.toLowerCase();
 if(cmd)return {nft:"lookup",alerts:"subscriptions"}[cmd]??cmd;
 const {labels}=customerMenuConfig(lang,config),base=defaults[validLanguage(lang)?lang:"en"];
 const exact=Object.keys(labels).find(a=>labels[a]===text||base[a]===text);
 // Reply-keyboard text has no callback identity. A stable mark prevents an old customized label
 // being reinterpreted as another feature after a publication.
 return exact??customerActions.find(a=>text.startsWith(actionMarks[a]+" ")&&safeLabel(text.slice(actionMarks[a].length+1)))??null;
}
// Only the fixed dedicated Mini App origin/path can launch, and ONLY after independent review.
// A per-page allowlist is required because routes are not interchangeable with website checkout.
export function miniAppMenu(lang,env={}){
 if(env.V4_OPS_CUSTOMER_MINI_APP_APPROVED!=="true"||env.V4_OPS_CUSTOMER_MINI_APP_URL!==origin+"/mini-app")return [];
 const enabled=new Set((env.V4_OPS_CUSTOMER_MINI_APP_PAGES??"").split(",").map(x=>x.trim()));
 const t=menuWords(lang),button=(page,i)=>enabled.has(page)?{text:t[i],web_app:{url:origin+"/mini-app?page="+page}}:null;
 return [[button("marketplace",9)],[button("assets",10),button("orders",11)],[button("auctions",12),button("store",13)]].map(r=>r.filter(Boolean)).filter(r=>r.length);
}
// The Edge verifier is pinned to a specific production Bot ID. The poller must
// independently confirm that ID using getMe before advertising any Web App.
export function miniAppRuntimeEnv(env,verifiedBotId){
 const configured=env.V4_OPS_CUSTOMER_MINI_APP_BOT_ID;
 return typeof configured==="string"&&/^[1-9][0-9]{0,15}$/.test(configured)&&Number.isSafeInteger(Number(configured))&&String(verifiedBotId)===configured?
  env:{...env,V4_OPS_CUSTOMER_MINI_APP_APPROVED:"false"};
}
export function miniAppChatMenu(lang,env={}){
 if(env.V4_OPS_CUSTOMER_MINI_APP_MENU_MANAGED!=="true")return null;
 const home=miniAppMenu(lang,env).flat().find(b=>b.web_app.url.endsWith("=marketplace"));
 return home?{type:"web_app",text:menuWords(lang)[14],web_app:home.web_app}:{type:"default"};
}
export function welcomeMessages(lang,env,slogans){
 const p=welcome(lang,slogans),rows=miniAppMenu(lang,env);
 // Telegram supports one reply_markup per message. Avoid a second welcome unless real inline navigation exists.
 return rows.length?[{...p,reply_markup:{inline_keyboard:rows}},{text:menuWords(lang)[15],reply_markup:smartKeyboard(lang,false,slogans)}]:[{...p,reply_markup:smartKeyboard(lang,false,slogans)}];
}
export function publicActionPayload(action,lang,env={},config={}){
 const t=menuWords(lang),inline=(text,url)=>({text,url});
 if(action==="market")return {text:t[18],reply_markup:{inline_keyboard:[[inline(t[1],"https://t.me/FgmtAlerts")]]}};
 if(action==="subscriptions")return {text:t[19],reply_markup:smartKeyboard(lang,false,config)};
 if(action==="invite")return {text:t[20],reply_markup:{inline_keyboard:[[inline(t[3],origin+"/invite")]]}};
 if(action==="support")return {text:t[21],reply_markup:{inline_keyboard:[[inline(t[4],origin+"/support")]]}};
 if(action==="app"||action==="assets"||action==="orders"){
  const rows=miniAppMenu(lang,env),page=action==="app"?"marketplace":action;
  const match=rows.flat().find(b=>b.web_app.url.endsWith("="+page));
  if(match)return {text:t[14],reply_markup:{inline_keyboard:[[match]]}};
  // Website fallback only for existing reviewed routes; never claim Mini App is live.
  const index=action==="app"?9:action==="assets"?10:11,path=action==="app"?"/":action==="assets"?"/assets":"/channels/orders";
  return {text:t[index],reply_markup:{inline_keyboard:[[inline(t[index],origin+path)]]}};
 }
 return null;
}
