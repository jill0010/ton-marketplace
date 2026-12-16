// Telegram native chat selection; this is not a listing or payment path.
export const nativeChatRights=Object.freeze({is_anonymous:false,can_manage_chat:true,can_delete_messages:false,can_manage_video_chats:false,can_restrict_members:false,can_promote_members:false,can_change_info:false,can_invite_users:false,can_post_messages:false,can_edit_messages:false,can_pin_messages:false,can_manage_topics:false,can_post_stories:false,can_edit_stories:false,can_delete_stories:false});
const types={701:"channel",702:"supergroup"};
const validId=n=>Number.isSafeInteger(n)&&n>0;
export function nativeSelector(){
 const button=(text,id,channel)=>({text,request_chat:{request_id:id,chat_is_channel:channel,chat_has_username:true,chat_is_created:true,user_administrator_rights:nativeChatRights,bot_administrator_rights:nativeChatRights,request_title:true,request_username:true}});
 return {text:"Select a public channel or group you own. Only minimum administrator access is requested. Import creates a draft, never a listing. / 请选择本人拥有的公开频道或群组。仅请求最低管理员权限，导入为草稿，不会自动上架。",reply_markup:{keyboard:[[button("Channel / 频道",701,true)],[button("Group / 群组",702,false)]],resize_keyboard:true,one_time_keyboard:true}};
}
export async function verifyNativeChat(message,botId,read){
 const share=message?.chat_shared,actor=message?.from?.id,expected=types[share?.request_id];
 if(!expected||!validId(actor)||message.from.is_bot===true||message.chat?.type!=="private"||message.chat.id!==actor||!validId(botId)||!Number.isSafeInteger(share.chat_id)||share.chat_id>=0)return null;
 const chat=await read("getChat",{chat_id:share.chat_id});
 if(chat?.id!==share.chat_id||chat.type!==expected||typeof chat.username!=="string"||!/^[A-Za-z0-9_]{1,32}$/.test(chat.username))return null;
 const username=chat.username.toLowerCase();
 const named=await read("getChat",{chat_id:"@"+username});
 if(named?.id!==chat.id||named.type!==expected||named.username?.toLowerCase()!==username)return null;
 const [bot,owner]=await Promise.all([read("getChatMember",{chat_id:chat.id,user_id:botId}),read("getChatMember",{chat_id:chat.id,user_id:actor})]);
 if(bot?.status!=="administrator"||bot.user?.id!==botId||owner?.status!=="creator"||owner.user?.id!==actor)return null;
 return {p_id:String(actor),p_chat:String(chat.id),p_type:expected,p_username:username,p_title:typeof chat.title==="string"?chat.title.slice(0,255):""};
}
