import { retainUnchangedLanguagePack, retainUnchangedPublicLayout } from "../src/lib/language-pack-stability.ts";
type TestPack=NonNullable<Parameters<typeof retainUnchangedLanguagePack<string>>[0]>;
function assert(value:boolean,message:string){if(!value)throw Error(message)}
Deno.test("identical published packs retain identity across periodic syncs",()=>{
 const previous:TestPack={language:"zh",entries:{home:"首页",buy:"购买"}};
 let current:TestPack=previous;
 for(let i=0;i<20;i++)current=retainUnchangedLanguagePack(current,{language:"zh",entries:{buy:"购买",home:"首页"}});
 assert(current===previous,"unchanged translations invalidated consumers");
});
Deno.test("changed translations, language, or keys still propagate",()=>{
 const previous:TestPack={language:"zh",entries:{home:"首页",buy:"购买"}};
 const changes:TestPack[]=[{language:"zh",entries:{home:"商城",buy:"购买"}},{language:"en",entries:{home:"Home",buy:"Buy"}},{language:"zh",entries:{home:"首页"}},{language:"zh",entries:{home:"首页",sell:"出售"}}];
 for(const next of changes){
  assert(retainUnchangedLanguagePack<string>(previous,next)===next,"changed pack was discarded");
 }
 assert(retainUnchangedLanguagePack(null,previous)===previous,"initial pack missing");
});

Deno.test("identical published layout retains identity; actual reordering propagates",()=>{
 const p={density:"standard",header:["channels","premium","ads"],footer:["terms","privacy"],brand_line:true};
 for(let i=0;i<20;i++)assert(retainUnchangedPublicLayout(p,JSON.parse(JSON.stringify(p)))===p,"unchanged layout invalidated");
 const q={...p,header:["ads","channels","premium"]};
 assert(retainUnchangedPublicLayout(p,q)===q,"changed order was discarded");
 assert(retainUnchangedPublicLayout(p,{...p,brand_line:false})!==p,"changed brand line was discarded");
});
