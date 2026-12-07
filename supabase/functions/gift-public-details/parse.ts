// Only display fields from explicitly labelled public gift tables.
export const rawAddress = (v: unknown): string | null =>
  typeof v === "string" && /^-?\d{1,3}:[a-f0-9]{64}$/i.test(v) ? v.toLowerCase() : null;
export const publicAddress = (v: unknown): string | null =>
  rawAddress(v) ?? (typeof v === "string" && /^[EU][Qf][A-Za-z0-9_-]{46}$/.test(v) ? v : null);
export function plain(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;|&#xA0;|&#8239;|&#x202f;/gi," ")
    .replace(/&amp;/g,"&").replace(/&#44;/g,",").replace(/\s+/g," ").trim();
}
export function cells(html: string): string[][] {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(r =>
    [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>c[1]));
}
export function addressIn(html: string): string | null {
  const matches = html.match(/(?:-?\d{1,3}:[a-f0-9]{64}|[EU][Qf][A-Za-z0-9_-]{46})(?![a-z0-9_-])/gi) ?? [];
  const values = [...new Set(matches.map(publicAddress).filter(Boolean))];
  return values.length === 1 ? values[0] : null;
}
export function issuedFrom(html: string): string | null {
  for (const row of cells(html)) {
    if (row.length !== 2 || !/^(quantity|issued)$/i.test(plain(row[0]))) continue;
    const match=plain(row[1]).match(/^([\d, ]+?)\s*(?:of|\/)\s*([\d, ]+?)(?:\s+issued)?$/i);
    if (match) {
      const a=match[1].replace(/[ ,]/g,""), b=match[2].replace(/[ ,]/g,"");
      if (/^\d{1,12}$/.test(a) && /^\d{1,12}$/.test(b) && BigInt(a)<=BigInt(b) && BigInt(b)>0n) return a+" of "+b;
    }
  }
  return null;
}
export type HistoryRow = {id:string; address:string; timestamp:number|null; dateLabel:string|null; amount:string|null; kind:"sale"|"transfer"; source:"toncenter"|"fragment"};
export function fragmentFields(html: string) {
  let owner:string|null=null;
  for(const row of cells(html)){
    if(row.length===2 && /^owner$/i.test(plain(row[0]))) { owner=addressIn(row[1]);break; }
  }
  const history:HistoryRow[]=[];
  // Restrict to the table immediately following the explicit history heading.
  const heading=html.match(/<h[1-6]\b[^>]*>\s*Ownership History\s*<\/h[1-6]>/i);
  if(heading && heading.index!==undefined){
    const table=html.slice(heading.index+heading[0].length).match(/<table\b[^>]*>[\s\S]*?<\/table>/i)?.[0];
    if(table){
      const rows=cells(table);
      const header=rows.findIndex(r=>r.length===3 && /^sale price$/i.test(plain(r[0])) && /^date$/i.test(plain(r[1])) && /^buyer$/i.test(plain(r[2])));
      if(header>=0) for(const row of rows.slice(header+1)){
        if(row.length!==3)continue;
        const address=addressIn(row[2]), dateLabel=plain(row[1]);
        const price=plain(row[0]).replace(/,/g,"").trim();
        if(!address||!/^\d{1,2} [A-Za-z]{3,9} \d{4}(?: at \d{2}:\d{2})?$/.test(dateLabel))continue;
        const transfer=/^Transferred$/i.test(price);
        // Fragment's explicitly labelled Sale price column is in native currency.
        const amount=transfer?null:/^\d{1,18}(?:\.\d{1,9})?$/.test(price)?price:null;
        if(!transfer&&!amount)continue;
        history.push({id:"fragment:"+dateLabel+":"+address+":"+price,address,timestamp:null,dateLabel,amount,kind:transfer?"transfer":"sale",source:"fragment"});
      }
    }
  }
  return {owner,issued:issuedFrom(html),history};
}
export function giftSlug(metadata: Record<string,unknown>, title:string, image:unknown, chainBacked:boolean):string|null {
  const valid=(s:string)=>/^[a-z][a-z0-9_-]{0,100}-\d{1,12}$/i.test(s);
  for(const input of [metadata.telegram_url,image,metadata.animated_url]){
    if(typeof input!=="string")continue;
    try{
      const url=new URL(input);
      if(url.protocol!=="https:"||url.username||url.password||url.port)continue;
      const m=url.hostname==="t.me"?url.pathname.match(/^\/nft\/([^/]+)\/?$/):
        url.hostname==="nft.fragment.com"?url.pathname.match(/^\/gift\/([^/.]+)(?:\.(?:lottie\.json|json|tgs|webp|(?:medium\.|small\.)?jpg|png))?$/i):null;
      if(m&&valid(m[1]))return m[1];
    }catch{/* invalid URL */}
  }
  const m=title.match(/^([A-Za-z][A-Za-z0-9 '\u2019-]{0,100})\s+#(\d{1,12})$/);
  return m&&(chainBacked||valid(m[1].replace(/[^a-z0-9]/gi,"")+"-"+m[2]))?m[1].replace(/[^a-z0-9]/gi,"")+"-"+m[2]:null;
}

export function slugFromTitle(title:string):string|null {
  const m=title.match(/^([A-Za-z][A-Za-z0-9 '\u2019-]{0,100})\s+#(\d{1,12})$/);
  return m?m[1].replace(/[^a-z0-9]/gi,"")+"-"+m[2]:null;
}
export function identityMatches(html:string,slug:string):boolean{
  // Reject homepage redirects, unrelated gifts and soft-404 responses.
  const titles=[...html.matchAll(/<(?:title|h1)\b[^>]*>([\s\S]*?)<\/(?:title|h1)>/gi)].map(m=>plain(m[1]));
  for(const tag of html.match(/<meta\b[^>]*>/gi)??[]){
    if(!/(?:property|name)=["']og:title["']/i.test(tag))continue;
    const title=tag.match(/content=["']([^"']+)["']/i)?.[1];
    if(title)titles.push(plain(title));
  }
  return titles.some(t=>slugFromTitle(t.replace(/\s*[-|]\s*Telegram.*$/i,"").trim())?.toLowerCase()===slug.toLowerCase());
}
export function telegramFields(html:string,slug:string){
  if(!identityMatches(html,slug))throw Error("telegram gift identity mismatch");
  let owner:string|null=null, ownerAddress:string|null=null, nftAddress:string|null=null;
  const attributes:Record<string,string>={};
  for(const row of cells(html)){
    if(row.length!==2)continue;
    const key=plain(row[0]).toLowerCase(), value=plain(row[1]);
    if(key==="owner"){
      ownerAddress=addressIn(row[1]);
      // Telegram may publish a display name rather than a wallet address.
      owner=ownerAddress??(value&&value.length<=150?value:null);
    }
    if(["nft address","gift address","nft contract","contract address"].includes(key))nftAddress=addressIn(row[1]);
    if(["model","backdrop","symbol"].includes(key)&&value&&value.length<=160)attributes[key]=value;
  }
  // Explicit explorer link labelled as the NFT, never an arbitrary owner link.
  for(const a of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)){
    if(!/^(view nft on (?:ton|blockchain)|view on blockchain|nft address|gift address|view nft)$/i.test(plain(a[2])))continue;
    const href=a[1].match(/href=["']([^"']+)["']/i)?.[1];
    if(!href)continue;
    try{const u=new URL(href);if(u.protocol==="https:"&&["tonviewer.com","tonscan.org","ton.cx"].includes(u.hostname))nftAddress??=addressIn(u.pathname);}catch{/* ignore */}
  }
  return {owner,ownerAddress,nftAddress,issued:issuedFrom(html),attributes};
}
