import {validateAdPng,checkImageSafety} from "./v4-ads-image-policy.ts";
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
