// Official channel templates. Telegram emoji IDs are strings (not JS numbers).
export const broadcastEmoji=Object.freeze({
 brand:["6118310857387549541","®️"],sale:["6116324950409225872","🏷"],auction:["6118612428516239910","🔨"],clock:["6118557276841189408","⌛️"],sold:["6115963571860939622","✅"]
});
const esc=s=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
export function remainingTime(deadline,now=Date.now()){
 if(deadline==null)return "";
 if(!Number.isSafeInteger(deadline)||deadline<=0)throw Error("Invalid expiry");
 const seconds=Math.floor((deadline*1000-now)/1000);
 if(seconds<=0)throw Error("Listing expired");
 const d=Math.floor(seconds/86400),h=Math.floor(seconds/3600)%24,m=Math.floor(seconds/60)%60,s=seconds%60;
 return d?d+"d "+h+"h":h?h+"h "+m+"m":m+"m "+s+"s";
}
export function compactBroadcast(row,{custom=false,now=Date.now()}={}){
 const labels={listing:["For Sale","Price","sale"],auction:["Auction","Starting Price","auction"],sale:["Sold","Sale Price","sold"],auction_sold:["Auction Sold","Sale Price","sold"]};
 if(!Object.hasOwn(labels,row.kind)||typeof row.name!=="string"||!row.name.trim()||row.name.length>255||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(row.name)||typeof row.amount!=="string"||! /^(?:0|[1-9][0-9]{0,19})(?:\.[0-9]{1,9})?$/.test(row.amount)||!/[1-9]/.test(row.amount)||typeof row.url!=="string"||!/^https:\/\/freegment\.com\/(?:username\/[a-z0-9_]{1,32}|(?:product|auction)\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(row.url))throw Error("Invalid public listing notice");
 const [status,price,icon]=labels[row.kind];
 const categories={username:"Username",phone_number:"Number",number:"Number",gift:"Gift",channel:"Channel",group:"Group",bot:"Bot",asset:"Asset"};
 const category=Object.hasOwn(categories,row.type)?categories[row.type]:"Asset";
 const emoji=k=>{const [id,alt]=broadcastEmoji[k];return custom?'<tg-emoji emoji-id="'+id+'">'+alt+'</tg-emoji>':k==="brand"?"":alt};
 const countdown=["listing","auction"].includes(row.kind)?remainingTime(row.deadline,now):"";
 const brand=emoji("brand");
 const text=(brand?brand+" ":"")+'<b><a href="https://freegment.com">Freegment.com</a></b>\n\n'+
 '<b><i>'+status+'</i></b> '+emoji(icon)+(countdown?" "+emoji("clock")+" "+countdown:"")+"\n"+
 category+": <b>"+esc(row.name)+"</b>\n"+price+": <code>"+row.amount+"</code> GRAM";
 return {text,parse_mode:"HTML",reply_markup:{inline_keyboard:[[{text:"View Details / 查看详情",url:row.url}]]},link_preview_options:{is_disabled:true}};
}
export function customEmojiRejected(status,data){
 return status===400&&data?.ok===false&&typeof data.description==="string"&&/custom[ _-]?emoji|emoji[_ -]?id|tg-emoji/i.test(data.description);
}
