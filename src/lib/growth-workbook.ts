// Small, dependency-free OOXML workbook exporter. All strings are literal
// inline strings (never formulas); monetary values retain exact decimal text.
type Cell = string | number;
const enc = new TextEncoder();
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
function column(i:number):string {
 let s=""; for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s; return s;
}
function width(s:string):number { return Array.from(s).reduce((n,c)=>n+(c.codePointAt(0)!>255?2:1),0); }
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let k=0;k<8;k++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0;});
function crc32(b:Uint8Array){let n=0xffffffff;for(const v of b)n=(n>>>8)^crcTable[(n^v)&255];return (n^0xffffffff)>>>0;}
// ZIP stored entries: no compression dependency, data descriptors or ZIP64.
function archive(files:Record<string,string>):Uint8Array<ArrayBuffer>{
 const records=Object.entries(files).map(([name,body])=>({name:enc.encode(name),body:enc.encode(body)}));
 const localSize=records.reduce((n,r)=>n+30+r.name.length+r.body.length,0);
 const centralSize=records.reduce((n,r)=>n+46+r.name.length,0);
 const out=new Uint8Array(localSize+centralSize+22),d=new DataView(out.buffer);
 const u16=(o:number,v:number)=>d.setUint16(o,v,true),u32=(o:number,v:number)=>d.setUint32(o,v,true);
 let p=0,q=localSize;
 for(const r of records){
  const crc=crc32(r.body),len=r.body.length,n=r.name.length;
  u32(p,0x04034b50);u16(p+4,20);u16(p+6,0x800);u16(p+12,33);u32(p+14,crc);u32(p+18,len);u32(p+22,len);u16(p+26,n);out.set(r.name,p+30);out.set(r.body,p+30+n);
  u32(q,0x02014b50);u16(q+4,20);u16(q+6,20);u16(q+8,0x800);u16(q+14,33);u32(q+16,crc);u32(q+20,len);u32(q+24,len);u16(q+28,n);u32(q+42,p);out.set(r.name,q+46);
  p+=30+n+len;q+=46+n;
 }
 u32(q,0x06054b50);u16(q+8,records.length);u16(q+10,records.length);u32(q+12,centralSize);u32(q+16,localSize);return out;
}
export function makeWorkbook(rows:Cell[][]){
 if(!rows.length||!rows[0].length||rows[0].length>128||rows.length>10001||rows.some(r=>r.length!==rows[0].length))throw Error("导出数据范围无效");
 const cols=rows[0].map((_,i)=>Math.min(48,Math.max(12,...rows.map(r=>Math.max(...String(r[i]).split(/\r?\n/).map(width))+4))));
 const range="A1:"+column(cols.length-1)+rows.length;
 const data=rows.map((r,i)=>{
  const lines=Math.max(...r.map((v,j)=>String(v).split(/\r?\n/).reduce((n,s)=>n+Math.max(1,Math.ceil(width(s)/Math.max(1,cols[j]-4))),0)));
  const h=Math.min(409,Math.max(i===0?28:24,lines*17+8));
  return '<row r="'+(i+1)+'" ht="'+h+'" customHeight="1">'+r.map((v,j)=>{
   const address=column(j)+(i+1),style=i===0?1:2;
   if(typeof v==="number"&&Number.isSafeInteger(v)&&Math.abs(v)<1e15&&i>0)return '<c r="'+address+'" s="'+style+'"><v>'+v+'</v></c>';
   return '<c r="'+address+'" s="'+style+'" t="inlineStr"><is><t xml:space="preserve">'+xml(String(v))+'</t></is></c>';
  }).join("")+'</row>';
 }).join("");
 const sheet=declaration+'<worksheet xmlns="'+ns+'"><dimension ref="'+range+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="24"/><cols>'+cols.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" bestFit="1" customWidth="1"/>').join("")+'</cols><sheetData>'+data+'</sheetData><autoFilter ref="'+range+'"/></worksheet>';
 const styles=declaration+'<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7EBF0"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>'+["left","right","top","bottom"].map(s=>'<'+s+' style="thin"><color rgb="FFD0D5DD"/></'+s+'>').join("")+'<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
 return archive({
 "[Content_Types].xml":declaration+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
 "_rels/.rels":declaration+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
 "xl/workbook.xml":declaration+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Freegment" sheetId="1" r:id="rId1"/></sheets></workbook>',
 "xl/_rels/workbook.xml.rels":declaration+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
 "xl/styles.xml":styles,"xl/worksheets/sheet1.xml":sheet
 });
}
export function exportWorkbook(name:string,rows:Cell[][]){
 const url=URL.createObjectURL(new Blob([makeWorkbook(rows)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
 const link=document.createElement("a");link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
