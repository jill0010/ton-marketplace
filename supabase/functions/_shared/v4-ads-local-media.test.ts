import {parseOfficialDigests,officialDigestAllowed} from "./v4-ads-local-media.ts";
Deno.test("exact approved bytes only; malformed configuration fails closed",async()=>{
 const hash="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
 const ok=parseOfficialDigests(hash);
 if(!await officialDigestAllowed("YWJj",ok))throw Error("Digest rejected");
 if(await officialDigestAllowed("YWJk",ok)||await officialDigestAllowed("YWJj",parseOfficialDigests(hash+",bad"))||await officialDigestAllowed("YWJj",new Set()))throw Error("Unapproved digest accepted");
});
