// Fetch only the signed-in user's own photo via the configured business bot.
// Never return a Telegram file URL containing the bot credential.
export async function fetchOwnAvatar(token:string,clientId:string,telegramId:string,request:typeof fetch=fetch,diagnostic:(code:string)=>void=()=>{}):Promise<string|null>{
 const stop=(code:string)=>{diagnostic(code);return null};
 if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)||token.split(":")[0]!==clientId||!/^\d{1,19}$/.test(telegramId))return stop("AVATAR_BOT_INPUT_INVALID");
 const userId=Number(telegramId);if(!Number.isSafeInteger(userId)||userId<=0)return null;
 async function api(method:"getUserProfilePhotos"|"getFile",body:Record<string,unknown>){
  const r=await request("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(4000)});
  if(!r.ok)return stop("AVATAR_"+method.toUpperCase()+"_HTTP_"+r.status);
  const j=await r.json();return j?.ok===true?j.result:stop("AVATAR_"+method.toUpperCase()+"_REJECTED");
 }
 try{
  const p=await api("getUserProfilePhotos",{user_id:userId,limit:1});
  const sizes=p?.photos?.[0];if(!Array.isArray(sizes)||!sizes.length)return stop("AVATAR_NO_VISIBLE_PHOTOS");
  const photo=sizes.filter((v:Record<string,unknown>)=>v&&typeof v.file_id==="string"&&typeof v.width==="number"&&v.width>0&&v.width<=320&&typeof v.height==="number"&&v.height>0&&v.height<=320&&(v.file_size===undefined||(typeof v.file_size==="number"&&v.file_size<=65536))).sort((a,b)=>a.width-b.width)[0];
  if(!photo)return stop("AVATAR_NO_SMALL_PHOTO");
  const f=await api("getFile",{file_id:photo.file_id});
  if(typeof f?.file_path!=="string"||!/^photos\/[A-Za-z0-9_-]+\.jpg$/.test(f.file_path)||(typeof f.file_size==="number"&&f.file_size>65536))return stop("AVATAR_FILE_UNSUPPORTED");
  const image=await request("https://api.telegram.org/file/bot"+token+"/"+f.file_path,{redirect:"error",signal:AbortSignal.timeout(4000)});
  if(!image.ok||!image.body||Number(image.headers.get("content-length")??0)>65536)return stop("AVATAR_DOWNLOAD_UNAVAILABLE");
  const reader=image.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536){await reader.cancel();return null}chunks.push(value)}}finally{reader.releaseLock()}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
  if(size<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[size-2]!==255||bytes[size-1]!==217)return stop("AVATAR_IMAGE_NOT_JPEG");
  let binary="";for(let i=0;i<size;i++)binary+=String.fromCharCode(bytes[i]);
  return "data:image/jpeg;base64,"+btoa(binary);
 }catch{return stop("AVATAR_REQUEST_FAILED")}
}
