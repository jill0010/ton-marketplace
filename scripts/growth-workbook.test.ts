import {makeWorkbook} from "../src/lib/growth-workbook.ts";
Deno.test("Growth workbook ZIP entries, styles, exact text and no formula injection",()=>{
 const bytes=makeWorkbook([["活动编号","金额（TON）","名称","次数"],["a".repeat(36),"1234567890.123456789","=HYPERLINK(\"x\") & <测试>",1],["b","0.002","短",0]]);
 const d=new DataView(bytes.buffer),decode=new TextDecoder(),files:Record<string,string>={};
 let p=0;while(d.getUint32(p,true)===0x04034b50){
  const len=d.getUint32(p+18,true),n=d.getUint16(p+26,true),extra=d.getUint16(p+28,true);
  const name=decode.decode(bytes.subarray(p+30,p+30+n)),offset=p+30+n+extra;
  const body=bytes.subarray(offset,offset+len);
  let crc=0xffffffff;for(const v of body){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  if((crc^0xffffffff)>>>0!==d.getUint32(p+14,true))throw Error("CRC");
  files[name]=decode.decode(body);p=offset+len;
 }
 if(d.getUint32(p,true)!==0x02014b50||d.getUint32(bytes.length-22,true)!==0x06054b50||Object.keys(files).length!==6)throw Error("ZIP");
 const s=files["xl/worksheets/sheet1.xml"],styles=files["xl/styles.xml"];
 for(const match of ['state="frozen"','autoFilter ref="A1:D3"','customWidth="1"','customHeight="1"','1234567890.123456789','0.002','&amp; &lt;测试&gt;','t="inlineStr"','<v>1</v>'])if(!s.includes(match))throw Error("missing "+match);
 if(s.includes("<f>")||!styles.includes('horizontal="center" vertical="center" wrapText="1"')||!styles.includes('style="thin"'))throw Error("style or formula");
});
