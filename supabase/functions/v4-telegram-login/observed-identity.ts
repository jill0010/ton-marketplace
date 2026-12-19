// A caller-supplied observation only narrows the server-derived authority.
 // Never derive actor, session or identity from this input.
export function matchesObservedIdentity(body:unknown,identity:unknown,now:number):boolean{
 if(!body||typeof body!=="object"||!identity||typeof identity!=="object")return false;
 const b=body as Record<string,unknown>,i=identity as Record<string,unknown>;
 return typeof b.expected_telegram_id==="string"&&/^[1-9][0-9]{0,19}$/.test(b.expected_telegram_id)
  &&typeof b.expected_verified_at==="string"&&b.expected_verified_at.length<=64&&Number.isFinite(Date.parse(b.expected_verified_at))
  &&b.expected_telegram_id===i.telegram_id&&b.expected_verified_at===i.verified_at
  &&typeof i.expires_at==="string"&&Date.parse(i.expires_at)>now;
}
