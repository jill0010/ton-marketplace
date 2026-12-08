export const AD_LANGUAGES=["en","ru","ja","fr","es","zh","zh-TW","ar"] as const;
export const AD_PLACEMENTS=["L1","L2","L3","R1","R2","R3","mobile"] as const;
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function languages(v:unknown):string[]{
 if(!Array.isArray(v)||v.length<1||v.length>8||new Set(v).size!==v.length||v.some(x=>typeof x!=="string"||!AD_LANGUAGES.some(l=>l===x)))throw Error("Invalid target languages");
 return v;
}
export function safeTarget(v:unknown,allowInternal=false):string{
 if(typeof v!=="string"||v.length>1024||/[\s\\\u0000-\u001f]/u.test(v))throw Error("Invalid link");
 if(allowInternal&&["/","/ads","/premium","/assets","/about","/support"].includes(v))return v;
 const u=new URL(v);
 if(u.protocol!=="https:"||u.username||u.password||u.port||!u.hostname.includes(".")||/^\d+(?:\.\d+)+$/.test(u.hostname)||/\.(local|internal|localhost|test|invalid)$/.test(u.hostname))throw Error("HTTPS public link required");
 return u.href;
}
export function amountNano(v:unknown):string{
 if(typeof v!=="string"||!/^[1-9][0-9]{0,15}$/.test(v)||BigInt(v)>1000000000000000n)throw Error("Invalid amount");
 return v;
}
export function contentFields(v:Record<string,unknown>,official=false){
 const title=typeof v.title==="string"?v.title.trim():"",description=typeof v.description==="string"?v.description.trim():"";
 if(!title||title.length>80||description.length>180)throw Error("Invalid title or description");
 return {title,description,target_url:safeTarget(v.target_url,official),languages:languages(v.languages)};
}
export function matchesLanguage(target:string[],language:string):boolean{return AD_LANGUAGES.some(l=>l===language)&&target.includes(language);}
