import {strict as assert} from "node:assert";
import {uniqueAdminTasks,ownedSupportTasks,isBotSupportTask} from "../src/lib/admin-support-tasks.ts";
const a={id:"a",revision:1,module:"support",source_ref:"bot-support:65d82939-9c4f-42c8-b98a-c710ad96334e",state:"claimed",assignee:"wallet-a"};
Deno.test("duplicate task snapshots are collapsed, newest revision wins",()=>{
 const newer={...a,revision:2,state:"reviewed"};
 assert.deepEqual(uniqueAdminTasks([a,a,newer,a]),[newer]);
 assert.deepEqual(ownedSupportTasks([a,newer],"wallet-a"),[]);
});
Deno.test("support workspace only contains distinct active assigned Bot tickets",()=>{
 assert.deepEqual(ownedSupportTasks([a,a,{...a,id:"b",assignee:"wallet-b"},{...a,id:"c",state:"open"},{...a,id:"d",archived_at:"2026-12-15"},{...a,id:"e",module:"trades"},{...a,id:"f",source_ref:"manual"}],"wallet-a"),[a]);
 assert.equal(isBotSupportTask({...a,source_ref:"bot-support:bad"}),false);
});
