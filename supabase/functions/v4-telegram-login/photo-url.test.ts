import {telegramPhotoUrl} from "./photo-url.ts";
Deno.test("signed photo URL supports Telegram CDN and userpic formats only",()=>{
 for(const url of ["https://cdn4.telesco.pe/file/abc.jpg","https://cdn5.telegram-cdn.org/file/abc.jpg","https://t.me/i/userpic/320/abc_123.jpg"]){
  if(telegramPhotoUrl(url)!==url)throw Error("valid Telegram photo rejected");
 }
 for(const url of ["https://t.me/other","https://t.me/i/userpic/320/abc.jpg?x=1","https://cdn4.telesco.pe.evil.example/file/a.jpg","https://evil.example/file/a.jpg","http://cdn4.telesco.pe/file/a.jpg","https://x:password@cdn4.telesco.pe/file/a.jpg","https://cdn4.telesco.pe:444/file/a.jpg","data:image/svg+xml,test"]){
  if(telegramPhotoUrl(url)!==null)throw Error("unsafe URL accepted");
 }
});
