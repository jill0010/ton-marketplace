// Isolated Staging review. Only the dedicated read identity may call the
// no-argument projection. No order provider, service role or payment route.
import { createClient } from "@supabase/supabase-js"
import { w04StagingTarget } from "../../../src/lib/w04-staging-target.mjs"
import { readSnapshot } from "../_shared/w08-storefront-session.ts"
import type { Listing } from "../../../src/lib/unified-storefront.ts"

type Acquire = Parameters<typeof readSnapshot>[1]["acquire"]
type Env = (key:string)=>string | undefined
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const denied = (status:number, headers:Headers)=>Response.json({action:"hold"},{status,headers})
function stop():never { throw Error("W08_HOLD") }

async function input(req:Request) {
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get("content-type")??"") ||
      req.headers.has("content-encoding") || !req.body) stop()
  const stream=req.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true})
  let bytes=0, body=""
  for (;;) {
    const {done,value}=await stream.read()
    if(done) break
    if((bytes+=value.length)>512){await stream.cancel();stop()}
    body+=decoder.decode(value,{stream:true})
  }
  const v=JSON.parse(body+decoder.decode())
  if(!v || typeof v!=="object" || Array.isArray(v)) stop()
  if(v.action==="catalog" && Object.keys(v).length===1) return v
  if(v.action==="detail" && Object.keys(v).length===3 && typeof v.productId==="string" &&
      uuid.test(v.productId) && Number.isSafeInteger(v.version) && v.version>0) return v
  stop()
}

// Bound the snapshot to one review. The browser supplies neither release IDs
// nor a clock. A missing row, stale selection or failed gate stays closed.
async function snapshot(request:unknown, acquire:Acquire, recheck:()=>Promise<void>) {
  const start=performance.now()
  let until=0, now=0
  const response=await readSnapshot(request,{acquire,bind:async query=>{
    await recheck()
    const rows=await query("SELECT w08_staging.catalog() AS item",[])
    if(rows.length!==1 || !rows[0].item) stop()
    const data=rows[0].item as {listing:Listing;now:number;until:number}
    const item=data.listing
    now=data.now
    until=data.until
    if(item.kind!=="channel" || item.priceMode!=="fixed_gram" || item.description!=="" ||
       !Number.isSafeInteger(now) || !Number.isSafeInteger(until) || until<=now || until-now>300) stop()
    return {projected:[{item}],releases:[{productId:item.productId,version:item.version}],
      customers:async()=>[],clock:()=>now,rate:null,policy:null,verifiedBuyer:async()=>null,legacyOrders:async()=>[]}
  }})
  if((response.action!=="catalog" && response.action!=="detail") ||
      performance.now()-start>=(until-now)*1000 || Date.now()>=until*1000) stop()
  return {...response,eligibleUntil:until}
}

// Supplied only by a trusted host, outside the catalog transaction. Claim must
// atomically consume a PRE-BOUND ticket across workers, even on later failure.
// current must freshly verify native session lifetime + the existing identity
// revision/closure, and pin the same active publication through release.
// A revoke/regrant must advance its revision. No local cache or frontend flag.
type Binding = Readonly<{requestId:string; scope:string}>
type Claim = Binding & {revision:string; expiresAt:number; productId:string; version:number; publication:string}
type Live = Claim & {actor:string; session_id:string; live:boolean; aal:string;
  closed_at:string|null; published:boolean}
export type ReviewAuthority = {
  claim:(binding:Binding)=>Promise<Claim|null>
  current:(binding:Binding)=>Promise<Live|null>
}

const clock=()=>Math.floor(Date.now()/1000)
const validTime=(n:unknown):n is number=>typeof n==="number" && Number.isSafeInteger(n) && n>0
async function digest(value:string) {
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("")
}

// Same native verification as W04. Each pass uses a fresh client, never a
// browser session. Only this pinned Auth endpoint may see the bearer.
async function nativeDeadline(target:{url:string;key:string},actor:string,session:string,
                              token:string,transport:typeof fetch) {
  const client=createClient(target.url,target.key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:(input,init)=>{
      const url=new URL(input instanceof Request?input.url:input)
      if(url.origin!==target.url || !url.pathname.startsWith("/auth/v1/")) stop()
      return transport(input,{...init,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4000)})
    }}
  })
  try {
    const [u,c]=await Promise.all([client.auth.getUser(token),client.auth.getClaims(token)])
    const user=u.data?.user, claims=c.data?.claims, now=clock()
    if(u.error || c.error || !user || !claims || user.id!==actor || user.is_anonymous!==false ||
       user.role!=="authenticated" || claims.sub!==actor || claims.session_id!==session ||
       claims.iss!==target.url+"/auth/v1" || claims.aud!=="authenticated" ||
       claims.is_anonymous!==false || claims.role!=="authenticated" || claims.aal!=="aal2" ||
       !validTime(claims.iat) || claims.iat>now || !validTime(claims.exp) || claims.exp<=now ||
       (claims.nbf!==undefined && (!validTime(claims.nbf) || claims.nbf>now)) ||
       !Array.isArray(claims.amr)) return 0
    for(const m of claims.amr) {
      if(typeof m==="object" && m?.method==="totp" && validTime(m.timestamp) &&
         m.timestamp<=claims.iat && m.timestamp+300>now) return Math.min(m.timestamp+300,claims.exp)
    }
    return 0
  } finally { await client.auth.dispose() }
}

export function reviewHandler(read:Env, acquire:Acquire, authority?:ReviewAuthority,
    transport:typeof fetch=fetch, audit:(entry:{event:string;stage:string;status:number})=>undefined=entry=>{console.info(entry)}) {
  return async (req:Request)=>{
    const headers=new Headers({"Cache-Control":"private, no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"})
    let stage="route"
    // Closed vocabulary only. Never log the exception, body, ticket or identity.
    const record=(status:number)=>audit({event:"w08_review",stage,status})
    const reject=(status:number)=>{
      try { record(status) } catch { return denied(503,headers) }
      return denied(status,headers)
    }
    try {
      const origin=req.headers.get("origin")??""
      const target=w04StagingTarget({enabled:read("W08_REVIEW_ENABLED"),projectRef:read("W04_TARGET_PROJECT_REF"),
        url:read("SUPABASE_URL"),origin,expectedOrigin:read("W08_REVIEW_ORIGIN"),key:read("W08_PUBLISHABLE_KEY")})
      const actor=read("W08_REVIEW_USER_ID"), session=read("W08_REVIEW_SESSION_ID")
      if(!target || !actor || !uuid.test(actor) || !session || !uuid.test(session) ||
         /(^|\.)w04-staging-admin\.pages\.dev$/.test(new URL(origin).hostname) ||
         req.url!==target.url+"/functions/v1/w08-storefront-read") return reject(403)
      const pinned=()=>read("W08_REVIEW_ENABLED")==="true" && read("W08_REVIEW_USER_ID")===actor &&
        read("W08_REVIEW_SESSION_ID")===session && read("W08_REVIEW_ORIGIN")===origin &&
        read("SUPABASE_URL")===target.url && read("W08_PUBLISHABLE_KEY")===target.key &&
        "https://"+read("W04_TARGET_PROJECT_REF")+".supabase.co"===target.url
      if(!authority) return reject(503)
      headers.set("Access-Control-Allow-Origin",origin)
      headers.set("Access-Control-Allow-Methods","POST")
      headers.set("Access-Control-Allow-Headers","authorization, apikey, content-type, x-w08-request-id")
      if(req.method==="OPTIONS") return new Response(null,{status:204,headers})
      if(req.method!=="POST") return reject(405)
      const auth=req.headers.get("authorization")??"", requestId=req.headers.get("x-w08-request-id")??""
      if(req.headers.get("apikey")!==target.key || !uuid.test(requestId) || auth.length>8192 ||
         !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth)) return reject(403)
      const action=await input(req).catch(()=>null)
      if(!action) return reject(400)
      stage="native"
      const token=auth.slice(7)
      let until=await nativeDeadline(target,actor,session,token,transport)
      if(!until || req.signal.aborted) return reject(403)
      stage="claim"
      const scope=await digest(JSON.stringify(["w08-review-v1",target.url,origin,actor,session,
        await digest(token),requestId,action.action,action.productId??null,action.version??null]))
      const binding=Object.freeze({requestId,scope})
      const ticket=await authority.claim(binding)
      if(!ticket || ticket.requestId!==requestId || ticket.scope!==scope ||
         typeof ticket.revision!=="string" || !ticket.revision.trim() || !validTime(ticket.expiresAt)) return reject(403)
      const {revision,productId,version,publication}=ticket
      if(typeof productId!=="string" || !uuid.test(productId) || !Number.isSafeInteger(version) || version<=0 ||
         typeof publication!=="string" || !publication.trim() ||
         (action.action==="detail" && (action.productId!==productId || action.version!==version))) return reject(403)
      until=Math.min(until,ticket.expiresAt)
      const recheck=async()=>{
        const state=await authority.current(binding)
        if(!state || state.scope!==scope || state.requestId!==requestId || state.actor!==actor ||
           state.session_id!==session || state.revision!==revision || state.closed_at!==null ||
           state.productId!==productId || state.version!==version || state.publication!==publication ||
           state.published!==true || state.live!==true || state.aal!=="aal2" || !validTime(state.expiresAt)) stop()
        until=Math.min(until,state.expiresAt)
        if(!pinned() || clock()>=until || req.signal.aborted) stop()
      }
      // Check after any pool wait and before each SELECT. Never reuse the first
      // repeatable-read snapshot as proof of continuing publication.
      stage="session"
      await recheck()
      stage="projection"
      const first=await snapshot(action,acquire,recheck)
      const result=await snapshot(action,acquire,recheck)
      const visible=(v:typeof result)=>v.action==="catalog"?v.catalog.items[0]:v.item
      const item=visible(result)
      if(!item || item.productId!==productId || item.version!==version ||
         first.eligibleUntil!==result.eligibleUntil || JSON.stringify(visible(first))!==JSON.stringify(item)) return reject(403)
      // Both read-only transactions have ended. Re-resolve the native user,
      // then check revocation outside those snapshots as the final async step.
      stage="release"
      until=Math.min(until,result.eligibleUntil,await nativeDeadline(target,actor,session,token,transport))
      if(!until) return reject(403)
      await recheck()
      const response=Response.json({...result,eligibleUntil:until},{headers})
      record(200)
      if(!pinned() || clock()>=until || req.signal.aborted) return reject(403)
      return response
    } catch { return reject(503) }
  }
}

// No live authority is provisioned. The standalone listener must stay closed.
if(import.meta.main) {
  const read=(key:string)=>Deno.env.get(key)
  const pg=(await import("npm:pg@8.23.1")).default
  let pool:InstanceType<typeof pg.Pool>|undefined
  Deno.serve(reviewHandler(read,async ()=>{
    const ref=read("W04_TARGET_PROJECT_REF"),ca=read("W08_DB_CA_PEM"),password=read("W08_READ_DB_PASSWORD")
    if(!ca?.includes("-----BEGIN CERTIFICATE-----") || !password) stop()
    if(!pool){
      pool=new pg.Pool({host:"db."+ref+".supabase.co",port:5432,database:"postgres",
        user:"w08_staging_reader",password,ssl:{ca,rejectUnauthorized:true},max:2,
        connectionTimeoutMillis:4000,idleTimeoutMillis:10000,statement_timeout:4000,query_timeout:5000})
      pool.on("error",()=>{ /* never forward database diagnostics */ })
    }
    const client=await pool.connect()
    return {query:async (sql,params)=>await client.query(sql,[...params]),release:discard=>client.release(discard)}
  }))
}
