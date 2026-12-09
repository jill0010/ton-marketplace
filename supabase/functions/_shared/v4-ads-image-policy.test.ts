import {validateAdPng,checkImageSafety,validateAdMedia,decodeAdGif,reviewAdMedia} from "./v4-ads-image-policy.ts";
import {checkAi} from "./v4-ads-external-policy.ts";
const png="iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==";
function equal(a:unknown,b:unknown){if(a!==b)throw Error(String(a)+" != "+String(b))}
Deno.test("bounded PNG rejects non-PNG and corrupt checksum",()=>{
 equal(validateAdPng(png),png);
 for(const bad of ["https://example.com/a.png",png.slice(0,-8),png.replace("FklE","FmlE"),"iVBORw0KGgo"+"A".repeat(65536)]){
  let rejected=false;try{validateAdPng(bad)}catch{rejected=true}if(!rejected)throw Error("Malformed image accepted");
 }
});
Deno.test("approved safety model and multimodal payload",async()=>{
 const mock=(expected:string,flagged:boolean)=>((input:RequestInfo|URL,init?:RequestInit)=>{
  equal(String(input),"https://api.openai.com/v1/moderations");const b=JSON.parse(String(init?.body));
  equal(b.model,expected);const image=b.input.find((x:{type:string})=>x.type==="image_url");
  equal(image.image_url.url,"data:image/png;base64,"+png);return Promise.resolve(Response.json({results:[{flagged}]}));
 }) as typeof fetch;
 equal(await checkImageSafety(png,"key",mock("omni-moderation-csam-latest",false)),"clear");
 equal(await checkImageSafety(png,"key",mock("omni-moderation-csam-latest",true)),"flagged");
 equal(await checkImageSafety(png,"",mock("omni-moderation-csam-latest",false)),"unavailable");
 equal(await checkAi("title","body","key",mock("omni-moderation-latest",false),png),"clear");
});

const gif="R0lGODlhAwACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQEKAAAACwAAAAAAwACAAAIBgABCBwYEAAh+QQFKAABACwAAAAAAwACAIEAAP8AAAAAAAAAAAAIBgABCBwYEAA7";
Deno.test("GIF decodes both frames and rejects corrupt or oversized images",()=>{
 equal(validateAdMedia(gif),gif);const frames=decodeAdGif(gif);equal(frames.length,2);
 equal(Array.from(frames[0].rgba.slice(0,4)).join(","),"255,0,0,255");
 equal(Array.from(frames[1].rgba.slice(0,4)).join(","),"0,0,255,255");
 const bytes=atob(gif);const huge=btoa(bytes.slice(0,6)+String.fromCharCode(255,255)+bytes.slice(8));
 for(const bad of [gif.slice(0,-4),huge,gif+"AAAA","R0lGODlh"+"A".repeat(262144)]){
  let rejected=false;try{validateAdMedia(bad)}catch{rejected=true}if(!rejected)throw Error("Malformed GIF accepted");
 }
});
Deno.test("all GIF frames must pass both providers",async()=>{
 let count=0;const request=((_input:RequestInfo|URL,init?:RequestInit)=>{
  const b=JSON.parse(String(init?.body));const image=b.input.find((x:{type:string})=>x.type==="image_url");
  equal(image.image_url.url.startsWith("data:image/png;base64,iVBORw0KGgo"),true);
  count++;return Promise.resolve(Response.json({results:[{flagged:false}]}));
 }) as typeof fetch;
 equal(await reviewAdMedia(gif,"title","body","csam","ai",request),"clear");equal(count,4);
 let flagged=0;const deny=(()=>Promise.resolve(Response.json({results:[{flagged:++flagged===2}]}))) as typeof fetch;
 equal(await reviewAdMedia(gif,"title","body","csam","ai",deny),"flagged");equal(flagged,2);
 equal(await reviewAdMedia(gif,"title","body","","ai",request),"unavailable");
});
