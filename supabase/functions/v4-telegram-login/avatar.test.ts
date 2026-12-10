import {fetchOwnAvatar} from "./avatar.ts";
Deno.test("avatar uses only matching business bot and verified numeric ID",async()=>{
 const token="123:abcdefghijklmnopqrstuv",id="456";
 let calls=0;
 const mocked:typeof fetch=async(input,init)=>{
  calls++;const url=String(input);
  if(url.endsWith("/getUserProfilePhotos")){if(JSON.parse(String((init as {body?:unknown}|undefined)?.body)).user_id!==456)throw Error("wrong user");return Response.json({ok:true,result:{photos:[[{file_id:"abc",width:160,height:160,file_size:6}]]}})}
  if(url.endsWith("/getFile"))return Response.json({ok:true,result:{file_path:"photos/file_1.jpg"}});
  return new Response(new Uint8Array([255,216,255,0,255,217]));
 };
 if(await fetchOwnAvatar(token,"999",id,mocked)!==null||calls!==0)throw Error("wrong bot");
 const photo=await fetchOwnAvatar(token,"123",id,mocked);
 if(photo!=="data:image/jpeg;base64,/9j/AP/Z"||Number(calls)!==3||photo.includes(token))throw Error("photo");
});
Deno.test("avatar rejects non-photo file paths",async()=>{
 const mocked:typeof fetch=async(input)=>String(input).endsWith("/getUserProfilePhotos")?Response.json({ok:true,result:{photos:[[{file_id:"abc",width:160,height:160}]]}}):Response.json({ok:true,result:{file_path:"../secret.jpg"}});
 if(await fetchOwnAvatar("123:abcdefghijklmnopqrstuv","123","456",mocked)!==null)throw Error("unsafe path");
});
