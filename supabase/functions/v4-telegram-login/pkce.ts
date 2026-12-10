export function base64url(bytes:Uint8Array):string {
 return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
}
export async function pkceChallenge(verifier:string):Promise<string>{
 return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
}
