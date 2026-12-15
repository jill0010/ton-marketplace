import {makeWorkbook} from "./growth-workbook";

// Browser-only download adapter; keep the workbook generator runtime-neutral.
export function exportWorkbook(name:string,rows:Parameters<typeof makeWorkbook>[0]){
 const url=URL.createObjectURL(new Blob([makeWorkbook(rows)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
 const link=document.createElement("a");link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
