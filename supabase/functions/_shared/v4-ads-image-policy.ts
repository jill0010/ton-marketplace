// Static bounded PNG only, no remote URLs, SVG or animated PNG.
export function validateAdPng(value:unknown):string{
 if(typeof value!=="string"||value.length<80||value.length>65536||!/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value))throw Error("Invalid PNG");
 const binary=atob(value);if(btoa(binary)!==value)throw Error("Invalid base64");
 const b=Uint8Array.from(binary,x=>x.charCodeAt(0)),v=new DataView(b.buffer);
 if(b.length<57||v.getUint32(0)!==0x89504e47||v.getUint32(4)!==0x0d0a1a0a)throw Error("Invalid PNG header");
 let p=8,header=false,data=false,end=false;
 while(p+12<=b.length){
  const len=v.getUint32(p),type=String.fromCharCode(...b.slice(p+4,p+8));
  if(len>b.length-p-12)throw Error("Truncated PNG");
  if(!header&&type!=="IHDR")throw Error("Missing IHDR");
  let crc=0xffffffff;for(let i=p+4;i<p+8+len;i++){crc^=b[i];for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  if((~crc>>>0)!==v.getUint32(p+8+len))throw Error("Invalid PNG checksum");
  if(type==="IHDR"){
   if(header||len!==13)throw Error("Invalid IHDR");
   const w=v.getUint32(p+8),h=v.getUint32(p+12);
   if(w<1||h<1||w>480||h>270||b[p+16]!==8||![2,6].includes(b[p+17])||b[p+18]!==0||b[p+19]!==0||b[p+20]!==0)throw Error("Unsupported PNG");
   header=true;
  }else if(type==="IDAT"){if(!len)throw Error("Empty IDAT");data=true;}
  else if(type==="IEND"){if(len!==0||!data||p+12!==b.length)throw Error("Invalid IEND");end=true;break;}
  else if(!["sRGB","pHYs","gAMA","cHRM","sBIT"].includes(type))throw Error("Unsupported PNG chunk");
  p+=len+12;
 }
 if(!end)throw Error("Missing IEND");
 return value;
}
export async function checkImageSafety(png:string,key:string,request:typeof fetch=fetch):Promise<"clear"|"flagged"|"unavailable">{
 if(!key)return "unavailable";
 try{
  validateAdPng(png);
  const r=await request("https://api.openai.com/v1/moderations",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),headers:{authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify({model:"omni-moderation-csam-latest",input:[{type:"image_url",image_url:{url:"data:image/png;base64,"+png}}]})});
  if(!r.ok)return "unavailable";
  const j=await r.json();if(!Array.isArray(j?.results)||j.results.length!==1||typeof j.results[0]?.flagged!=="boolean")return "unavailable";
  return j.results[0].flagged?"flagged":"clear";
 }catch{return "unavailable"}
}
