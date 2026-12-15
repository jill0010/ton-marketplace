// Exact-phrase offline dictionary only. Do not guess translations of unknown customer claims.
const rows=[
 ["Buy now","立即购买","立即購買","Купить сейчас","اشتر الآن","今すぐ購入","Acheter maintenant","Comprar ahora"],
 ["Learn more","了解更多","了解更多","Подробнее","اعرف المزيد","詳しく見る","En savoir plus","Más información"],
 ["Join our channel","加入我们的频道","加入我們的頻道","Присоединяйтесь к нашему каналу","انضم إلى قناتنا","チャンネルに参加","Rejoignez notre chaîne","Únete a nuestro canal"],
 ["Explore our collection","探索我们的系列","探索我們的系列","Посмотрите нашу коллекцию","استكشف مجموعتنا","コレクションを見る","Découvrez notre collection","Explora nuestra colección"],
 ["Beautiful gifts","精美礼物","精美禮物","Красивые подарки","هدايا جميلة","美しいギフト","De beaux cadeaux","Regalos hermosos"],
 ["Free shipping","免运费","免運費","Бесплатная доставка","شحن مجاني","送料無料","Livraison gratuite","Envío gratis"]
];
const langs=["en","zh","zh-TW","ru","ar","ja","fr","es"];
export function offlineCopy(title:string,description:string,lang:string){
 const i=langs.indexOf(lang);if(i<0)return null;
 const lookup=(s:string)=>s===""?"":rows.find(r=>r.includes(s))?.[i];
 const t=lookup(title),d=lookup(description);
 return t!==undefined&&d!==undefined?{title:t,description:d}:null;
}
export function reviewedCopy(title:string,description:string,row:unknown){
 if(!row||typeof row!=="object")return null;
 const r=row as {source_title?:unknown;source_description?:unknown;copy?:{title?:unknown;description?:unknown}};
 if(r.source_title!==title||r.source_description!==description||typeof r.copy?.title!=="string"||typeof r.copy?.description!=="string")return null;
 return {title:r.copy.title,description:r.copy.description};
}

export function blockedCopy(title:string,description:string,row:unknown){
 if(!row||typeof row!=="object")return false;
 const r=row as {source_title?:unknown;source_description?:unknown;copy?:{blocked?:unknown}};
 return r.source_title===title&&r.source_description===description&&r.copy?.blocked===true;
}
export function displayCopy(title:string,description:string,row:unknown,lang:string){
 if(blockedCopy(title,description,row))return {title,description,copy_status:"blocked" as const};
 const localized=reviewedCopy(title,description,row)??offlineCopy(title,description,lang);
 return localized?{...localized,copy_status:"translated" as const}:{title,description,copy_status:"original" as const};
}
