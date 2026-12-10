import {base64url,pkceChallenge} from "./pkce.ts";
Deno.test("Base64URL alphabet and no padding",()=>{
 if(base64url(new Uint8Array([251,255,255]))!=="-___")throw Error("URL alphabet");
 if(base64url(new Uint8Array([255]))!=="_w")throw Error("Padding");
 if(!/^[A-Za-z0-9_-]{43}$/.test(base64url(crypto.getRandomValues(new Uint8Array(32)))))throw Error("Random state length");
});
Deno.test("RFC 7636 Appendix B S256 PKCE vector",async()=>{
 if(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")!=="E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")throw Error("PKCE mismatch");
});
