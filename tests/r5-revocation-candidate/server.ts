// Non-deployed staging HTTP action candidate. All dependencies are trusted server adapters.
export type Binding={p_actor:string;p_session:string;p_id:string;p_verified_at:string};
type Reply={status:number;body:Record<string,unknown>};
const flags={payment_enabled:false,may_broadcast:false,ownership_transfer_enabled:false,fixture_only:true};
const reply=(status:number,code:string):Reply=>({status,body:{success:status===200,code,...flags}});
export const payloadPattern=/^offchain-test-v1:[0-9a-f]{64}$/;
export const revokeAction="revoke-offchain-test-wallet-proof";
export type Context={
 environment:string;origin:string;approvedOrigin:string;revokeEnabled:boolean;
 // Resolver MUST validate JWT, live auth session, verified Telegram identity and allowlist.
 // Never construct this binding from body or unverified client claims.
 resolveBinding:()=>Promise<Binding|null>;
 rate: (binding:Binding)=>Promise<boolean>;
 rpc:(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
};
export async function revokeProof(body:unknown,c:Context):Promise<Reply>{
 if(c.environment!=="staging"||!c.revokeEnabled)return reply(503,"R5_REVOKE_NOT_RELEASED");
 try{
  const u=new URL(c.approvedOrigin);
  if(u.protocol!=="https:"||u.origin!==c.approvedOrigin||c.origin!==c.approvedOrigin)return reply(403,"R5_ORIGIN_DENIED");
  if(!body||typeof body!=="object"||Array.isArray(body))return reply(400,"R5_INVALID_REQUEST");
  const b=body as Record<string,unknown>;
  if(Object.keys(b).length!==2||b.action!==revokeAction||typeof b.payload!=="string"||!payloadPattern.test(b.payload))return reply(400,"R5_INVALID_REQUEST");
  const binding=await c.resolveBinding();
  if(!binding)return reply(403,"R5_IDENTITY_REQUIRED");
  if(!await c.rate(binding))return reply(429,"R5_RETRY_LATER");
  const r=await c.rpc("r5_revoke_test_wallet_attempt",{...binding,p_payload:b.payload});
  if(r.error||r.data!==true)return reply(409,"R5_REVOCATION_UNCONFIRMED");
  return reply(200,"R5_REVOKED");
 }catch{return reply(503,"R5_REVOCATION_UNCONFIRMED")}
}
