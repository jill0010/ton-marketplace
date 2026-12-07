import {Address,beginCell,contractAddress} from "npm:@ton/core@0.63.1";
import {exactItemIndex,matchesItemStateInit} from "./v3-collection-policy.ts";
function check(value:boolean,message:string){if(!value)throw Error(message);}
Deno.test("exact NFT index rejects unsafe, negative and out-of-range inputs",()=>{
 const n=(1n<<256n)-1n;
 check(exactItemIndex(n.toString())===n.toString(),"uint256 maximum");
 for(const v of [-1,Number.MAX_SAFE_INTEGER+1,"-1",(n+1n).toString(),"1e10","",null])check(exactItemIndex(v)===null,"invalid index");
});
Deno.test("StateInit matches exact index and rejects truncated index or wrong collection",()=>{
 const collection=Address.parse("0:"+"11".repeat(32)),other=Address.parse("0:"+"22".repeat(32)),code=beginCell().storeUint(7,8).endCell();
 const index=(1n<<255n)+123n;
 const data=beginCell().storeRef(beginCell().storeUint(index,256).storeAddress(collection).endCell()).storeBit(false).endCell();
 const address=contractAddress(0,{code,data}).toRawString();
 check(matchesItemStateInit(code,collection,address,index.toString()),"exact index");
 check(!matchesItemStateInit(code,collection,address,"123"),"truncated index");
 check(!matchesItemStateInit(code,other,address,index.toString()),"wrong collection");
 check(!matchesItemStateInit(beginCell().storeUint(8,8).endCell(),collection,address,index.toString()),"wrong item code");
});
