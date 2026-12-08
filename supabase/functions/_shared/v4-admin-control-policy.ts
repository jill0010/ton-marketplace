export type Operation = "checkout" | "listing" | "rate" | "negotiation";
const categories = ["username","phone_number","gift"];
export function validControlScope(scope:unknown):scope is string {
 return typeof scope==="string" && (["all","checkout","listing","rate","negotiation",...categories].includes(scope)||/^item:0:[0-9a-f]{64}$/.test(scope));
}
export function controlAllows(paused:unknown,operation:Operation,kind?:unknown,item?:unknown,anchored=false):boolean {
 if(!Array.isArray(paused)||paused.length>1000||!paused.every(validControlScope))return false;
 if(operation!=="rate"&&(typeof kind!=="string"||!categories.includes(kind)||typeof item!=="string"||!/^0:[0-9a-f]{64}$/.test(item)))return false;
 return !paused.includes("all")&&!paused.includes(operation)&&
  !(anchored&&paused.includes("rate"))&&
  !(typeof kind==="string"&&paused.includes(kind))&&
  !(typeof item==="string"&&paused.includes("item:"+item));
}
