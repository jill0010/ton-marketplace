export const offchainUploadTypes = [
  ["channel","频道"],
  ["supergroup","群组"],
  ["bot","Bot"],
] as const;
export type OffchainUploadType = typeof offchainUploadTypes[number][0];
export function parseOffchainUploadHandle(input:string):string|null {
  const result=input.trim().match(/^(?:@|https:\/\/t\.me\/)?([a-z0-9_]{1,32})\/?$/i);
  return result?result[1].toLowerCase():null;
}
export function validOffchainProposedPrice(input:string):boolean {
  if(input==="")return true;
  if(!/^\d{1,10}(?:\.\d{1,9})?$/.test(input))return false;
  const [a,b=""]=input.split(".");
  const nano=BigInt(a)*1000000000n+BigInt(b.padEnd(9,"0"));
  return nano>0n&&nano<=1000000000000000000n;
}
