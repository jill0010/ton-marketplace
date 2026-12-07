// Only display fields from explicitly labelled public gift tables.
export const rawAddress = (v: unknown): string | null =>
  typeof v === "string" && /^-?\d{1,3}:[a-f0-9]{64}$/i.test(v) ? v.toLowerCase() : null;
export const publicAddress = (v: unknown): string | null =>
  rawAddress(v) ?? (typeof v === "string" && /^[EU][Qf][A-Za-z0-9_-]{46}$/.test(v) ? v : null);
export function plain(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi," ")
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
    const match=plain(row[1]).match(/^([\d, ]+)\s+(?:of|\/)\s+([\d, ]+)$/i)
      ?? plain(row[1]).match(/^([\d, ]+)\/([\d, ]+)$/);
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
      if(m&&valid(m[1]))return m[1].toLowerCase();
    }catch{/* invalid URL */}
  }
  const m=chainBacked?title.match(/^([A-Za-z][A-Za-z0-9 '\u2019-]{0,100})\s+#(\d{1,12})$/):null;
  return m?m[1].replace(/[^a-z0-9]/gi,"").toLowerCase()+"-"+m[2]:null;
}
