import {publicChatInfo} from "./public-chat-info.ts";
import {assertEquals,assert} from "jsr:@std/assert@1";
const token="123456:FAKE_TOKEN_FOR_OFFLINE_TEST";
Deno.test("public metadata returns bounded JPEG data, member count and public description without credentials",async()=>{
 const calls:string[]=[];
 const fake:typeof fetch=async(input,init)=>{
  const url=String(input);calls.push(url);
  assertEquals(init && "redirect" in init ? init.redirect : undefined,"error");
  if(url.endsWith("/getChatMemberCount"))return Response.json({ok:true,result:42});
  if(url.endsWith("/getFile"))return Response.json({ok:true,result:{file_path:"photos/file_1.jpg",file_size:4}});
  if(url.endsWith("/photos/file_1.jpg"))return new Response(new Uint8Array([255,216,255,217]));
  throw Error("Unexpected URL");
 };
 const info=await publicChatInfo(token,{id:-100123,photo:{small_file_id:"photo"},description:"Public channel"},fake);
 assertEquals(info.member_count,42);
 assertEquals(info.description,"Public channel");
 assertEquals(info.avatar_data,"data:image/jpeg;base64,/9j/2Q==");
 assert(!JSON.stringify(info).includes(token));
 assertEquals(calls.length,3);
});
Deno.test("unavailable public info is omitted, invalid file path never downloaded",async()=>{
 let calls=0;
 const fake:typeof fetch=async(input)=>{
  calls++;
  if(String(input).endsWith("/getFile"))return Response.json({ok:true,result:{file_path:"../private.jpg"}});
  return new Response(null,{status:403});
 };
 const info=await publicChatInfo(token,{id:-100123,photo:{small_file_id:"photo"},description:"x".repeat(2000)},fake);
 assertEquals(info.avatar_data,null);
 assertEquals(info.member_count,null);
 assertEquals(info.description?.length,1024);
 assertEquals(calls,2);
});
Deno.test("invalid image content and oversized downloads fail closed",async()=>{
 const fake:typeof fetch=async(input)=>{
  const url=String(input);
  if(url.endsWith("/getChatMemberCount"))return Response.json({ok:true,result:0});
  if(url.endsWith("/getFile"))return Response.json({ok:true,result:{file_path:"photos/file_1.jpg"}});
  return new Response(new Uint8Array(65537));
 };
 const info=await publicChatInfo(token,{id:-100123,photo:{small_file_id:"photo"}},fake);
 assertEquals(info.avatar_data,null);
 assertEquals(info.member_count,0);
 assertEquals(info.description,null);
});
