import {controlAllows,validControlScope} from "./v4-admin-control-policy.ts";
const item="0:"+"a".repeat(64);
function check(value:boolean){if(!value)throw Error("Unexpected control result");}
Deno.test("V4 control default and fail-closed",()=>{
 check(controlAllows([],"checkout","username",item));
 check(!controlAllows(null,"checkout","username",item));
 check(!controlAllows(["unknown"],"listing","gift",item));
 check(!controlAllows([],"checkout","invalid",item));
 check(!controlAllows([],"listing","gift","bad"));
});
Deno.test("V4 control separates checkout listing rate category and item",()=>{
 check(!controlAllows(["all"],"listing","gift",item));
 check(!controlAllows(["checkout"],"checkout","gift",item));
 check(controlAllows(["checkout"],"listing","gift",item));
 check(!controlAllows(["gift"],"listing","gift",item));
 check(controlAllows(["gift"],"checkout","phone_number",item));
 check(!controlAllows(["item:"+item],"checkout","username",item));
 check(!controlAllows(["rate"],"rate"));
 check(!controlAllows(["rate"],"checkout","gift",item,true));
 check(controlAllows(["rate"],"checkout","gift",item,false));
 check(!validControlScope("item:0:bad"));
});
