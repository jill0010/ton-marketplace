// Read-only public chat metadata. Called by the authenticated observer only.
type Chat = Record<string, unknown>;
export async function publicChatInfo(token:string,chat:Chat,request:typeof fetch=fetch){
 const id=chat.id, photo=chat.photo as Chat|undefined;
 async function api(method:"getFile"|"getChatMemberCount",body:Chat){
  try{
   const response=await request("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(2500)});
   if(!response.ok)return null;
   const data=await response.json();return data?.ok===true?data.result:null;
  }catch{return null}
 }
 async function avatar(){
  try{
   if(typeof photo?.small_file_id!=="string"||photo.small_file_id.length>512)return null;
   const file=await api("getFile",{file_id:photo.small_file_id});
   if(typeof file?.file_path!=="string"||!/^photos\/[A-Za-z0-9_-]+\.jpg$/.test(file.file_path)||(typeof file.file_size==="number"&&file.file_size>65536))return null;
   const response=await request("https://api.telegram.org/file/bot"+token+"/"+file.file_path,{redirect:"error",signal:AbortSignal.timeout(2500)});
   if(!response.ok||!response.body||Number(response.headers.get("content-length")??0)>65536)return null;
   const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536){await reader.cancel();return null}chunks.push(value)}}finally{reader.releaseLock()}
   const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
   if(size<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[size-2]!==255||bytes[size-1]!==217)return null;
   let binary="";for(const byte of bytes)binary+=String.fromCharCode(byte);
   return "data:image/jpeg;base64,"+btoa(binary);
  }catch{return null}
 }
 const [picture,count]=await Promise.all([avatar(),api("getChatMemberCount",{chat_id:id})]);
 return {avatar_data:picture,member_count:Number.isSafeInteger(count)&&count>=0?count:null,description:typeof chat.description==="string"?chat.description.slice(0,1024):null};
}
