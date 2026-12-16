import {menuWords} from "./freegment-smart-menu.mjs";
const labels={
 en:["Enable private alerts","Mute alerts","Alerts on","Alerts muted","Price changed","Listed again","Auction available","New highest bid","Auction ends soon","Price, relisting and auction alerts in this chat.","Current price","Details","Unavailable. Try again.","Remove watch","No subscriptions","Watch removed","Watch saved","Last verified sale","Listed price"],
 zh:["开启私聊提醒","关闭提醒","提醒已开启","提醒已关闭","价格变动","重新上架","拍卖开放","新的最高出价","拍卖即将结束","在本私聊接收价格、重新上架及竞拍提醒。","当前价格","查看详情","暂不可用，请重试。","取消订阅","暂无订阅","已取消订阅","已保存订阅","最近核验成交","挂牌价"],
 "zh-TW":["開啟私聊提醒","關閉提醒","提醒已開啟","提醒已關閉","價格變動","重新上架","拍賣開放","新的最高出價","拍賣即將結束","在本私聊接收價格、重新上架及競拍提醒。","目前價格","查看詳情","暫不可用，請重試。","取消訂閱","暫無訂閱","已取消訂閱","已儲存訂閱","最近核驗成交","掛牌價"],
 ru:["Включить уведомления","Отключить уведомления","Уведомления включены","Уведомления отключены","Цена изменилась","Повторное размещение","Аукцион открыт","Новая максимальная ставка","Аукцион скоро завершится","Цена, повторное размещение и аукцион в этом чате.","Текущая цена","Подробнее","Недоступно. Повторите попытку.","Удалить подписку","Нет подписок","Подписка удалена","Подписка сохранена","Последняя подтверждённая продажа","Цена объявления"],
 es:["Activar avisos privados","Silenciar avisos","Avisos activos","Avisos silenciados","Cambio de precio","En venta otra vez","Subasta disponible","Nueva puja máxima","La subasta termina pronto","Avisos de precio, nueva publicación y subasta en este chat.","Precio actual","Detalles","No disponible. Inténtalo de nuevo.","Eliminar seguimiento","Sin suscripciones","Seguimiento eliminado","Seguimiento guardado","Última venta verificada","Precio anunciado"],
 ja:["個別通知を有効にする","通知を停止","通知オン","通知オフ","価格変更","再出品","オークション公開","最高入札更新","まもなく終了","価格・再出品・入札をこのチャットで通知します。","現在価格","詳細","利用できません。再試行してください。","登録解除","登録なし","登録を解除しました","登録しました","直近の確認済み成約","出品価格"],
 fr:["Activer les alertes privées","Couper les alertes","Alertes actives","Alertes coupées","Prix modifié","Remis en vente","Enchère disponible","Nouvelle offre maximale","Fin prochaine des enchères","Prix, remise en vente et enchères dans ce chat.","Prix actuel","Détails","Indisponible. Réessayez.","Retirer le suivi","Aucun abonnement","Suivi retiré","Suivi enregistré","Dernière vente vérifiée","Prix affiché"],
 ar:["تفعيل التنبيهات الخاصة","كتم التنبيهات","التنبيهات مفعلة","التنبيهات مكتومة","تغير السعر","إعادة العرض","المزاد متاح","أعلى مزايدة جديدة","المزاد ينتهي قريبًا","تنبيهات السعر وإعادة العرض والمزاد في هذه المحادثة.","السعر الحالي","التفاصيل","غير متاح. حاول مجددًا.","إلغاء المتابعة","لا اشتراكات","تم إلغاء المتابعة","تم حفظ المتابعة","آخر بيع موثق","سعر العرض"]
};
export const alertWords=lang=>Object.hasOwn(labels,lang)?labels[lang]:labels.en;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const validId=id=>typeof id==="string"&&uuid.test(id);
const nameOk=s=>typeof s==="string"&&s.trim().length>0&&s.length<=100&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|:\/\/|www\.|t\.me\//iu.test(s);
const amountOk=s=>typeof s==="string"&&/^(?:0|[1-9]\d{0,19})(?:\.\d{1,9})?$/.test(s)&&/[1-9]/.test(s);
const sourceOk=s=>["product","auction"].includes(s);
const url=(source,id)=>"https://freegment.com/"+source+"/"+id;
export function alertTarget(value){
 if(typeof value!=="string")return null;
 const m=value.match(/^(watch|auction_watch)_(.+)$/);
 return m&&validId(m[2])?{source:m[1]==="watch"?"product":"auction",id:m[2]}:null;
}
export async function directWatchPanel(target,lang,rpc){
 const t=alertWords(lang),unavailable={payload:{text:t[12]},offers:[]};
 if(!sourceOk(target?.source)||!validId(target.id))return unavailable;
 try{
  const row=await rpc("v4_ops_customer_watch_target",{p_source:target.source,p_item:target.id});
  if(!row||row.id!==target.id||row.source!==target.source||!nameOk(row.name)||!amountOk(row.amount)||!/^[a-f0-9]{64}$/.test(row.fingerprint))return unavailable;
  return {payload:{text:row.name+(row.sold===true?"":"\n"+t[10]+" · "+row.amount+" GRAM")+"\n\n"+t[9],reply_markup:{inline_keyboard:[
   [{text:t[11],url:url(target.source,target.id)}],[{text:t[0],callback_data:"fgw:0"}]
  ]}},offers:[{alert:true,p_enable:true,p_source:target.source,p_item:target.id,p_fingerprint:row.fingerprint}]};
 }catch{return unavailable}
}
export async function alertSubscriptions(uid,lang,rpc,notice=null){
 const t=alertWords(lang),rows=[],offers=[],lines=[menuWords(lang)[2]];
 if(notice!==null)lines.push(notice===true?t[2]:notice==="muted"?t[3]:notice==="removed"?t[15]:notice==="saved"?t[16]:t[12]);
 try{
  const states=await rpc("v4_ops_customer_watch_alert_list",{p_id:uid});
  if(!Array.isArray(states))throw Error();
  let updates=[];try{updates=await rpc("v4_ops_customer_market",{p_filter:"",p_product:null,p_owner:uid})}catch{}
  for(const w of states.slice(0,10)){
   if(!validId(w?.watch)||!nameOk(w.name)||typeof w.enabled!=="boolean")continue;
   const r=Array.isArray(updates)?updates.find(a=>a.watch===w.watch):null;
   const n=rows.length+1;
   lines.push(n+". "+w.name+" · "+t[w.enabled?2:3]+(validId(r?.id)&&amountOk(r.amount)&&["listing","sale"].includes(r.kind)?("\n"+t[r.kind==="sale"?17:18]+" · "+r.amount+" GRAM"):""));
   const buttons=[];
   if(validId(r?.id))buttons.push({text:n+". "+t[11],url:url("product",r.id)});
   buttons.push({text:n+". "+t[w.enabled?1:0],callback_data:"fgw:"+offers.length});
   offers.push({alert:true,p_enable:!w.enabled,p_source:"watch",p_item:w.watch,p_fingerprint:null});
   buttons.push({text:t[13],callback_data:"fgw:"+offers.length});
   offers.push({p_add:false,p_item:w.watch,p_fingerprint:null});
   rows.push(buttons);
  }
  if(!rows.length)lines.push(t[14]);
 }catch{lines.push(t[12])}
 return {payload:{text:lines.join("\n\n"),reply_markup:{inline_keyboard:rows}},offers};
}
export function watchAlertPayload(row,lang){
 const t=alertWords(lang),kind={price:4,relisted:5,auction:6,highest_bid:7,ending_soon:8};
 if(!Object.hasOwn(kind,row?.kind)||!validId(row.id)||!nameOk(row.name)||!amountOk(row.amount))throw Error("Invalid alert");
 const source=["price","relisted"].includes(row.kind)?"product":"auction";
 if(row.kind==="price"&&!amountOk(row.previous))throw Error("Missing previous price");
 const text=["Freegment",t[kind[row.kind]],row.name];
 if(row.kind==="price")text.push(row.previous+" → "+row.amount+" GRAM");
 else if(row.kind!=="ending_soon")text.push(row.amount+" GRAM");
 if(row.kind==="ending_soon"){
  if(!Number.isSafeInteger(row.ends)||row.ends<=0||row.ends>4102444800)throw Error("Invalid deadline");
  text.push(new Date(row.ends*1000).toISOString().slice(0,16).replace("T"," ")+" UTC");
 }
 return {text:text.join("\n"),link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[
  [{text:t[11],url:url(source,row.id)}],[{text:menuWords(lang)[2],url:"https://t.me/FgmtBot?start=subscriptions"}]
 ]}};
}

// Single existing polling consumer. No retry after any attempted send; an unknown result remains uncertain.
export async function deliverWatchAlert({rpc,tg,allowed,langFor}){
 await rpc("v4_ops_customer_watch_scan",{});
 const row=await rpc("v4_ops_customer_watch_claim",{});
 if(!row)return false;
 if(typeof row.key!=="string"||!validId(row.lease))throw Error("Invalid alert lease");
 let outcome="uncertain",message=null;
 try{
  if(!/^[1-9][0-9]{0,19}$/.test(row.chat_id)||!await allowed(row.chat_id))outcome="suppressed";
  else{
   const payload=watchAlertPayload(row,await langFor(row.chat_id));
   if(await rpc("v4_ops_customer_watch_authorize",{p_key:row.key,p_lease:row.lease})!==true)outcome="suppressed";
   else{
    const result=await tg("sendMessage",{chat_id:row.chat_id,...payload});
    const id=result.data?.result?.message_id;
    if(result.status===200&&result.data?.ok===true&&Number.isSafeInteger(id)&&id>0){outcome="sent";message=String(id)}
    else if([400,401,403,404,429].includes(result.status)&&result.data?.ok===false)outcome="failed";
   }
  }
 }catch{}
 if(await rpc("v4_ops_customer_watch_finish",{p_key:row.key,p_lease:row.lease,p_result:outcome,p_message:message})!==true)throw Error("Alert reconciliation required");
 return outcome==="sent";
}
