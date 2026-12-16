import {menuWords,publicActionPayload} from "./freegment-smart-menu.mjs";

const labels={
 en:["Listed","Sold","Details","Watch","Remove","Share","Follow channel","No recent updates","On demand only · up to 10 NFTs","Saved","Removed","Unavailable. Refresh and try again.","Share invitation"],
 zh:["上架","成交","详情","订阅","取消订阅","分享","关注频道","暂无近期动态","按需查看，不主动推送 · 最多 10 件 NFT","已订阅","已取消订阅","暂不可用，请刷新后重试。","分享邀请"],
 "zh-TW":["上架","成交","詳情","訂閱","取消訂閱","分享","關注頻道","暫無近期動態","按需查看，不主動推送 · 最多 10 件 NFT","已訂閱","已取消訂閱","暫不可用，請重新整理後再試。","分享邀請"],
 ru:["Выставлено","Продано","Подробнее","Следить","Убрать","Поделиться","Канал","Нет новых событий","По запросу, без уведомлений · до 10 NFT","Добавлено","Удалено","Недоступно. Обновите и повторите.","Поделиться приглашением"],
 es:["En venta","Vendido","Detalles","Seguir","Dejar de seguir","Compartir","Seguir canal","Sin novedades","Solo bajo consulta · hasta 10 NFT","Guardado","Eliminado","No disponible. Actualiza y vuelve a intentarlo.","Compartir invitación"],
 ja:["出品","成約","詳細","登録","解除","共有","チャンネル","最近の更新なし","手動で確認・通知なし・NFT 10 件まで","登録しました","解除しました","更新してもう一度お試しください。","招待を共有"],
 fr:["En vente","Vendu","Détails","Suivre","Retirer","Partager","Suivre la chaîne","Aucune actualité","Sur demande, sans notifications · 10 NFT max.","Ajouté","Retiré","Indisponible. Actualisez et réessayez.","Partager l’invitation"],
 ar:["معروض","تم البيع","التفاصيل","متابعة","إلغاء المتابعة","مشاركة","متابعة القناة","لا مستجدات","عند الطلب فقط دون إشعارات · حتى 10 عناصر NFT","تمت المتابعة","أُلغيت المتابعة","غير متاح. حدّث وحاول مجددًا.","مشاركة الدعوة"]
};
const words=lang=>Object.hasOwn(labels,lang)?labels[lang]:labels.en;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const validId=id=>typeof id==="string"&&uuid.test(id);
export const watchTarget=value=>typeof value==="string"&&value.startsWith("watch_")&&validId(value.slice(6))?value.slice(6):null;
export const marketOptions=env=>{
 const market=env.V4_OPS_CUSTOMER_SMART_MENU_ENABLED==="true"&&env.V4_OPS_CUSTOMER_MARKET_ENABLED==="true";
 return {market,alerts:market&&env.V4_OPS_CUSTOMER_WATCH_ENABLED==="true"&&env.V4_OPS_CUSTOMER_WATCH_ALERTS_ENABLED==="true",watch:market&&env.V4_OPS_CUSTOMER_WATCH_ENABLED==="true",inline:market&&env.V4_OPS_CUSTOMER_INLINE_ENABLED==="true"};
};
const channel=t=>[{text:t[6],url:"https://t.me/FgmtAlerts"}];
const details=(t,id)=>({text:t[2],url:"https://freegment.com/product/"+id});
const codeOk=code=>typeof code==="string"&&/^[a-f0-9]{32}$/.test(code);
const safeName=name=>typeof name==="string"&&name.trim().length>0&&name.length<=100&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|:\/\/|www\.|t\.me\//iu.test(name);
const eventOk=r=>validId(r?.id)&&safeName(r.name)&&["listing","sale"].includes(r.kind)&&
 typeof r.amount==="string"&&/^(0|[1-9]\d{0,19})(\.\d{1,9})?$/.test(r.amount)&&/[1-9]/.test(r.amount)&&
 typeof r.at==="string"&&Number.isFinite(Date.parse(r.at));
const describe=(r,t)=>r.name+" · "+t[r.kind==="sale"?1:0]+" · "+r.amount+" GRAM\n"+new Date(r.at).toISOString().slice(0,16).replace("T"," ")+" UTC";
export function marketQuery(value){
 if(typeof value!=="string"||value.length>128)return null;
 const q=value.trim().toLowerCase();
 const id=q.replace(/^https:\/\/freegment\.com\/product\//,"");
 if(validId(id))return {p_filter:"",p_product:id};
 const filter=q.replace(/^https:\/\/(?:freegment\.com\/username\/|t\.me\/)/,"@");
 if(!/^(?:new|listing|sale|gift|@[a-z0-9_]{1,32}|\+888[0-9]{8})?$/.test(filter))return null;
 return {p_filter:filter==="new"?"listing":filter,p_product:null};
}
export async function inlineArticles(query,uid,lang,options,rpc){
 if(!options.inline)return [];
 const t=words(lang);
 if(query==="invite"){
  const code=await rpc("v4_ops_customer_invite",{p_id:uid});
  if(!codeOk(code))return [];
  return [{type:"article",id:"invite",title:t[12],input_message_content:{message_text:"Freegment\n"+menuWords(lang)[8],link_preview_options:{is_disabled:true}},reply_markup:{inline_keyboard:[[{text:menuWords(lang)[14],url:"https://t.me/FgmtBot?start=ref_"+code}]]}}];
 }
 const filter=marketQuery(query);
 if(!filter)return [];
 const events=await rpc("v4_ops_customer_market",{...filter,p_owner:null});
 return events.filter(eventOk).slice(0,5).map((r,index)=>{
  const rows=[[details(t,r.id)],channel(t)];
  if(options.watch)rows[0].push({text:t[3],url:"https://t.me/FgmtBot?start=watch_"+r.id});
  return {type:"article",id:r.kind+"-"+r.id+"-"+index,title:r.name,description:describe(r,t),
   input_message_content:{message_text:"Freegment\n"+describe(r,t),link_preview_options:{is_disabled:true}},reply_markup:{inline_keyboard:rows}};
 });
}

// The poller retains the exact offered operations. Telegram receives only a short index.
export async function marketPanel(action,uid,lang,options,rpc,product=null,notice=null){
 const t=words(lang),menu=menuWords(lang),mine=action==="subscriptions";
 if(action==="invite"){
  const payload=publicActionPayload(action,lang);
  if(options.inline){
   try{
    if(codeOk(await rpc("v4_ops_customer_invite",{p_id:uid})))payload.reply_markup.inline_keyboard.push([{text:t[12],switch_inline_query:"invite"}]);
   }catch{}
  }
  return {payload,offers:[]};
 }
 const offers=[],rows=[],lines=[notice===null?menu[mine?2:1]:t[notice]+" · "+menu[mine?2:1]];
 if(mine)lines.push(t[8]);
 try{
  const events=await rpc("v4_ops_customer_market",{p_filter:"",p_product:product,p_owner:mine?uid:null});
  if(!Array.isArray(events))throw Error("Market unavailable");
  let n=0;
  for(const r of events.slice(0,mine?10:5)){
   const fresh=eventOk(r);
   if(mine?!validId(r?.watch):!fresh||product&&r.id!==product)continue;
   const prefix=String(++n)+". ";
   lines.push(prefix+(fresh?describe(r,t):(safeName(r.name)?r.name:"NFT")+" · "+t[7]));
   const buttons=fresh?[{...details(t,r.id),text:prefix+t[2]}]:[];
   if(options.watch&&(mine||/^[a-f0-9]{64}$/.test(r.fingerprint))){
    buttons.push({text:(fresh?"":prefix)+t[mine?4:3],callback_data:"fgw:"+offers.length});
    offers.push({p_add:!mine,p_item:mine?r.watch:r.id,p_fingerprint:mine?null:r.fingerprint});
   }
   if(!mine&&options.inline)buttons.push({text:t[5],switch_inline_query:r.id});
   if(buttons.length)rows.push(buttons);
  }
  if(!n)lines.push(t[product?11:7]);
 }catch{lines.push(t[11])}
 rows.push(channel(t));
 return {payload:{text:lines.join("\n\n"),reply_markup:{inline_keyboard:rows}},offers};
}
