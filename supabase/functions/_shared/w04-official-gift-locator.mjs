// Public page is an address locator only, never ownership or media evidence.
// Reuse the existing gift parser's exact name and labelled-field grammar.
import {identityMatches,cells,plain,addressIn} from "../gift-public-details/parse.ts";
const slugPattern=/^[a-z][a-z0-9]{0,100}-[0-9]{1,12}$/;
const fail=()=>{throw Error("W04_IDENTIFIER_HOLD")};
export function giftAddressFromPage(html,slug,normalizeAddress){
  if(!slugPattern.test(slug)||!identityMatches(html,slug))fail();
  const keys=new Set();
  function add(value){
    if(!value)fail();
    const raw=normalizeAddress(value);
    if(typeof raw!=="string"||!/^0:[0-9a-f]{64}$/.test(raw)||/^0:0{64}$/.test(raw))fail();
    keys.add(raw);
  }
  // Explicit NFT/contract address only; never use Owner's wallet or a
  // generic blockchain link. Multiple distinct labelled keys fail closed.
  for(const row of cells(html)){
    if(row.length===2&&["nft address","gift address","nft contract","contract address"].includes(plain(row[0]).toLowerCase()))add(addressIn(row[1]));
  }
  for(const a of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)){
    if(!/^(view nft on (?:ton|blockchain)|view on blockchain|nft address|gift address|view nft)$/i.test(plain(a[2])))continue;
    const href=a[1].match(/href=["']([^"']+)["']/i)?.[1];
    if(!href)fail();
    const u=new URL(href);
    if(u.protocol!=="https:"||u.username||u.password||u.port||!["tonviewer.com","tonscan.org","ton.cx"].includes(u.hostname))fail();
    add(addressIn(u.pathname));
  }
  if(keys.size!==1)fail();
  return "ton:nft:"+[...keys][0];
}
export function createOfficialGiftLocator({normalizeAddress,fetcher=fetch}){
  return async slug=>{
    try{
      if(typeof slug!=="string"||!slugPattern.test(slug))fail();
      const r=await fetcher("https://t.me/nft/"+slug,{redirect:"error",signal:AbortSignal.timeout(4000),headers:{accept:"text/html","accept-language":"en"}});
      if(!r.ok||!r.body)fail();
      const reader=r.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let total=0,html="";
      try{
        for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>1000000)fail();html+=decoder.decode(value,{stream:true});}
        html+=decoder.decode();
        return giftAddressFromPage(html,slug,normalizeAddress);
      }finally{await reader.cancel().catch(()=>{});}
    }catch{return fail();}
  };
}
