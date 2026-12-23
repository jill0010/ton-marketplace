// Isolated Staging review. Only the dedicated read identity may call the
// no-argument projection. No order provider, service role or payment route.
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
async function snapshot(request:unknown, acquire:Acquire) {
  const start=performance.now()
  let until=0, now=0
  const response=await readSnapshot(request,{acquire,bind:async query=>{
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

export function reviewHandler(read:Env, acquire:Acquire, verify:typeof fetch=fetch) {
  return async (req:Request)=>{
    const headers=new Headers({"Cache-Control":"private, no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"})
    try {
      const origin=req.headers.get("origin")??""
      const target=w04StagingTarget({enabled:read("W08_REVIEW_ENABLED"),projectRef:read("W04_TARGET_PROJECT_REF"),
        url:read("SUPABASE_URL"),origin,expectedOrigin:read("W08_REVIEW_ORIGIN"),key:read("W08_PUBLISHABLE_KEY")})
      const reviewer=read("W08_REVIEW_USER_ID")
      if(!target || !reviewer || !uuid.test(reviewer) || new URL(req.url).search) return denied(403,headers)
      headers.set("Access-Control-Allow-Origin",origin)
      headers.set("Access-Control-Allow-Methods","POST")
      headers.set("Access-Control-Allow-Headers","authorization, apikey, content-type")
      if(req.method==="OPTIONS") return new Response(null,{status:204,headers})
      if(req.method!=="POST") return denied(405,headers)
      const auth=req.headers.get("authorization")??""
      if(req.headers.get("apikey")!==target.key || !/^Bearer [A-Za-z0-9._-]{1,8192}$/.test(auth)) return denied(403,headers)
      const action=await input(req).catch(()=>null)
      if(!action) return denied(400,headers)
      // Resolve the live native session on the pinned project, never trust a decoded client claim.
      const user=await verify(target.url+"/auth/v1/user",{redirect:"error",signal:AbortSignal.timeout(4000),
        headers:{authorization:auth,apikey:target.key}})
      const identity=user.ok ? await user.json() : null
      if(identity?.id!==reviewer || identity.is_anonymous!==false || identity.role!=="authenticated")
        return denied(403,headers)
      return Response.json(await snapshot(action,acquire),{headers})
    } catch { return denied(503,headers) }
  }
}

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
