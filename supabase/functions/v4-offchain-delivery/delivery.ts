import {safeTelegramId} from "../v4-telegram-login/offchain-channel.ts";
type Result=Record<string,unknown>;
type Read=(method:"getChat"|"getChatMember",body:Record<string,unknown>)=>Promise<Result|null>;
export async function observeDelivery(chatId:number,username:string,seller:number,recipient:number,bot:number,read:Read){
 if(!Number.isSafeInteger(chatId)||chatId>=0||seller<=0||recipient<=0||seller===recipient)return "unknown";
 const chat=await read("getChat",{chat_id:chatId});
 if(!chat||safeTelegramId(chat.id)!==chatId||chat.type!=="channel"||typeof chat.username!=="string"||chat.username.toLowerCase()!==username)return "unknown";
 const admin=await read("getChatMember",{chat_id:chatId,user_id:bot});
 if(admin?.status!=="administrator"||safeTelegramId((admin.user as Result|undefined)?.id)!==bot)return "unknown";
 const [a,b]=await Promise.all([read("getChatMember",{chat_id:chatId,user_id:seller}),read("getChatMember",{chat_id:chatId,user_id:recipient})]);
 if(!a||!b||safeTelegramId((a.user as Result|undefined)?.id)!==seller||safeTelegramId((b.user as Result|undefined)?.id)!==recipient)return "unknown";
 if(a.status==="creator"&&b.status==="creator")return "unknown";
 if(b.status==="creator")return "recipient_owner";
 if(a.status==="creator")return "seller_owner";
 return "other_owner";
}
export function noticeText(kind:string,username:string,recipient:string,order:string){
 if(!/^[a-z0-9_]{1,32}$/.test(username)||!/^[a-z0-9_]{1,32}$/.test(recipient)||!/^[a-f0-9-]{36}$/.test(order))throw Error("Invalid notice");
 if(kind==="cancel")return "Channel order "+order+"\nCancellation review started. Stop transferring @"+username+". Do not deliver during review.\n频道订单 "+order+"\n取消复核已启动，请停止转移 @"+username+"，复核期间不要交付。";
 if(kind==="delivery")return "Channel order "+order+"\nTestnet rehearsal only: do not transfer a real asset. For the agreed test channel @"+username+" verify the intended recipient @"+recipient+" before the separate test handover.\n频道订单 "+order+"\n仅限测试演练，请勿转移真实资产。约定测试频道接收者 @"+recipient+"，测试频道 @"+username+"；另行确认后再测试交付。";
 throw Error("Invalid notice kind");
}
