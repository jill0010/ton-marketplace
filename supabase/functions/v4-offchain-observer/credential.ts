// Only hash a dedicated 32-byte random hex credential; never log the original.
export async function observerCredentialDigest(token:string):Promise<string|null>{
 if(!/^[0-9a-f]{64}$/.test(token))return null;
 const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)));
 return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}
