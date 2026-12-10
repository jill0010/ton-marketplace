export function telegramPhotoUrl(value:unknown):string|null{
 if(typeof value!=="string"||value.length>2048)return null;
 try{
  const u=new URL(value);
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash)return null;
  const cdn=/^cdn[0-9]*\.(?:telesco\.pe|telegram-cdn\.org)$/.test(u.hostname)&&u.pathname.startsWith("/file/");
  const userpic=u.hostname==="t.me"&&/^\/i\/userpic\/[0-9]{1,4}\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(u.pathname)&&!u.search;
  return (cdn||userpic)&&u.href.length<=2048?u.href:null;
 }catch{return null}
}
