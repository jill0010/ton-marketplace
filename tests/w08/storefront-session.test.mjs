import {createHash} from "node:crypto"
import {test} from "node:test"
import assert from "node:assert/strict"
import {readSnapshot} from "../../supabase/functions/_shared/w08-storefront-session.ts"
import {reviewHandler} from "../../supabase/functions/w08-storefront-read/index.ts"
import {route} from "../../preview/w08/routes.ts"

test("read-only session pins reads and releases without extending the lease",async()=>{
  const trace=[]
  let retained
  const source={
    acquire:async()=>({
      query:async(sql,params)=>{trace.push(sql);assert.ok(Array.isArray(params));return {rows:[]}},
      release:bad=>trace.push(bad)
    }),
    bind:async query=>{
      retained=query
      return {customers:async()=>{await query("customer loader",[]);return []},clock:()=>100,releases:[]}
    }
  }
  const value=await readSnapshot({action:"catalog"},source)
  assert.deepEqual(value,{action:"catalog",catalog:{items:[],rate:null,now:100}})
  assert.match(trace[0],/REPEATABLE READ READ ONLY/)
  assert.match(trace[1],/w08_private.catalog/)
  assert.deepEqual(trace.slice(2),["customer loader","ROLLBACK",false])
  await assert.rejects(()=>retained("late",[]),/Expired/)
  trace.length=0
  const failed=await readSnapshot({action:"orders"},{...source,bind:async()=>{throw Error("private")}})
  assert.deepEqual(failed,{action:"hold"})
  assert.deepEqual(trace.slice(1),["ROLLBACK",true])
})
test("offline route compatibility and no escape into active checkout",()=>{
  assert.equal(route("#/?category=number").category,"phone_number")
  assert.equal(route("#/catalog?category=group").category,"group")
  assert.equal(route("#/product/id-123").id,"id-123")
  assert.equal(route("#/orders/old").page,"order")
  for(const h of ["#/admin/products","#/product/a/b","#/pay","#https://example.invalid"])assert.equal(route(h).page,"missing")
})

test("existing username route resolves one exact, currently listed username only",()=>{
  const p={kind:"username",title:"@abc_1",state:"listed",productId:"first"}
  const read=rows=>route("#/username/ABC_1",rows)
  assert.equal(read([p]).id,"first")
  for(const rows of [[{...p,state:"delisted"}],[{...p,kind:"channel"}],
    [p,{...p,productId:"other"}],[{...p,title:"@abcX1"}]])assert.equal(read(rows).page,"missing")
})

test("manual order compatibility never substitutes today's version or exposes private fields",async()=>{
  const {manualHistory}=await import("../../supabase/functions/_shared/w08-manual-history.ts")
  const buyer={userId:"00000000-0000-4000-8000-000000000003",walletAddress:"0:"+"1".repeat(64)}
  const order={orderId:"00000000-0000-4000-8000-000000000001",productId:"00000000-0000-4000-8000-000000000002",
    state:"delivered",currency:"TON",version:null,grossNano:"9007199254740993",createdAt:100}
  let record={...order,buyer_user_id:buyer.userId,buyer_wallet_raw:buyer.walletAddress,admin_note:"private"}
  const source={
    acquire:async()=>({release:()=>{},query:async(sql,values)=>{
      if(!sql.includes("public.manual_product_orders"))return {rows:[]}
      assert.deepEqual(values,[buyer.userId,buyer.walletAddress,order.orderId])
      return {rows:[{item:record}]}
    }}),
    bind:async query=>({verifiedBuyer:async()=>buyer,legacyOrders:manualHistory(query)})
  }
  const read=()=>readSnapshot({action:"order",orderId:order.orderId},source)
  assert.deepEqual(await read(),{action:"order",order})
  const original=record
  for(const changed of [{buyer_user_id:order.productId},{buyer_wallet_raw:"0:"+"2".repeat(64)},
    {version:1},{orderId:order.productId},{grossNano:"100.1"},{currency:"USDT"}]){
    record={...original,...changed}
    assert.deepEqual(await read(),{action:"hold"})
  }
})


const sha=value=>createHash("sha256").update(value).digest("hex")
const encode=value=>Buffer.from(JSON.stringify(value)).toString("base64url")
// Inert wire data. The real SDK talks only to the fixture Auth transport.
const tokenFor=claims=>encode({typ:"JWT",alg:"HS256"})+"."+encode(claims)+".AAAA"

function restricted(){
  const id="00000000-0000-4000-8000-000000000010"
  const session="00000000-0000-4000-8000-000000000011"
  const env={W04_TARGET_PROJECT_REF:"a".repeat(20),W08_REVIEW_ENABLED:"true",
    SUPABASE_URL:"https://"+"a".repeat(20)+".supabase.co",W08_REVIEW_ORIGIN:"https://review.invalid",
    W08_PUBLISHABLE_KEY:"sb_publishable_fixture",W08_REVIEW_USER_ID:id,W08_REVIEW_SESSION_ID:session}
  const now=Math.floor(Date.now()/1000), trace=[], logs=[], calls=[]
  const claims={iss:env.SUPABASE_URL+"/auth/v1",aud:"authenticated",role:"authenticated",
    is_anonymous:false,sub:id,session_id:session,exp:now+150,iat:now,aal:"aal2",amr:[{method:"totp",timestamp:now}]}
  const headers={origin:env.W08_REVIEW_ORIGIN,authorization:"Bearer "+tokenFor(claims),apikey:env.W08_PUBLISHABLE_KEY,
    "content-type":"application/json","x-w08-request-id":"00000000-0000-4000-8000-000000000012"}
  const identity={id,is_anonymous:false,role:"authenticated"}
  const row={productId:id,version:3,kind:"channel",state:"listed",title:"@sample_channel",
    listedAt:now-50,priceMode:"fixed_gram",priceUnits:"2000000001",description:""}
  const item={listing:row,now,until:now+90}
  const grant={productId:id,version:3,publication:"sale-right-1"}
  const live={...grant,published:true,actor:id,session_id:session,live:true,aal:"aal2",revision:"revision-1",closed_at:null,expiresAt:now+120}
  const detail={action:"detail",productId:id,version:3}
  const url=env.SUPABASE_URL+"/functions/v1/w08-storefront-read"
  const controls={lookups:0,endpoint:url,method:"POST",response:200}
  const transport=async(input,init)=>{
    calls.push({url:String(input),redirect:init.redirect,cache:init.cache,
      bound:new Headers(init.headers).get("authorization")===headers.authorization})
    return Response.json(identity,{status:controls.response})
  }
  const acquire=async()=>{
    controls.onAcquire?.()
    return {query:async sql=>{
      trace.push(sql)
      if(sql.startsWith("SELECT")) controls.onRead?.()
      return {rows:[{item:structuredClone(item)}]}
    },release:bad=>{trace.push(bad);controls.onRelease?.()}}
  }
  // Independent server-side registration, never inferred from the submitted request.
  let ticket
  function approve(action={action:"catalog"}){
    const requestId=headers["x-w08-request-id"]
    const scope=sha(JSON.stringify(["w08-review-v1",env.SUPABASE_URL,headers.origin,id,session,
      sha(headers.authorization.slice(7)),requestId,action.action,action.productId??null,action.version??null]))
    ticket={...grant,requestId,scope,expiresAt:now+100,revision:live.revision}
    return {...ticket}
  }
  const issued=approve()
  const authority={
    claim:async binding=>{
      if(!ticket || ticket.requestId!==binding.requestId || ticket.scope!==binding.scope) return null
      const result=ticket
      ticket=null
      return result
    },
    current:async binding=>{
      controls.onLookup?.(++controls.lookups)
      return {...binding,...live}
    }
  }
  const build=(backend=authority,audit=e=>{logs.push(e)})=>{
    const handler=reviewHandler(k=>env[k],acquire,backend,transport,audit)
    return (data={action:"catalog"})=>handler(new Request(controls.endpoint,{
      method:controls.method,headers,body:controls.method==="POST"?JSON.stringify(data):undefined}))
  }
  return {headers,env,identity,trace,row,item,request:build(),detail,claims,now,controls,logs,calls,
    live,authority,issued,approve,build}
}

test("B3: only a current review scope may open the projection",async()=>{
  for(const change of [f=>delete f.headers.authorization,f=>f.headers.origin="https://other.invalid",
    f=>f.env.W08_REVIEW_ENABLED="false",f=>f.env.SUPABASE_URL="https://other.invalid",
    f=>f.identity.id="other",f=>f.identity.is_anonymous=true,f=>f.identity.role="service_role",
    f=>f.headers.apikey="other"]){
    const f=restricted()
    change(f)
    assert.equal((await f.request()).status,403)
    assert.deepEqual(f.trace,[])
  }
  const f=restricted()
  for(const v of [{action:"orders"},{action:"order",orderId:f.detail.productId},{action:"catalog",releases:[]},
    {...f.detail,buyer:"x"},{...f.detail,version:0},{action:"pay"}]){
    assert.equal((await f.request(v)).status,400)
  }
  assert.deepEqual(f.trace,[])
})

test("B3: single fixed channel, fresh exact detail, no private fields or old versions",async()=>{
  const f=restricted()
  f.row.owner="internal"
  const result=await f.request()
  assert.ok(result.headers.get("cache-control").includes("no-store"))
  const data=await result.json()
  const lease=["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY","SELECT w08_staging.catalog() AS item","ROLLBACK",false]
  assert.deepEqual(f.trace,[...lease,...lease])
  assert.equal(f.calls.length,4)
  for(const call of f.calls)assert.deepEqual(call,{url:f.env.SUPABASE_URL+"/auth/v1/user",
    redirect:"error",cache:"no-store",bound:true})
  assert.equal(data.catalog.items.length,1)
  assert.equal(data.eligibleUntil,f.item.until)
  assert.equal(data.catalog.items[0].priceUnits,"2000000001")
  assert.ok(!("owner" in data.catalog.items[0]))
  f.headers["x-w08-request-id"]="00000000-0000-4000-8000-000000000013"
  f.approve(f.detail)
  assert.deepEqual((await (await f.request(f.detail)).json()).item,data.catalog.items[0])
  for(const change of [v=>v.item.until=v.item.now,v=>v.item.until=v.item.now+301,
    v=>v.row.priceMode="anchored_usdt",v=>v.row.kind="group",v=>v.detail.version++,
    v=>v.row.description="internal",v=>v.row.state="delisted"]){
    const current=restricted()
    change(current)
    current.approve(current.detail)
    assert.deepEqual(await (await current.request(current.detail)).json(),{action:"hold"})
    if(current.detail.version!==3)assert.equal(current.trace.length,0)
    else assert.equal(current.trace.at(-2),"ROLLBACK")
  }
})

async function held(response){
  assert.ok(response.status>=400)
  assert.deepEqual(await response.json(),{action:"hold"})
  assert.equal(response.headers.get("cache-control"),"private, no-store")
}

test("B3: closed without the independent authority, pins destination, origin, session and action",async()=>{
  for(const change of [
    f=>delete f.env.W08_REVIEW_SESSION_ID,
    f=>delete f.headers["x-w08-request-id"],
    f=>f.controls.endpoint+="?stale=1",f=>f.controls.endpoint+="/other",
    f=>f.controls.endpoint="https://other.invalid/functions/v1/w08-storefront-read",
    f=>f.headers.origin=f.env.W08_REVIEW_ORIGIN="https://w04-staging-proof-capture.pages.dev",
    f=>f.headers.origin=f.env.W08_REVIEW_ORIGIN="https://w04-staging-admin.pages.dev",
    f=>f.headers.origin=f.env.W08_REVIEW_ORIGIN="https://freegment.com",
    f=>f.headers.origin="https://review.invalid.fake.invalid",
    f=>f.controls.method="GET"
  ]){
    const f=restricted()
    change(f)
    await held(await f.request())
    assert.equal(f.calls.length+f.trace.length,0)
  }
  const f=restricted()
  await held(await f.build(null)())
  assert.equal(f.calls.length+f.trace.length,0)
  f.controls.method="OPTIONS"
  const preflight=await f.request()
  assert.equal(preflight.status,204)
  assert.equal(preflight.headers.get("access-control-allow-origin"),f.headers.origin)
  assert.match(preflight.headers.get("access-control-allow-headers"),/x-w08-request-id/)
  assert.equal(f.calls.length+f.trace.length,0)
})

test("B3: native actor, issuer, role, time window, session and fresh MFA all required",async()=>{
  const {now}=restricted()
  for(const changed of [{sub:"other"},{iss:"https://other.invalid/auth/v1"},{role:"service_role"},
    {aud:"other"},{session_id:"other"},{is_anonymous:true},{aal:"aal1"},{amr:[]},
    {amr:["totp"]},{amr:[{method:"totp",timestamp:now-301}]},{amr:[{method:"totp",timestamp:now+60}]},
    {exp:now-1},{exp:String(now+90)},{nbf:now+60},{iat:now+60},{iat:null}]){
    const f=restricted()
    f.headers.authorization="Bearer "+tokenFor({...f.claims,...changed})
    f.approve()
    await held(await f.request())
    assert.equal(f.logs.at(-1).stage,"native")
    assert.equal(f.trace.length,0)
  }
  for(const status of [401,403]){
    const f=restricted()
    f.controls.response=status
    await held(await f.request())
    assert.equal(f.trace.length,0)
  }
})

test("B3: stale or missing live authority is rejected even with a valid native response",async()=>{
  for(const delta of [{live:false},{closed_at:"revoked"},{revision:"revision-2"},{actor:"other"},
    {session_id:"other"},{aal:"aal1"},{expiresAt:1},{expiresAt:"future"},{scope:"other"},{requestId:"other"}]){
    const f=restricted()
    Object.assign(f.live,delta)
    await held(await f.request())
    assert.equal(f.trace.length,0)
  }
  for(const bad of [null,{scope:"other"},{revision:""},{expiresAt:1},{requestId:"other"}]){
    const f=restricted()
    f.authority.claim=async()=>bad && {...f.issued,...bad}
    await held(await f.request())
    assert.equal(f.trace.length,0)
  }
  const f=restricted()
  f.authority.current=async()=>null
  await held(await f.request())
  assert.equal(f.trace.length,0)
})

test("B3: a prior ticket never authorizes a different action, token, origin, project or ID",async()=>{
  for(const change of [
    f=>f.headers["x-w08-request-id"]=f.live.actor,
    f=>f.headers.authorization="Bearer "+tokenFor({...f.claims,exp:f.now+180}),
    f=>f.headers.origin=f.env.W08_REVIEW_ORIGIN="https://second.invalid",
    f=>{f.env.W04_TARGET_PROJECT_REF="b".repeat(20)
      f.env.SUPABASE_URL="https://"+"b".repeat(20)+".supabase.co"
      f.controls.endpoint=f.env.SUPABASE_URL+"/functions/v1/w08-storefront-read"
      f.headers.authorization="Bearer "+tokenFor({...f.claims,iss:f.env.SUPABASE_URL+"/auth/v1"})}
  ]){
    const f=restricted()
    change(f)
    await held(await f.request())
    assert.equal(f.logs.at(-1).stage,"claim")
    assert.equal(f.trace.length,0)
  }
  const f=restricted()
  await held(await f.request(f.detail))
  f.approve(f.detail)
  await held(await f.request({...f.detail,version:4}))
  assert.equal(f.trace.length,0)
})

test("B3: revoke during pool wait, either read or release, including revoke and regrant",async()=>{
  for(const arrange of [
    f=>f.controls.onAcquire=()=>{f.live.live=false},
    f=>f.controls.onRead=()=>{f.live.closed_at="revoked"},
    f=>f.controls.onRead=()=>{f.live.revision="reopened"},
    f=>f.controls.onRead=()=>{f.live.aal="aal1"},
    f=>f.controls.onRelease=()=>{f.identity.id="switched"},
    f=>f.controls.onRelease=()=>{f.controls.response=401},
    f=>f.controls.onLookup=n=>{if(n===4)f.live.live=false},
    f=>f.controls.onLookup=n=>{if(n===4)f.live.expiresAt=f.now},
    f=>f.controls.onRelease=()=>{f.row.state="delisted"},
    f=>f.controls.onRelease=()=>{f.row.version++},
    f=>f.controls.onRelease=()=>{f.item.until--}
  ]){
    const f=restricted()
    arrange(f)
    await held(await f.request())
    assert.equal(f.trace.at(-2),"ROLLBACK")
    if(f.controls.onAcquire) assert.ok(!f.trace.some(s=>String(s).startsWith("SELECT")))
    const size=f.trace.length
    await held(await f.request())
    assert.equal(f.trace.length,size)
  }
})

test("B3: cap eligibility at the first authority deadline; never expose tokens or private diagnostics",async()=>{
  const f=restricted()
  f.live.expiresAt=f.now+40
  f.controls.onRead=()=>{f.live.expiresAt=f.now+200}
  assert.equal((await (await f.request()).json()).eligibleUntil,f.now+40)
  assert.deepEqual(f.logs,[{event:"w08_review",stage:"release",status:200}])
  const fail=restricted()
  fail.authority.current=async()=>{throw Error("private diagnostic "+fail.headers.authorization)}
  await held(await fail.request())
  assert.deepEqual(fail.logs,[{event:"w08_review",stage:"session",status:503}])
  await held(await restricted().build(undefined,()=>{throw Error("audit unavailable")})())
  for(const action of ["order","orders","pay","refund","deliver","sign","createOrder"]){
    const g=restricted()
    await held(await g.request({action}))
    assert.equal(g.trace.length+g.calls.length,0)
  }
})

test("B3: changes only after the second rollback still prevent release",async()=>{
  for(const revoke of [f=>f.live.published=false,f=>f.live.publication="reapproved",
    f=>f.live.version++,f=>f.live.productId=f.live.session_id,f=>f.live.closed_at="closed",
    f=>f.env.W08_REVIEW_ENABLED="false",f=>f.env.W08_REVIEW_USER_ID=f.live.session_id,
    f=>f.env.W08_REVIEW_ORIGIN="https://other.invalid",f=>f.env.W08_REVIEW_SESSION_ID=f.live.actor,
    f=>f.env.W04_TARGET_PROJECT_REF="b".repeat(20),f=>f.env.W08_PUBLISHABLE_KEY="other"]){
    const f=restricted()
    let released=0
    f.controls.onRelease=()=>{if(++released===2)revoke(f)}
    await held(await f.request())
    assert.equal(released,2)
    assert.equal(f.logs.at(-1).stage,"release")
  }
  for(const change of [f=>f.row.productId=f.live.session_id,f=>f.row.version++]){
    const f=restricted()
    change(f)
    await held(await f.request())
  }
})

// Test-only second data source, not a catalog privilege or a deployable service.
async function isolatedAuthority(t,f){
  const {DatabaseSync}=await import("node:sqlite")
  const {mkdtempSync,rmSync}=await import("node:fs")
  const {tmpdir}=await import("node:os")
  const {join}=await import("node:path")
  const dir=mkdtempSync(join(tmpdir(),"w08-review-")), file=join(dir,"authority.db")
  const stores=[]
  function close(){for(const db of stores.splice(0))db.close()}
  t.after(()=>{close();rmSync(dir,{recursive:true,force:true})})
  function open(){
    const db=new DatabaseSync(file)
    stores.push(db)
    return db
  }
  const db=open()
  db.exec(`CREATE TABLE ticket(id TEXT PRIMARY KEY, scope TEXT, grant_json TEXT, used INTEGER);
    CREATE TABLE sessions(id TEXT PRIMARY KEY, actor TEXT, aal TEXT, not_after INTEGER);
    CREATE TABLE identity_revision(session_id TEXT PRIMARY KEY, revision TEXT, closed_at INTEGER);
    CREATE TABLE publication(productId TEXT PRIMARY KEY, version INTEGER, publication TEXT, active INTEGER)`)
  const live=f.live
  db.prepare("INSERT INTO ticket VALUES(?,?,?,0)").run(f.issued.requestId,f.issued.scope,JSON.stringify(f.issued))
  db.prepare("INSERT INTO sessions VALUES(?,?,?,?)").run(live.session_id,live.actor,live.aal,live.expiresAt)
  db.prepare("INSERT INTO identity_revision VALUES(?,?,NULL)").run(live.session_id,live.revision)
  db.prepare("INSERT INTO publication VALUES(?,?,?,1)").run(live.productId,live.version,live.publication)
  function worker(){
    const store=open()
    return f.build({
      claim:async({requestId,scope})=>{
        const row=store.prepare("UPDATE ticket SET used=1 WHERE id=? AND scope=? AND used=0 RETURNING grant_json")
          .get(requestId,scope)
        return row ? JSON.parse(row.grant_json) : null
      },
      current:async({requestId,scope})=>{
        const row=store.prepare(`SELECT t.id AS requestId,t.scope,s.actor,s.aal,s.id AS session_id,
          s.not_after AS expiresAt,i.revision,i.closed_at,p.productId,p.version,p.publication
          FROM ticket t JOIN sessions s ON s.id=? JOIN identity_revision i ON i.session_id=s.id
          JOIN publication p ON p.productId=json_extract(t.grant_json,'$.productId')
          WHERE t.id=? AND t.scope=? AND t.used=1 AND s.not_after>unixepoch() AND p.active=1`)
          .get(f.env.W08_REVIEW_SESSION_ID,requestId,scope)
        return row ? {...row,live:true,published:true} : null
      }
    })
  }
  return {db,worker,close}
}

test("B3: atomic ticket consumption across independent handlers and after reopening the store",async t=>{
  const f=restricted(), {worker,close}=await isolatedAuthority(t,f)
  const results=await Promise.all([worker()(),worker()()])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,403])
  close()
  await held(await worker()())
  assert.equal(f.trace.filter(s=>String(s).startsWith("SELECT")).length,2)
})

test("B3: committed revocations on an independent connection defeat a still-valid native response",async t=>{
  for(const change of ["DELETE FROM sessions","UPDATE sessions SET not_after=1",
    "UPDATE sessions SET aal='aal1'","UPDATE identity_revision SET closed_at=unixepoch()",
    "UPDATE identity_revision SET revision='renewed'","UPDATE publication SET active=0"]){
    const f=restricted(), {db,worker}=await isolatedAuthority(t,f)
    let releases=0
    f.controls.onRelease=()=>{if(++releases===2)db.exec(change)}
    await held(await worker()())
    assert.equal(releases,2)
    assert.equal(f.logs.at(-1).stage,"release")
  }
})
