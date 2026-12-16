// Read-only channel ownership check. All IDs originate from verified login or Telegram.
type TelegramResult = Record<string, unknown>;
export type PublicChatType="channel"|"supergroup";
export function isPublicChatType(value:unknown):value is PublicChatType{return value==="channel"||value==="supergroup"}
export function memberMatches(member:TelegramResult|null,id:number){return !!member&&safeTelegramId((member.user as TelegramResult|undefined)?.id)===id&&["creator","administrator","member","restricted","left","kicked"].includes(String(member.status))}
export type ChannelCheck={chat_type?:PublicChatType;username:string;status:"verified"|"bot_required"|"not_owner"|"unavailable";title?:string;chat_id?:string};
export function parseChannels(input:unknown):string[]|null{
 if(typeof input!=="string"||input.length>2048)return null;
 const handles=input.trim().split(/[\s,，;；]+/).filter(Boolean);
 if(!handles.length||handles.length>10)return null;
 const output:string[]=[];
 for(const handle of handles){
  const match=handle.match(/^(?:@|https:\/\/t\.me\/)?([A-Za-z0-9_]{1,32})\/?$/i);
  if(!match)return null;
  const username=match[1].toLowerCase();
  if(!output.includes(username))output.push(username);
 }
 return output;
}
export function safeTelegramId(value:unknown):number|null{
 const id=typeof value==="number"?value:typeof value==="string"&&/^-?[0-9]+$/.test(value)?Number(value):NaN;
 return Number.isSafeInteger(id)&&id!==0?id:null;
}
export async function telegramRead(token:string,method:"getMe"|"getChat"|"getChatMember",body:Record<string,unknown>,fetcher:typeof fetch=fetch):Promise<TelegramResult|null>{
 try{
  const r=await fetcher("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!r.ok)return null;
  const payload=await r.json();
  return payload?.ok===true&&payload.result&&typeof payload.result==="object"&&!Array.isArray(payload.result)?payload.result:null;
 }catch{return null}
}
export async function checkChannel(username:string,actorId:number,botId:number,read:(method:"getChat"|"getChatMember",body:Record<string,unknown>)=>Promise<TelegramResult|null>,allowGroups=false):Promise<ChannelCheck>{
 const unavailable:ChannelCheck={username,status:"unavailable"};
 const chat=await read("getChat",{chat_id:"@"+username});
 const id=safeTelegramId(chat?.id);
 if(!chat||!isPublicChatType(chat.type)||(!allowGroups&&chat.type!=="channel")||id===null||id>=0||typeof chat.username!=="string"||chat.username.toLowerCase()!==username)return unavailable;
 const bot=await read("getChatMember",{chat_id:id,user_id:botId});
 if(!memberMatches(bot,botId))return unavailable;
 if(bot?.status!=="administrator")return {username,status:"bot_required"};
 const actor=await read("getChatMember",{chat_id:id,user_id:actorId});
 if(!actor||!memberMatches(actor,actorId))return unavailable;
 if(actor.status!=="creator")return {username,status:"not_owner"};
 // This is a point-in-time observation, never listing or settlement authority.
 return {username,status:"verified",chat_type:chat.type,chat_id:String(id),title:typeof chat.title==="string"?chat.title.slice(0,255):undefined};
}

export function priceToNano(input:unknown):string|null{
 if(typeof input!=="string"||!/^\d{1,9}(?:\.\d{1,9})?$/.test(input))return null;
 const [whole,fraction=""]=input.split(".");
 const value=BigInt(whole)*1000000000n+BigInt(fraction.padEnd(9,"0"));
 return value>0n&&value<=999999999999999999n?value.toString():null;
}
export async function observeChannel(chatId:number,username:string,sellerId:number,botId:number,read:(method:"getChat"|"getChatMember",body:Record<string,unknown>)=>Promise<TelegramResult|null>,expectedType:unknown="channel"){
 if(!isPublicChatType(expectedType)||!Number.isSafeInteger(chatId)||chatId>=0||!Number.isSafeInteger(sellerId)||sellerId<=0||!Number.isSafeInteger(botId)||botId<=0)return "unavailable";
 const chat=await read("getChat",{chat_id:chatId});
 if(!chat||safeTelegramId(chat.id)!==chatId||chat.type!==expectedType)return "unavailable";
 if(typeof chat.username!=="string"||chat.username.toLowerCase()!==username)return "username_changed";
 const named=await read("getChat",{chat_id:"@"+username});
 if(!named||safeTelegramId(named.id)!==chatId||named.type!==expectedType||typeof named.username!=="string"||named.username.toLowerCase()!==username)return "unavailable";
 const bot=await read("getChatMember",{chat_id:chatId,user_id:botId});
 if(!bot||!memberMatches(bot,botId))return "unavailable";
 if(bot.status!=="administrator")return "bot_required";
 const seller=await read("getChatMember",{chat_id:chatId,user_id:sellerId});
 if(!seller||!memberMatches(seller,sellerId))return "unavailable";
 return seller.status==="creator"?"verified":"not_owner";
}
