import {normalizeListingUsername,usernameNamePatterns,uniqueUsernameListing} from "../src/lib/username-listing-link.ts";
function assert(value:boolean,message:string){if(!value)throw Error(message)}
Deno.test("username links normalize case and escape underscores",()=>{
 assert(normalizeListingUsername("@Svip221")==="svip221","normalization");
 assert(normalizeListingUsername("bad/name")===null,"invalid path");
 assert(normalizeListingUsername("bad%name")===null,"wildcard");
 assert(JSON.stringify(usernameNamePatterns("a_b"))===JSON.stringify(["a\\_b","@a\\_b"]),"underscore not escaped");
});
Deno.test("resolve exactly one active identity and never choose an ambiguous row",()=>{
 const a={id:"one",name:"@Svip221"};
 assert(uniqueUsernameListing([a],"svip221")==="one","missing alias");
 assert(uniqueUsernameListing([a,{id:"two",name:"svip221"}],"svip221")===null,"duplicate alias");
 assert(uniqueUsernameListing([{id:"wrong",name:"svip222"}],"svip221")===null,"wrong alias");
});
