import type {Language} from "./language-context"
const index:Record<Language,number>={en:0,ru:1,zh:2,"zh-TW":3,ar:4,es:5,fr:6,ja:7}
const labels={
  back:["Back","Назад","返回上一页","返回上一頁","رجوع","Volver","Retour","前のページへ"],
  sale:["For sale","Продаётся","出售中","出售中","للبيع","En venta","En vente","販売中"],
  auction:["On auction","Аукцион","拍卖中","拍賣中","مزاد","Subasta","Enchères","競売中"],
  sold:["Sold","Продано","已售出","已售出","مباع","Vendido","Vendu","売却済み"],
  expired:["Ended","Завершено","已结束","已結束","انتهى","Finalizado","Terminé","終了"],
  watch:["Subscribe to updates","Подписаться на обновления","订阅更新","訂閱更新","الاشتراك في التحديثات","Suscribirse a las novedades","Suivre les mises à jour","更新情報を購読"],
  watching:["Subscribed","Подписка","已订阅","已訂閱","مشترك","Suscrito","Abonné","購読中"],
  salePrice:["Sell Price *","Цена продажи *","出售价格 *","出售價格 *","سعر البيع *","Precio de venta *","Prix de vente *","販売価格 *"],
  fixed:["* The owner of this asset is ready to sell it for this price without an auction.","* Владелец готов продать этот актив по указанной цене без аукциона.","* 所有者愿意按此价格直接出售该资产，无需拍卖。","* 擁有者願意按此價格直接出售該資產，無需拍賣。","* المالك مستعد لبيع هذا الأصل بالسعر المعروض دون مزاد.","* El propietario está dispuesto a vender este activo al precio indicado sin subasta.","* Le propriétaire est prêt à vendre cet actif au prix indiqué, sans enchères.","* 所有者はオークションを行わず、この価格でこの資産を販売する意向です。"],
  live:["* The price follows the current rate.","* Цена обновляется по курсу.","* 价格按有效汇率实时更新。","* 價格按有效匯率即時更新。","* يتغير السعر حسب سعر الصرف.","* El precio sigue el cambio actual.","* Le prix suit le taux en vigueur.","* 現在のレートに応じて価格が変動します。"],
  high:["Top bid","Лучшая ставка","最高出价","最高出價","أعلى عرض","Mejor puja","Meilleure offre","最高入札額"],
  step:["Bid step","Шаг","出价步长","出價步長","الزيادة","Incremento","Palier","入札単位"],
  minimum:["Min. bid","Мин. ставка","最低出价","最低出價","أقل عرض","Puja mín.","Offre min.","最低入札額"],
  rules:["How do auctions work?","Как проходит аукцион?","拍卖如何运作？","拍賣如何運作？","كيف يعمل المزاد؟","¿Cómo funciona la subasta?","Comment fonctionnent les enchères ?","オークションの仕組み"],
  trade:["Sale amount","Сумма сделки","成交价格","成交價格","سعر الصفقة","Precio final","Prix final","落札価格"],
  owner:["Owner","Владелец","所有者","所有者","المالك","Titular","Propriétaire","所有者"],
  bought:["Purchased on","Куплено","购于","購於","تاريخ الشراء","Comprado el","Acheté le","購入日時"],
  number:["Collectible Number","Коллекционный номер","收藏号码","收藏號碼","رقم قابل للاقتناء","Número coleccionable","Numéro de collection","コレクティブル番号"],
  numberUse:[
    "This collectible number can be used to create a Telegram account not tied to a SIM card.",
    "С этим коллекционным номером можно создать аккаунт Telegram без привязки к SIM-карте.",
    "此收藏号码可用于创建无需绑定 SIM 卡的 Telegram 账户。",
    "此收藏號碼可用於建立無需綁定 SIM 卡的 Telegram 帳戶。",
    "يمكن استخدام هذا الرقم القابل للاقتناء لإنشاء حساب تيليجرام غير مرتبط بشريحة SIM.",
    "Con este número coleccionable puedes crear una cuenta de Telegram sin vincularla a una tarjeta SIM.",
    "Ce numéro de collection permet de créer un compte Telegram sans le lier à une carte SIM.",
    "このコレクティブル番号を使うと、SIM カードに紐づかない Telegram アカウントを作成できます。"
  ],
  name:["Telegram username","Имя Telegram","Telegram 用户名","Telegram 用戶名","اسم تيليجرام","Usuario de Telegram","Nom Telegram","Telegram ユーザー名"],
  url:["Web address","Ссылка","网址","網址","الرابط","Enlace","Adresse web","ウェブアドレス"],
  ownership:["Ownership","Владение","所有权","所有權","الملكية","Propiedad","Propriété","所有権"],
  verified:["Verified","Проверено","已验证","已驗證","موثّق","Verificada","Vérifiée","確認済み"],
  unknown:["Unverified","Не проверено","未验证","未驗證","غير موثّق","Sin verificar","Non vérifiée","未確認"],
  buy:["Buy","Купить","购买","購買","شراء","Comprar","Acheter","購入"],
  bid:["Place bid","Сделать ставку","出价","出價","مزايدة","Pujar","Enchérir","入札する"],
  offer:["Make offer","Предложить цену","匿名议价","匿名議價","عرض مجهول","Negociar","Faire une offre","匿名で交渉"],
  contact:["Contact seller","Написать продавцу","联系卖家","聯絡賣家","راسل البائع","Contactar","Contacter","出品者に連絡"],
  share:["Share & earn","Поделиться","分享赚收益","分享賺收益","شارك واربح","Compartir y ganar","Partager et gagner","共有で報酬"],
  left:["Ends in","Осталось","剩余时间","剩餘時間","المتبقي","Tiempo restante","Temps restant","残り時間"],
  days:["days","д","天","天","ي","d","j","日"],
  history:["Ownership history","История владения","所有权历史","所有權歷史","سجل الملكية","Historial de propiedad","Historique de propriété","所有履歴"],
  bids:["Bid history","История ставок","出价历史记录","出價歷史記錄","سجل المزايدات","Historial de pujas","Historique des enchères","入札履歴"],
  price:["Price","Цена","价格","價格","السعر","Precio","Prix","価格"],
  date:["Date","Дата","日期","日期","التاريخ","Fecha","Date","日付"],
  buyer:["Buyer","Покупатель","买家","買家","المشتري","Comprador","Acheteur","購入者"],
  from:["From","Участник","来自","來自","من","De","De","入札者"],
  transfer:["Transferred","Передано","已转移","已轉移","نُقل","Transferido","Transféré","移転済み"],
  more:["Show more","Показать ещё","显示更多","顯示更多","عرض المزيد","Mostrar más","Afficher plus","さらに表示"],
} as const
export function usernameDaySuffix(language:Language,days:number){
  if(language==="en")return days===1?" day":" "+labels.days[0]
  return labels.days[index[language]]
}

export function usernameCopy(language:Language){return (key:keyof typeof labels|"buyFor")=>
  key==="buyFor"?(language==="en"?"Buy for":labels.buy[index[language]]):labels[key][index[language]]}
