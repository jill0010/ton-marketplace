import {units,USDT,usdtBalance,friendly,walletItems,purchaseHistory,parseGiftPage,giftAttributes,accountBalance} from "./detail.ts";
const a="0:"+"a".repeat(64),c="0:"+"b".repeat(64),o="0:"+"c".repeat(64),id="d".repeat(64);
const now=1800000000000;
Deno.test("exact balance, official USDT only, unsafe JS numbers rejected",()=>{
 if(units("41970000000",9)!=="41.97"||units("10000",6)!=="0.01"||units(9007199254740992,9)!==null)throw Error("bad decimal");
 if(usdtBalance({jetton:{address:USDT,decimals:6},balance:"10000"})!=="0.01"||usdtBalance({jetton:{address:c,decimals:6,symbol:"USDT"},balance:"10000"})!==null)throw Error("wrong token");
 if(accountBalance({address:c,balance:1},a)!==null||!friendly(a).startsWith("UQ"))throw Error("address binding");
});
Deno.test("wallet sample accepts only directly owned approved NFT, no fake total",()=>{
 const allow=[{asset_type:"username",collection_address:c,enabled:true,network:"-239"}];
 const item={address:a,verified:true,collection:{address:c},owner:{address:o},metadata:{name:"@example"}};
 const res=walletItems([item,item,{...item,address:id,owner:{address:c}}],o,allow);
 if(res?.groups.username.join()!=="@example"||res.omitted!==2)throw Error("wallet filtering");
 if(walletItems([item],o,allow,1)?.truncated!==true)throw Error("sample truncation");
});
Deno.test("display successful exact NFT purchase only",()=>{
 const purchase={type:"NftPurchase",status:"ok",NftPurchase:{nft:{address:a},buyer:{address:o},seller:{address:c},amount:{value:"49000000000",token_name:"TON"}}};
 const ev={event_id:id,timestamp:now/1000-1,in_progress:false,is_scam:false,actions:[purchase]};
 const res=purchaseHistory({events:[ev,ev,{...ev,event_id:"e".repeat(64),in_progress:true},{...ev,event_id:"f".repeat(64),actions:[{...purchase,status:"failed"}]}]},a,now);
 if(res?.sales.length!==1||res.sales[0].amount!=="49")throw Error("bad history");
 if(purchaseHistory({events:[ev]},c,now)?.sales.length!==0)throw Error("wrong asset");
});
Deno.test("gift page matches exact collectible, no holder inference",()=>{
 const html='<meta property="og:title" content="Evil Eye #11014"><table class="tgme_gift_table"><tr><th>Model</th><td>Cirrus <mark>3%</mark></td></tr><tr><th>Backdrop</th><td>Cappuccino <mark>1%</mark></td></tr><tr><th>Owner</th><td>Private</td></tr></table>';
 const gift=parseGiftPage(html,"evileye-11014");
 if(gift?.attributes.length!==2||gift.attributes[0].rarity!=="3%"||parseGiftPage(html,"evileye-2")||parseGiftPage(html,"other-11014"))throw Error("gift mismatch");
 if(giftAttributes({attributes:[{trait_type:"Model",value:"Cirrus",rarity_per_mille:30}]})[0]?.rarity!=="3%")throw Error("rarity");
});
