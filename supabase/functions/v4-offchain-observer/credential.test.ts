import {observerCredentialDigest} from "./credential.ts";
Deno.test("credential digest is strict and deterministic",async()=>{
 const token="a".repeat(64);
 const actual=await observerCredentialDigest(token);
 const expected="ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb";
 if(actual!==expected)throw Error("Wrong digest");
 for(const bad of ["",token+"\n",token.toUpperCase(),"a".repeat(63),"z".repeat(64),token+" "])if(await observerCredentialDigest(bad)!==null)throw Error("Invalid token accepted");
});
