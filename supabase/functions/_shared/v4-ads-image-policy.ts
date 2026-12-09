import {checkAi} from "./v4-ads-external-policy.ts";
// Legacy PNG plus bounded GIF. No remote URLs or active content.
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
type Verdict="clear"|"flagged"|"unavailable";
async function screenPng(png:string,key:string,request:typeof fetch):Promise<Verdict>{
 if(!key)return "unavailable";
 try{
  const r=await request("https://api.openai.com/v1/moderations",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),headers:{authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify({model:"omni-moderation-csam-latest",input:[{type:"image_url",image_url:{url:"data:image/png;base64,"+png}}]})});
  if(!r.ok)return "unavailable";
  const j=await r.json();if(!Array.isArray(j?.results)||j.results.length!==1||typeof j.results[0]?.flagged!=="boolean")return "unavailable";
  return j.results[0].flagged?"flagged":"clear";
 }catch{return "unavailable"}
}

export async function checkImageSafety(png:string,key:string,request:typeof fetch=fetch):Promise<Verdict>{
 try{validateAdPng(png);return await screenPng(png,key,request)}catch{return "unavailable"}
}
function invalid():never{throw Error("Unsupported or malformed GIF")}
function decodeLzw(data:Uint8Array,min:number,size:number):Uint8Array{
 if(min<2||min>8||size<1||size>480*270)invalid();
 const clear=1<<min,end=clear+1,prefix=new Uint16Array(4096),suffix=new Uint8Array(4096),stack=new Uint8Array(4097),out=new Uint8Array(size);
 let bit=0,width=min+1,next=end+1,old=-1,first=0,pos=0,started=false;
 while(bit+width<=data.length*8){
  let code=0;for(let i=0;i<width;i++,bit++)code|=((data[bit>>3]>>(bit&7))&1)<<i;
  if(code===clear){started=true;width=min+1;next=end+1;old=-1;continue}
  if(!started)invalid();
  if(code===end){if(pos!==size)invalid();return out}
  if(old<0){if(code>=clear||pos>=size)invalid();out[pos++]=code;first=code;old=code;continue}
  const original=code;let n=0;
  if(code===next&&next<4096){stack[n++]=first;code=old}
  else if(code>=next)invalid();
  while(code>=clear){if(code<=end||code>=next||n>=4096)invalid();stack[n++]=suffix[code];code=prefix[code]}
  first=code;stack[n++]=first;if(pos+n>size)invalid();while(n)out[pos++]=stack[--n];
  if(next<4096){prefix[next]=old;suffix[next]=first;next++;if(next===(1<<width)&&width<12)width++}
  old=original;
 }
 return invalid();
}
type GifFrame={width:number;height:number;rgba:Uint8Array};
export function decodeAdGif(value:unknown):GifFrame[]{
 if(typeof value!=="string"||value.length<40||value.length>262144||!/^R0lGOD(?:dh|lh)[A-Za-z0-9+/]*={0,2}$/.test(value))invalid();
 const binary=atob(value);if(btoa(binary)!==value)invalid();
 const b=Uint8Array.from(binary,x=>x.charCodeAt(0));let p=6;
 const take=(n:number)=>{if(n<0||p+n>b.length)invalid();const r=b.subarray(p,p+n);p+=n;return r};
 const u8=()=>take(1)[0],u16=()=>{const r=take(2);return r[0]|r[1]<<8};
 const blocks=()=>{const a:number[]=[];while(true){const n=u8();if(!n)return Uint8Array.from(a);for(const v of take(n))a.push(v)}};
 const width=u16(),height=u16(),flags=u8(),bg=u8();u8();
 if(!width||!height||width>480||height>270)invalid();
 const palette=(f:number)=>f&128?take(3*(1<<((f&7)+1))):null;
 const global=palette(flags);if(global&&bg>=global.length/3)invalid();
 const canvas=new Uint8Array(width*height*4),frames:GifFrame[]=[];
 let gce:{delay:number;disposal:number;transparent:number|null}|null=null,loop=false,total=0,hasShortDelay=false;
 const fill=(left:number,top:number,w:number,h:number,transparent:boolean)=>{
  const color=global&&!transparent?[global[bg*3],global[bg*3+1],global[bg*3+2],255]:[0,0,0,0];
  for(let y=top;y<top+h;y++)for(let x=left;x<left+w;x++)canvas.set(color,(y*width+x)*4);
 };
 while(p<b.length){
  const tag=u8();
  if(tag===0x3b){if(p!==b.length||gce||!frames.length||(frames.length>1&&hasShortDelay)||total>15000)invalid();return frames}
  if(tag===0x21){
   const kind=u8();
   if(kind===0xf9){
    if(gce||u8()!==4)invalid();const f=u8(),delay=u16()*10,ti=u8();if(u8()!==0||(f&0xe2)!==0||(f>>2&7)>3)invalid();
    gce={delay,disposal:f>>2&7,transparent:f&1?ti:null};
   }else if(kind===0xff){
    if(loop||u8()!==11)invalid();const id=String.fromCharCode(...take(11));
    if(id!=="NETSCAPE2.0"&&id!=="ANIMEXTS1.0")invalid();
    const d=blocks();if(d.length!==3||d[0]!==1)invalid();loop=true;
   }else if(kind===0xfe){blocks()}else invalid();
   continue;
  }
  if(tag!==0x2c||frames.length>=12)invalid();
  const left=u16(),top=u16(),w=u16(),h=u16(),f=u8();
  if(!w||!h||left+w>width||top+h>height||(f&0x18)!==0)invalid();
  const colors=palette(f)??global;if(!colors)invalid();
  const min=u8(),data=blocks(),indices=decodeLzw(data,min,w*h);
  const control=gce??{delay:0,disposal:0,transparent:null};gce=null;
  if(control.transparent!==null&&control.transparent>=colors.length/3)invalid();
  total+=control.delay;if(control.delay<100)hasShortDelay=true;
  if(!frames.length&&(left!==0||top!==0||w!==width||h!==height||control.transparent!==null))invalid();
  const previous=control.disposal===3?canvas.slice():null;
  const rows:number[]=[];if(f&64){for(const [start,step] of [[0,8],[4,8],[2,4],[1,2]])for(let y=start;y<h;y+=step)rows.push(y)}else for(let y=0;y<h;y++)rows.push(y);
  let k=0;
  for(const y of rows)for(let x=0;x<w;x++){
   const color=indices[k++];if(color>=colors.length/3)invalid();if(color===control.transparent)continue;
   const at=((top+y)*width+left+x)*4;canvas[at]=colors[color*3];canvas[at+1]=colors[color*3+1];canvas[at+2]=colors[color*3+2];canvas[at+3]=255;
  }
  frames.push({width,height,rgba:canvas.slice()});
  if(control.disposal===2)fill(left,top,w,h,control.transparent!==null);
  if(previous)canvas.set(previous);
 }
 return invalid();
}
export function validateAdMedia(value:unknown):string{
 if(typeof value==="string"&&value.startsWith("R0lGOD")){decodeAdGif(value);return value}
 return validateAdPng(value);
}
function chunk(type:string,bytes:Uint8Array):Uint8Array{
 const out=new Uint8Array(12+bytes.length),v=new DataView(out.buffer);
 v.setUint32(0,bytes.length);out.set(new TextEncoder().encode(type),4);out.set(bytes,8);
 let crc=0xffffffff;for(let i=4;i<8+bytes.length;i++){crc^=out[i];for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 v.setUint32(8+bytes.length,~crc>>>0);return out;
}
async function framePng(frame:GifFrame):Promise<string>{
 const {width,height,rgba}=frame,ihdr=new Uint8Array(13),v=new DataView(ihdr.buffer);
 v.setUint32(0,width);v.setUint32(4,height);ihdr[8]=8;ihdr[9]=6;
 const stride=width*4,raw=new Uint8Array((stride+1)*height);
 for(let y=0;y<height;y++)raw.set(rgba.subarray(y*stride,(y+1)*stride),y*(stride+1)+1);
 const compressed=new Uint8Array(await new Response(new Response(raw).body!.pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
 const parts=[Uint8Array.of(137,80,78,71,13,10,26,10),chunk("IHDR",ihdr),chunk("IDAT",compressed),chunk("IEND",new Uint8Array(0))];
 let binary="";for(const part of parts)for(let i=0;i<part.length;i+=8192)binary+=String.fromCharCode(...part.subarray(i,i+8192));
 return btoa(binary);
}
async function allFrames(frames:string[],check:(p:string)=>Promise<Verdict>):Promise<Verdict>{
 for(let i=0;i<frames.length;i+=4){
  const results=await Promise.all(frames.slice(i,i+4).map(check));
  if(results.includes("flagged"))return "flagged";
  if(results.some(x=>x!=="clear"))return "unavailable";
 }
 return "clear";
}
// Every composited frame must pass both existing static-image screening stages.
export async function reviewAdMedia(media:string,title:string,description:string,csamKey:string,aiKey:string,request:typeof fetch=fetch):Promise<Verdict>{
 if(!csamKey||!aiKey)return "unavailable";
 try{
  const frames=media.startsWith("R0lGOD")?await Promise.all(decodeAdGif(media).map(framePng)):[validateAdPng(media)];
  const first=await allFrames(frames,p=>screenPng(p,csamKey,request));if(first!=="clear")return first;
  return await allFrames(frames,p=>checkAi(title,description,aiKey,request,p));
 }catch{return "unavailable"}
}
