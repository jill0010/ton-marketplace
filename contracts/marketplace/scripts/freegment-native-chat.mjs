import {copy} from "./freegment-customer-copy.mjs";
import {menuWords,validLanguage} from "./freegment-smart-menu.mjs";
// Telegram native chat selection; this is not a listing or payment path.
export const nativeChatRights=Object.freeze({is_anonymous:false,can_manage_chat:true,can_delete_messages:false,can_manage_video_chats:false,can_restrict_members:false,can_promote_members:false,can_change_info:false,can_invite_users:false,can_post_messages:false,can_edit_messages:false,can_pin_messages:false,can_manage_topics:false,can_post_stories:false,can_edit_stories:false,can_delete_stories:false});
const types={701:"channel",702:"supergroup"};
const validId=n=>Number.isSafeInteger(n)&&n>0;
export function nativeSelector(lang){
 const c=(key,legacy)=>copy(lang,key,legacy);
 const button=(text,id,channel)=>({text,request_chat:{request_id:id,chat_is_channel:channel,chat_has_username:true,chat_is_created:true,user_administrator_rights:nativeChatRights,bot_administrator_rights:nativeChatRights,request_title:true,request_username:true}});
 return {text:c("selectAssets","Select public assets you own. Telegram selects one chat at a time; use the buttons again to add more. Minimum administrator access only. Imports create drafts, not listings. / 请选择本人拥有的公开资产。Telegram 每次选择一个，点击下方按钮可继续添加。仅请求最低管理员权限，导入为草稿，不会自动上架。"),reply_markup:{keyboard:[[button(c("channel","Public channel / 公开频道"),701,true)],[button(c("group","Public group / 公开群组"),702,false)],[{text:validLanguage(lang)?menuWords(lang)[7]:"Menu / 主菜单"}]],resize_keyboard:true,one_time_keyboard:false,is_persistent:true}};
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

// Report only the server-verified handle/type and actual RPC outcome. Keep the chooser available.
export function nativeImportReply(asset,result,lang){
 const c=(key,legacy)=>copy(lang,key,legacy);
 const valid=asset&&/^[a-z0-9_]{1,32}$/.test(asset.p_username??"")&&["channel","supergroup"].includes(asset.p_type);
 const ok=valid&&(result==="imported"||result==="already_saved");
 const kind=asset?.p_type==="supergroup"?c("group","Public group / 公开群组"):c("channel","Public channel / 公开频道");
 const text=ok?kind+" · @"+asset.p_username+"\n"+(result==="imported"?c("draftSaved","Draft saved / 草稿已保存"):c("alreadySaved","Already saved; unchanged / 已保存，保持不变"))+"\n"+c("importAgain","Select another asset below, or return to the menu. Refresh My Usernames to view saved assets. / 点击下方继续导入，或返回主菜单。刷新我的用户名即可查看。"):result==="not_linked"?c("importDenied","Session or import permission unavailable. Verify your account on Freegment. / 会话或导入权限不可用，请在网站核验账号。"):result==="conflict"?c("conflict","Asset conflicts with an existing record. Contact support. / 资产与既有记录冲突，请联系客服。"):result==="limit"?c("rate","Asset limit reached. / 已达资产数量上限。"):c("importFailed","Import not confirmed. Check ownership, public username and Bot administrator access; retry using the buttons below. / 导入未确认，请核对所有权、公开用户名及 Bot 管理员权限，再点击下方按钮。");
 return {text,reply_markup:nativeSelector(lang).reply_markup,link_preview_options:{is_disabled:true}};
}
