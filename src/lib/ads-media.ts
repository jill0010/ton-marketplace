export function adMediaUrl(value?:string|null):string|undefined{
 if(!value)return;
 if(value.length<=65536&&/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value))return "data:image/png;base64,"+value;
 if(value.length<=262144&&/^R0lGOD(?:dh|lh)[A-Za-z0-9+/]*={0,2}$/.test(value))return "data:image/gif;base64,"+value;
}
export async function prepareAdMedia(file:File):Promise<string>{
 if(file.type==="image/gif"){
  if(file.size>196608)throw Error("GIF: maximum 192 KiB / GIF 最大 192 KiB");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.length<13||!["GIF87a","GIF89a"].includes(String.fromCharCode(...bytes.subarray(0,6))))throw Error("Invalid GIF / GIF 格式无效");
  const v=new DataView(bytes.buffer);if(v.getUint16(6,true)>480||v.getUint16(8,true)>270||!v.getUint16(6,true)||!v.getUint16(8,true))throw Error("GIF: maximum 480 × 270 / GIF 尺寸最大 480 × 270");
  let binary="";for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
 }
 if(file.size>5000000||!["image/png","image/jpeg","image/webp"].includes(file.type))throw Error("Choose PNG, JPEG, WebP (≤5 MB) or GIF / 请选择 PNG、JPEG、WebP（不超过5MB）或 GIF");
 const bmp=await createImageBitmap(file);
 try{
  const scale=Math.min(1,480/bmp.width,270/bmp.height),canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.floor(bmp.width*scale));canvas.height=Math.max(1,Math.floor(bmp.height*scale));
  const ctx=canvas.getContext("2d");if(!ctx)throw Error("Canvas unavailable");ctx.drawImage(bmp,0,0,canvas.width,canvas.height);
  const png=canvas.toDataURL("image/png").split(",")[1];
  if(!adMediaUrl(png))throw Error("Image too detailed / 图片过大，请选择更简单的图片");
  return png;
 }finally{bmp.close()}
}
