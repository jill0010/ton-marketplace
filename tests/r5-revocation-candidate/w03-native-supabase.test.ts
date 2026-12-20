// Real native Supabase Auth / JWT / PostgREST and HTTP handler.
// This is an isolated synthetic catalog and observer fixture, not TON proof
// cryptography, a live chain, an Edge gateway deployment, or a release approval.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { createOrderStatusHandler } from "../../supabase/functions/marketplace-v3-mainnet-order-status/handler.ts";

const api = Deno.env.get("W03_LOCAL_API")!;
const anonKey = Deno.env.get("W03_LOCAL_ANON")!;
const serviceKey = Deno.env.get("W03_LOCAL_SERVICE")!;
const pgPassword = Deno.env.get("PGPASSWORD")!;
const marketFriendly = "EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg";
const historicalFriendly = "EQCHjJeq3pV4awBXTx7eo7NxZktxybT4Gz3UkDI37Ta-QL-v";
const market = "0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5";
const historical = "0:878c97aade95786b00574f1edea3b371664b71c9b4f81b3dd4903237ed36be40";
const wallet = "0:" + "a".repeat(64);
const seller = "0:" + "b".repeat(64);
const nft = "0:" + "c".repeat(64);
const treasury = "0:" + "d".repeat(64);
const escrow = "0:" + "e".repeat(64);
const product = "9007199254740993";
const chainOrder = "18446744073709551615";
const catalog = "f1000000-0000-4000-8000-000000000001";
const order = "f1000000-0000-4000-8000-000000000002";
const oldOrder = "f1000000-0000-4000-8000-000000000003";
const intentTable = "public.marketplace_v3_mainnet_purchase_intents";
const orderTable = "public.marketplace_v3_mainnet_orders";
const receiptTable = "public.marketplace_v3_mainnet_receipts";
const progressTable = "public.marketplace_v3_mainnet_settlement_progress";
const proofTable = "private.wallet_identity_sessions";
const reader = "w03_v3_order_status_snapshot";
const writer = "w03_v3_prepare_unsigned";
const snapshotName = "w03_v3_catalog_snapshot";
const proofName = "get_current_ton_wallet_identity";
const bindProof = "bind_verified_ton_wallet_identity";
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function check(condition: unknown, label: string): asserts condition {
  if (!condition) throw Error(label);
}
function equal(actual: unknown, expected: unknown, label: string) {
  check(actual === expected, label + " (unexpected result)");
}
function quoted(s: string) { return "'" + s.replaceAll("'", "''") + "'"; }
function pass(label: string) { console.log("PASS " + label); }
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function pgCommand(sql?: string, app = "w03_fixture", admin = false) {
  return new Deno.Command("/usr/bin/psql", {
    args: ["-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1", ...(sql === undefined ? [] : ["-c", sql])],
    clearEnv: true,
    env: { PGHOST:"127.0.0.1", PGPORT:"54322", PGUSER:admin ? "supabase_admin" : "postgres", PGDATABASE:"postgres",
      PGPASSWORD:pgPassword, PGOPTIONS:"-c statement_timeout=30000 -c lock_timeout=25000",
      PGAPPNAME:app, PATH:"/usr/bin:/bin" },
    stdin: sql === undefined ? "piped" : "null",
    stdout:"piped", stderr:"piped",
  });
}
async function sql(query: string, admin = false) {
  const result = await pgCommand(query,"w03_fixture",admin).output();
  // The fixture SQL never contains JWTs, key material or real customer data.
  if (!result.success) throw Error("Local fixture SQL failed: " + new TextDecoder().decode(result.stderr));
  return new TextDecoder().decode(result.stdout).trim();
}
function okRpc<T>(result:{data:T;error:unknown}, label:string): T {
  if (result.error) {
    const code = (result.error as {code?:unknown}).code;
    throw Error(label + " RPC error; code=" + String(code ?? "unknown"));
  }
  return result.data;
}
function noAuthority(value:Record<string,unknown>) {
  equal(value.maySign,false,"maySign");
  equal(value.mayBroadcast,false,"mayBroadcast");
}
async function request(token: string, marketAddress = marketFriendly, productId = product) {
  const response = await fetch("http://127.0.0.1:54331",{
    method:"POST",
    headers: {origin:"http://localhost:5173","content-type":"application/json",authorization:"Bearer "+token},
    body: JSON.stringify({product_id:productId,marketplace_address:marketAddress,buyer_address:wallet}),
  });
  equal(response.headers.get("cache-control"),"no-store","no-store");
  return {status: response.status, body: await response.json() as Record<string,unknown>};
}

Deno.test("W03 native Auth + PostgREST + actual V3 order status HTTP integration", async () => {
  equal(api,"http://127.0.0.1:54321","isolated local API");
  check(anonKey?.length > 20 && serviceKey?.length > 20 && anonKey !== serviceKey && pgPassword,"local fixture credentials");
  const service = createClient(api,serviceKey,opts);
  const anon = createClient(api,anonKey,opts);
  // Poll only the native PostgREST schema cache; never fall back to SQL reads.
  let ready = false;
  for(let n=0;n<40;n++) {
    const r = await service.rpc(snapshotName,{catalog});
    if(!r.error) { ready = true; break; }
    if(r.error.code !== "PGRST202") throw Error("Native schema readiness: " + r.error.code);
    await delay(500);
  }
  check(ready,"native PostgREST loaded candidate RPCs");
  async function actor() {
    const client = createClient(api,anonKey,opts);
    const {data,error} = await client.auth.signInAnonymously();
    check(!error && data.user?.is_anonymous === true && data.session?.access_token,"native anonymous sign-in");
    const id = data.user.id, token = data.session.access_token;
    const {data:u,error:ue} = await service.auth.getUser(token);
    const {data:c,error:ce} = await service.auth.getClaims(token);
    check(!ue && u.user?.id===id && u.user.is_anonymous===true,"native getUser");
    check(!ce && c?.claims?.sub===id,"native JWT signature / claims");
    const claims = c.claims as {session_id?:unknown;aal?:unknown;exp?:unknown};
    check(uuid.test(id) && typeof claims.session_id==="string" && uuid.test(claims.session_id) &&
      claims.aal==="aal1" && typeof claims.exp==="number" && Number.isSafeInteger(claims.exp),
      "native session UUID/AAL/expiry");
    const session = claims.session_id;
    equal(await sql("select count(*) from auth.sessions where id="+quoted(session)+" and user_id="+quoted(id)+" and aal::text='aal1'"),"1","physical native session");
    // Synthesize only the pre-verified TON proof input. The real one-time DB
    // binder consumes a challenge and creates the canonical identity.
    const challenge = "w03-synthetic-" + id;
    await sql("insert into public.ton_proof_challenges values("+quoted(challenge)+",extract(epoch from now())::bigint+300,"+quoted(id)+")");
    equal(okRpc(await service.rpc(bindProof,{p_payload:challenge,p_attempt_id:id,p_now:Math.floor(Date.now()/1000),
      p_network:"-239",p_raw_address:wallet,p_wallet_version:"V5R1",p_verified_at:new Date(Date.now()-1000).toISOString()}),"proof binder"),true,"proof binder consumed challenge");
    equal(await sql("select count(*) from public.ton_proof_challenges where payload="+quoted(challenge)),"0","challenge consumed");
    const proof = okRpc(await service.rpc(proofName,{p_auth_user_id:id}),"proof lookup");
    check(Array.isArray(proof) && proof.length===1 && uuid.test(proof[0].wallet_identity_id) &&
      proof[0].wallet_address===wallet && proof[0].network==="-239" && proof[0].proof_expires_at.startsWith("9999-"),
      "native persistent canonical wallet projection");
    return {client,id,token,session,exp:claims.exp,identity:proof[0].wallet_identity_id as string,
      revision:proof[0].verified_at as string,expiry:proof[0].proof_expires_at as string};
  }
  const a=await actor(), b=await actor();
  check(a.id!==b.id && a.session!==b.session && a.identity===b.identity,"two native actors share exact wallet but not session");
  pass("native anonymous JWT claims, native sessions and real challenge binding");
  await sql("insert into public.products(id,type,price,currency,status,delivery_mode,listing_kind,product_metadata,marketplace_contract_address,marketplace_product_id,nft_item_address,seller_wallet_raw) values ("+
    quoted(catalog)+",'username',1,'TON','listed','escrow','fixed_price',"+
    quoted('{"v3_mainnet_product_id":"'+product+'","v3_mainnet_marketplace_address":"'+marketFriendly+'","precision_probe":18446744073709551615}')+"::jsonb,"+
    quoted(marketFriendly)+","+product+","+quoted(nft)+","+quoted(seller)+")");
  const snapshot=okRpc(await service.rpc(snapshotName,{catalog}),"opaque catalog snapshot");
  check(typeof snapshot==="string" && snapshot.includes("18446744073709551615") &&
    JSON.parse(snapshot).marketplace_product_id===product,"PostgREST preserves opaque catalog uint64");
  function admission(actor:typeof a) {
    return {a:actor.id,s:actor.session,level:"aal1",token_exp:new Date(actor.exp*1000).toISOString(),
      w:actor.identity,wallet,revision:actor.revision,expiry:actor.expiry};
  }
  const baseRead={...admission(a),market,product};
  const deadline=Math.floor(Date.now()/1000)+240;
  const write={...baseRead,catalog,price:"1000000000",query_id:"700001",deadline,expected_catalog_text:snapshot};
  if (Deno.env.get("W03_LOCAL_MODE")==="managed") {
    // Native helper ACLs are not a browser/service RPC entry point. The
    // installer asserts exact ownership/ACL before commit; exercise denial
    // and physical lock behavior on the independent managed native stack.
    for (const role of ["anon","authenticated","service_role","authenticator","w03_v3_buyer_writer","w03_v3_status_reader"]) {
      for (const [helper,allowed] of [["writer_admit","w03_v3_buyer_writer"],["reader_admit","w03_v3_status_reader"]]) {
        equal(await sql("select has_function_privilege("+quoted(role)+","+
          quoted("w03_managed_auth_private."+helper+"(uuid,uuid,text,timestamptz)")+",'EXECUTE')"),
          role===allowed?"t":"f","exact helper execute ACL");
      }
    }
    // Return only after a visible marker from an open SQL transaction.
    async function hold(query:string, app:string, action:()=>Promise<void>, useAdmin=false) {
      const holder=pgCommand(undefined,app,useAdmin).spawn();
      const input=holder.stdin.getWriter();
      const output=holder.stdout.pipeThrough(new TextDecoderStream()).getReader();
      const err=new Response(holder.stderr).text();
      try {
        await input.write(new TextEncoder().encode("begin; "+query+"; select 'W03_HELD';\n"));
        let seen="";
        while (!seen.includes("W03_HELD")) {
          const r=await output.read();
          check(!r.done,"managed holder started");
          seen+=r.value;
        }
        await action();
        await input.write(new TextEncoder().encode("commit;\n"));
        await input.close();
        check((await holder.status).success,"managed holder committed");
      } finally {
        try { holder.kill("SIGTERM"); } catch { /* exited */ }
        try { await input.abort(); } catch { /* closed */ }
        try { await output.cancel(); } catch { /* closed */ }
        await holder.status; await err;
      }
    }
    async function waiter(app:string) {
      for(let i=0;i<100;i++) {
        if (await sql("select count(*) from pg_stat_activity a where exists(select 1 from pg_stat_activity h where h.application_name="+
            quoted(app)+" and h.pid=any(pg_blocking_pids(a.pid)))")!=="0") return;
        await delay(100);
      }
      throw Error("Managed native lock was not observed");
    }
    for (const name of [writer,reader]) {
      const args=name===writer?write:baseRead;
      const label=name===writer?"w03_managed_writer_wait":"w03_managed_reader_wait";
      const bad=okRpc(await service.rpc(name,{...args,level:"aal2"}),"wrong native AAL");
      equal(bad.outcome,"denied","exact native AAL");
      const state:{result?:Promise<{data:unknown;error:unknown}>}={};
      try {
        await hold("select 1 from auth.users where id="+quoted(a.id)+" for update",label,async()=>{
          // Expiry is accepted at entry, but must become invalid while
          // waiting for the *actual native row* lock in either RPC.
          const exp=Date.now()+3000;
          state.result=Promise.resolve(service.rpc(name,{...args,token_exp:new Date(exp).toISOString()}));
          await waiter(label);
          await delay(Math.max(0,exp-Date.now()+150));
        });
        check(state.result,"managed RPC started");
        equal((okRpc(await state.result,"expired managed native lock") as {outcome:string}).outcome,"denied",
          "expiry elapsed while native lock was held");
      } finally { if(state.result) await state.result.catch(()=>{}); }
    }
    equal(await sql("select count(*) from "+intentTable),"0","expired writers never create intents");
    pass("managed native helper exact ACL/AAL and token expiry during actual writer/reader lock waits");

    // Call first: trusted service invokes the *same business RPC* in an open
    // transaction, not the helper directly. Genuine GoTrue logout waits for
    // its session row; only after commit can logout remove the session.
    for (const name of [writer,reader]) {
      const c=await actor();
      const v=admission(c);
      const args=[quoted(v.a),quoted(v.s),quoted(v.level),quoted(v.token_exp),
        quoted(v.w),quoted(v.wallet),quoted(v.revision),quoted(v.expiry)];
      const call=name===writer ?
        "public."+writer+"("+[...args,quoted(catalog),quoted(market),product,"1000000000","700009",String(deadline),quoted("{}")].join(",")+")" :
        "public."+reader+"("+[...args,quoted(market),product].join(",")+")";
      const label=name===writer?"w03_managed_writer_logout":"w03_managed_reader_logout";
      const state:{pending?:ReturnType<typeof c.client.auth.signOut>}={};
      try {
        await hold("set local role service_role; select "+call,label,async()=>{
          state.pending=c.client.auth.signOut({scope:"local"});
          await waiter(label);
        },true);
        check(state.pending,"native logout started");
        check(!(await state.pending).error,"actual native logout completed after RPC transaction");
      } finally { if(state.pending) await state.pending.catch(()=>{}); }
      equal(await sql("select count(*) from auth.sessions where id="+quoted(c.session)),"0","native session removed");
      const denied=okRpc(await service.rpc(name,name===writer?{...write,...v}:{...baseRead,...v}),"old session after native logout");
      equal(denied.outcome,"denied","old native session cannot be admitted");
    }
    // Revocation first: synthetic local deletion holds the actual native
    // session row; both real PostgREST RPC calls wait and then deny. The
    // call-first case above uses actual GoTrue's logout endpoint.
    for(const name of [writer,reader]) {
      const c=await actor(), label=name===writer?"w03_managed_writer_delete":"w03_managed_reader_delete";
      const args=name===writer?{...write,...admission(c)}:{...baseRead,...admission(c)};
      const state:{pending?:Promise<{data:unknown;error:unknown}>}={};
      try {
        await hold("delete from auth.sessions where id="+quoted(c.session),label,async()=>{
          state.pending=Promise.resolve(service.rpc(name,args));
          await waiter(label);
        },true);
        check(state.pending,"revocation-first RPC started");
        equal((okRpc(await state.pending,"revocation-first managed RPC") as {outcome:string}).outcome,"denied","deleted native session fail closed");
      } finally {if(state.pending) await state.pending.catch(()=>{});}
    }
    equal(await sql("select count(*) from "+intentTable),"0","logout race creates no unsigned intent");
    pass("managed writer and reader retain real native session locks through outer transaction; both race orders deny stale session");
  }
  for(const client of [anon,a.client]) {
    for(const [name,args] of [[snapshotName,{catalog}],[writer,write],[reader,baseRead]] as const) {
      const r=await client.rpc(name,args);
      check(r.error && ["42501","PGRST202"].includes(r.error.code),"anon/authenticated RPC execution denied");
    }
  }
  pass("browser roles cannot invoke candidate service-only RPCs");
  // P4: an ordinary, real password-verified identity on this disposable
  // native stack is not the anonymous wallet-bound buyer principal.
  // Exercise both the browser-to-service ACL and the service-to-RPC native
  // identity gate with copied fixture wallet/admission arguments.
  {
    const ordinary=createClient(api,anonKey,opts);
    const email="w03-p4-ordinary-"+crypto.randomUUID()+"@example.invalid";
    const password="W03-fixture!"+crypto.randomUUID();
    let ordinaryId: string | undefined;
    try {
      const created=await service.auth.admin.createUser({email,password,email_confirm:true});
      check(!created.error && created.data.user && created.data.user.is_anonymous!==true,
        "P4 disposable ordinary identity created");
      ordinaryId=created.data.user.id;
      const signed=await ordinary.auth.signInWithPassword({email,password});
      check(!signed.error && signed.data.user?.id===ordinaryId && signed.data.session?.access_token,
        "P4 native ordinary password session");
      const verified=await service.auth.getClaims(signed.data.session.access_token);
      check(!verified.error && verified.data?.claims?.sub===ordinaryId &&
        verified.data.claims.role==="authenticated","P4 verified ordinary JWT");
      const nativeClaims=verified.data.claims as {session_id?:unknown;aal?:unknown;exp?:unknown};
      check(uuid.test(ordinaryId) && typeof nativeClaims.session_id==="string" &&
        uuid.test(nativeClaims.session_id) && nativeClaims.aal==="aal1" &&
        typeof nativeClaims.exp==="number" && Number.isSafeInteger(nativeClaims.exp),
        "P4 ordinary session claims");
      equal(await sql("select count(*) from auth.users where id="+quoted(ordinaryId)+" and is_anonymous is false"),
        "1","P4 native ordinary identity");
      equal(await sql("select count(*) from auth.sessions where id="+quoted(nativeClaims.session_id)+
        " and user_id="+quoted(ordinaryId)),"1","P4 native ordinary session binding");
      for(const [name,args] of [[snapshotName,{catalog}],[writer,write],[reader,baseRead]] as const) {
        const result=await ordinary.rpc(name,args);
        check(result.error && ["42501","PGRST202"].includes(result.error.code),
          "P4 ordinary authenticated direct service-only RPC denied");
      }
      const copiedAdmission={...admission(a),a:ordinaryId,s:nativeClaims.session_id,
        level:"aal1",token_exp:new Date(nativeClaims.exp*1000).toISOString()};
      const rejectedIntent=okRpc(await service.rpc(writer,{...write,...copiedAdmission}),
        "P4 service admission with real ordinary identity and copied wallet");
      equal(rejectedIntent.outcome,"denied","P4 ordinary actor cannot use buyer-writer route");
      noAuthority(rejectedIntent);
      const rejectedRead=okRpc(await service.rpc(reader,{...baseRead,...copiedAdmission}),
        "P4 service reader with real ordinary identity and copied wallet");
      equal(JSON.stringify(rejectedRead),'{"outcome":"denied"}',"P4 ordinary actor cannot use buyer-reader route");
      equal(await sql("select count(*) from "+intentTable),"0","P4 denied actor created no unsigned intent");
      equal(await sql("select count(*) from "+orderTable),"0","P4 denied actor created no chain order");
      check(!(await ordinary.auth.signOut({scope:"local"})).error,"P4 local fixture signout");
      pass("P4 ordinary native identity cannot reach service-only buyer RPCs or borrow wallet authority");
    } finally {
      // This account was created inside the verified loopback fixture above.
      // Never run this native test against the real Staging tenant.
      if(ordinaryId) {
        const removed=await service.auth.admin.deleteUser(ordinaryId);
        check(!removed.error,"P4 disposable ordinary identity cleanup");
      }
    }
  }
  const both=await Promise.all([service.rpc(writer,write),service.rpc(writer,write)]);
  const results=both.map((r,i)=>okRpc(r,"concurrent writer "+i));
  equal(results.map(r=>r.outcome).sort().join(","),"created,recovered","concurrent native RPC create/recover");
  check(uuid.test(results[0].intent_id) && results[0].intent_id===results[1].intent_id,"exact immutable intent recovery");
  results.forEach(noAuthority);
  const intent=results[0].intent_id as string;
  const denied=okRpc(await service.rpc(writer,{...write,...admission(b),query_id:"700002"}),"other actor writer");
  equal(denied.outcome,"denied","different actor same-wallet writer denied"); noAuthority(denied);
  equal(await sql("select count(*) from "+intentTable),"1","only one prepared intent");
  equal(await sql("select count(*) from "+orderTable),"0","unsigned RPC cannot create chain order");
  pass("real concurrent PostgREST create/recover and actor isolation");
  const controller=new AbortController();
  const env:Record<string,string>={SUPABASE_URL:api,SUPABASE_SERVICE_ROLE_KEY:serviceKey,
    V3_MAINNET_MARKETPLACE_ADDRESS:marketFriendly,V3_MAINNET_TREASURY_ADDRESS:treasury};
  const server=Deno.serve({hostname:"127.0.0.1",port:54331,signal:controller.signal,onListen:()=>{}},
    createOrderStatusHandler({env:key=>env[key],client:createClient,now:Date.now}));
  try {
    let response=await request(a.token);
    equal(response.status,200,"prepared-only status"); equal(response.body.found,false,"prepared intent without chain order"); noAuthority(response.body);
    // Synthetic verified observer row: use the real, service-only binder.
    function orderInsert(id:string, ns:string, chain:string, q:string) {
      return "insert into "+orderTable+"(id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,escrow_raw,price_nano,reserve_nano) values ("+
        [quoted(id),quoted(ns),chain,product,q,quoted(wallet),quoted(seller),quoted(nft),quoted(escrow),"1000000000","200000000"].join(",")+")";
    }
    await sql(orderInsert(order,market,chainOrder,"700001"));
    equal(okRpc(await service.rpc("mainnet_s09_bind_chain_order_intent",{p_intent_id:intent,p_order_id:order,p_deadline_seconds:deadline}),"bind order"),true,"real S09 order binder");
    await sql(orderInsert(oldOrder,historical,"10","11"));
    await sql("insert into "+intentTable+"(catalog_product_id,requester_id,marketplace_raw,chain_product_id,buyer_wallet_raw,price_nano,payment_query_id,deadline_seconds,state,bound_order_id) values ("+
      [quoted(catalog),quoted(a.id),quoted(historical),product,quoted(wallet),"1000000000","11",String(deadline),"'observed'",quoted(oldOrder)].join(",")+")");
    await sql("insert into "+progressTable+"(marketplace_raw,chain_order_id,vault_raw,statement_hash,stage) values ("+
      [quoted(market),chainOrder,quoted(escrow),quoted("f".repeat(64)),"'prepared_only'"].join(",")+")");
    response=await request(a.token);
    equal(response.status,200,"actual HTTP status");
    equal(response.body.order_id,chainOrder,"uint64 order exact");
    equal(response.body.product_id,product,"uint64 product exact");
    equal(response.body.intent_id,intent,"correct observed intent");
    equal(response.body.completed,false,"progress is not finality");
    equal(response.body.settlement_progress,"prepared_only","atomic progress projection");
    noAuthority(response.body);
    check(!("receipts" in response.body) && !("requester_id" in response.body),"no privileged row leakage");
    response=await request(a.token,historicalFriendly);
    equal(response.status,200,"historical HTTP status");
    equal(response.body.order_id,"10","historical namespace independent");
    equal((await request(b.token)).body.found,false,"same wallet other actor no existence");
    equal((await request(b.token,marketFriendly,"9007199254740994")).body.found,false,"absent product indistinguishable");
    equal((await request("invalid.jwt.invalid.jwt.invalid")).status,403,"invalid native JWT");
    for(const args of [{...baseRead,s:b.session},{...baseRead,token_exp:"2000-01-01T00:00:00Z"},
                       {...baseRead,revision:"2000-01-01T00:00:00Z"}]) {
      const v=okRpc(await service.rpc(reader,args),"denied native snapshot");
      equal(JSON.stringify(v),'{"outcome":"denied"}',"native session/expiry/revision denied");
    }
    pass("real HTTP read, exact uint64, historical scope, JWT and actor isolation");
    const required=[
      ["payment_inbound",market,"1000000000"],["nft_delivery",nft,"0"],
      ["reserve_refund_receipt",wallet,"200000000"],["seller_payout",seller,"990000000"],
      ["platform_payout",treasury,"10000000"],
    ];
    await sql("update "+orderTable+" set payment_state='finalized',nft_delivery_state='finalized',reserve_state='refunded',settlement_state='finalized',payment_tx_hash="+
      quoted("1".repeat(64))+",nft_delivery_tx_hash="+quoted("2".repeat(64))+" where id="+quoted(order));
    equal((await request(a.token)).status,502,"missing receipts fail closed");
    for (const [i,[kind,account,amount]] of required.entries()) {
      const tx=String(i+1).repeat(64);
      await sql("insert into "+receiptTable+"(order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,amount_nano,tx_success,recipient_finalized,block_seqno) values ("+
        [quoted(order),quoted(kind),quoted(account),quoted(tx),quoted(String(i+5).repeat(64)),String(9007199254740995n+BigInt(i)),amount,"true","true","100"].join(",")+")");
    }
    response=await request(a.token);
    equal(response.status,200,"five matching synthetic recipient receipts");
    equal(response.body.completed,true,"completed projection");
    noAuthority(response.body);
    await sql("update "+receiptTable+" set recipient_finalized=false where order_id="+quoted(order)+" and evidence_kind='reserve_refund_receipt'");
    equal((await request(a.token)).status,502,"unfinalized refund fails closed");
    await sql("update "+receiptTable+" set recipient_finalized=true where order_id="+quoted(order)+" and evidence_kind='reserve_refund_receipt'");
    await sql("insert into "+receiptTable+"(order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,amount_nano,tx_success,recipient_finalized,block_seqno) values ("+
      [quoted(order),"'reserve_refund_receipt'",quoted(wallet),quoted("a".repeat(64)),quoted("b".repeat(64)),"10","1","true","true","100"].join(",")+")");
    equal((await request(a.token)).status,502,"duplicate refund receipt fails closed");
    await sql("delete from "+receiptTable+" where order_id="+quoted(order)+" and tx_hash="+quoted("a".repeat(64)));
    equal((await request(a.token)).body.completed,true,"restored observer projection");
    pass("real atomic receipt snapshot: missing, unfinalized, duplicate and exact complete");
    // Reproof wins the real PostgREST lock race, retaining the same expiry.
    const holder=pgCommand(undefined,"w03_reproof_holder").spawn();
    const input=holder.stdin.getWriter(), output=holder.stdout.pipeThrough(new TextDecoderStream()).getReader();
    const err=new Response(holder.stderr).text();
    let readerRequest:Promise<Awaited<ReturnType<typeof request>>>|undefined;
    try {
      await input.write(new TextEncoder().encode("begin; update "+proofTable+" set proof_verified_at=proof_verified_at+interval '1 microsecond' where auth_user_id="+quoted(a.id)+"; select 'held';\n"));
      const held=await output.read();
      check(!held.done && held.value.includes("held"),"real reproof transaction holds lock");
      readerRequest=request(a.token);
      let blocked=false;
      for(let i=0;i<80;i++) {
        if(await sql("select count(*) from pg_stat_activity a where exists(select 1 from pg_stat_activity h where h.application_name='w03_reproof_holder' and h.pid=any(pg_blocking_pids(a.pid)))")!=="0") {
          blocked=true; break;
        }
        await delay(100);
      }
      check(blocked,"native SQL observed real PostgREST waiter");
      await input.write(new TextEncoder().encode("commit;\n"));
      await input.close();
      const state=await holder.status;
      check(state.success,"reproof holder committed");
      equal((await readerRequest).status,403,"HTTP fails closed after concurrent reproof");
    } finally {
      try { holder.kill("SIGTERM"); } catch { /* already exited */ }
      try { await input.abort(); } catch { /* closed */ }
      try { await output.cancel(); } catch { /* closed */ }
      await holder.status; await err;
      if(readerRequest) await readerRequest.catch(()=>{});
    }
    equal((await request(a.token)).body.completed,true,"new request sees new canonical revision");
    pass("native PostgREST transaction waited on same-expiry reproof, stale HTTP denied");
    // Remove service RPC access in ONLY the fixture to prove absence of any
    // fallback from the actual HTTP handler into legacy raw table reads.
    const sig="public."+reader+"(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,text,numeric)";
    await sql("revoke execute on function "+sig+" from service_role",true);
    try { equal((await request(a.token)).status,502,"unavailable atomic RPC fails closed"); }
    finally { await sql("grant execute on function "+sig+" to service_role",true); }
    equal((await request(a.token)).body.completed,true,"service RPC restored");
    // Native sign-out revokes the session. Old access token must not be
    // enough even if GoTrue's JWT remains cryptographically valid.
    const signedOut=await a.client.auth.signOut({scope:"local"});
    check(!signedOut.error,"native local signout");
    equal(await sql("select count(*) from auth.sessions where id="+quoted(a.session)),"0","native session deleted");
    equal((await request(a.token)).status,403,"old JWT denied after actual native signout");
    equal(await sql("select count(*) from "+intentTable),"2","read path never creates intents");
    equal(await sql("select count(*) from "+orderTable),"2","read path never creates orders");
    equal(await sql("select count(*) from "+receiptTable),"5","read path never mutates receipts");
    pass("missing service RPC and actual native logout fail closed; no view-side writes");
  } finally {
    controller.abort();
    await server.finished;
  }
});


// W03-B3: synthetic positive-control lifecycle on the disposable native stack.
// Never use a hosted URL, project reference, or hosted test identity here.
Deno.test("W03 empty API probe: native ordinary Auth, least privilege, restricted cleanup", async () => {
  equal(api, "http://127.0.0.1:54321", "local-only probe API");
  check(anonKey?.length > 20 && serviceKey?.length > 20 && anonKey !== serviceKey && pgPassword,
    "local-only synthetic credentials");
  const name = "w03_synthetic_api_acceptance_probe";
  const closed = "w03_synthetic_api_closed_control";
  const table = "public." + name;
  const other = "public." + closed;
  const empty = `to_regclass('${table}') IS NULL AND to_regtype('${table}') IS NULL
    AND to_regtype('public._${name}') IS NULL AND to_regclass('${other}') IS NULL
    AND to_regtype('${other}') IS NULL AND to_regtype('public._${closed}') IS NULL`;
  const baselineQuery = `SELECT md5(jsonb_build_object(
    'schema',(SELECT jsonb_agg(to_jsonb(n) ORDER BY oid) FROM pg_namespace n WHERE nspname IN ('public','private','auth')),
    'relations',(SELECT jsonb_agg(jsonb_build_array(c.oid,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.reltype) ORDER BY c.oid)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private','auth')),
    'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY oid) FROM pg_policy p WHERE polrelid IN
      (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private','auth'))),
    'default_acl',(SELECT jsonb_agg(to_jsonb(d) ORDER BY oid) FROM pg_default_acl d),
    'users',(SELECT count(*) FROM auth.users),'sessions',(SELECT count(*) FROM auth.sessions)
    )::text)`;
  equal(await sql("SELECT " + empty), "t", "probe/control names absent");
  const baseline = await sql(baselineQuery);
  const service = createClient(api, serviceKey, opts);
  const ordinary = createClient(api, anonKey, opts);
  const email = "w03-probe-" + crypto.randomUUID() + "@example.invalid";
  const password = "W03-fixture!" + crypto.randomUUID();
  let id: string | undefined;
  let installed = false;
  let probeOid: string | undefined;
  const guard = `
    SELECT 1/(((
      SELECT c.relkind='r' AND c.relpersistence='p' AND c.relrowsecurity AND c.relforcerowsecurity
        AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)
        AND c.reltoastrelid=0 AND NOT c.relispartition
        AND (SELECT count(*) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped)=1
        AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum=1 AND a.attname='probe_id'
          AND a.atttypid='int4'::regtype AND a.attnotnull AND a.attacl IS NULL AND a.attidentity='' AND a.attgenerated='')
        AND (SELECT count(*) FROM pg_constraint WHERE conrelid=c.oid)=1
        AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=c.oid AND contype='c' AND convalidated AND pg_get_constraintdef(oid)='CHECK (false)')
        AND NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=c.oid)
        AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=c.oid)
        AND NOT EXISTS(SELECT 1 FROM pg_index WHERE indrelid=c.oid)
        AND NOT EXISTS(SELECT 1 FROM pg_attrdef WHERE adrelid=c.oid)
        AND NOT EXISTS(SELECT 1 FROM pg_inherits WHERE inhrelid=c.oid OR inhparent=c.oid)
        AND (SELECT count(*) FROM aclexplode(c.relacl) a WHERE a.grantee<>c.relowner)=2
        AND NOT EXISTS(SELECT 1 FROM aclexplode(c.relacl) a WHERE a.grantee<>c.relowner AND
          (a.grantee NOT IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon','authenticated')) OR a.privilege_type<>'SELECT' OR a.is_grantable))
        AND NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role','authenticator') AND
          (has_table_privilege(r.oid,c.oid,'SELECT')<>(r.rolname IN ('anon','authenticated'))
            OR has_table_privilege(r.oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
            OR has_any_column_privilege(r.oid,c.oid,'INSERT,UPDATE,REFERENCES')
            OR has_table_privilege(r.oid,c.oid,'SELECT WITH GRANT OPTION')))
        AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.refclassid='pg_class'::regclass AND d.refobjid=c.oid AND NOT
          ((d.classid='pg_type'::regclass AND d.objid=c.reltype AND d.deptype='i') OR
           (d.classid='pg_constraint'::regclass AND d.objid IN (SELECT oid FROM pg_constraint WHERE conrelid=c.oid) AND d.deptype='a')))
      FROM pg_class c WHERE c.oid=to_regclass('${table}')
    ) AND NOT EXISTS(SELECT 1 FROM ${table}))::int);`;
  async function rest(route: string, token: string, method = "GET", body?: string) {
    const response = await fetch(api + "/rest/v1/" + route, {
      method, redirect: "error", headers: {
        apikey: anonKey, authorization: "Bearer " + token, "content-type": "application/json",
      }, ...(body === undefined ? {} : {body}),
    });
    const raw = await response.text();
    let data: unknown;
    if (raw) { try { data = JSON.parse(raw); } catch { throw Error("non-JSON native probe response"); } }
    return {status: response.status, data};
  }
  function deny(r: Awaited<ReturnType<typeof rest>>, label: string) {
    check((r.status === 401 || r.status === 403) &&
      (r.data as {code?: string} | undefined)?.code === "42501", label + " (status " + r.status + ")");
  }
  try {
    await sql(`BEGIN;
      CREATE TABLE ${table}(probe_id integer NOT NULL, CONSTRAINT w03_synthetic_probe_empty CHECK(false));
      ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
      REVOKE ALL ON TABLE ${table} FROM PUBLIC,anon,authenticated,service_role,authenticator;
      GRANT SELECT ON TABLE ${table} TO anon,authenticated;
      CREATE TABLE ${other}(probe_id integer NOT NULL CHECK(false));
      ALTER TABLE ${other} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${other} FORCE ROW LEVEL SECURITY;
      REVOKE ALL ON TABLE ${other} FROM PUBLIC,anon,authenticated,service_role,authenticator;
      ${guard}
      COMMIT; NOTIFY pgrst, 'reload schema';`);
    installed = true;
    probeOid = await sql("SELECT '" + table + "'::regclass::oid");
    check(/^\d+$/.test(probeOid), "installed local probe OID");
    // Wait only for actual REST visibility; never accept a missing endpoint.
    let ready = false;
    for (let n = 0; n < 60; n++) {
      const r = await rest(name + "?select=probe_id", anonKey);
      if (r.status === 200) { equal(JSON.stringify(r.data), "[]", "anon positive control"); ready = true; break; }
      if (r.status !== 404 || (r.data as {code?: string})?.code !== "PGRST205") {
        throw Error("unexpected local schema readiness status " + r.status);
      }
      await delay(250);
    }
    check(ready, "native PostgREST schema cache contains actual empty probe");
    const created = await service.auth.admin.createUser({email, password, email_confirm: true});
    check(!created.error && created.data.user && !created.data.user.is_anonymous, "ordinary fixture identity created");
    id = created.data.user.id;
    const signed = await ordinary.auth.signInWithPassword({email, password});
    check(!signed.error && signed.data.user?.id === id && signed.data.session?.access_token, "native password Auth");
    const token = signed.data.session.access_token;
    const who = await ordinary.auth.getUser();
    check(!who.error && who.data.user?.id === id && !who.data.user.is_anonymous, "native getUser confirms ordinary identity");
    const claims = await ordinary.auth.getClaims(token);
    check(!claims.error && claims.data?.claims?.sub === id && claims.data?.claims?.role === "authenticated",
      "verified ordinary Auth JWT");
    for (const [role, jwt] of [["anon", anonKey], ["authenticated", token]]) {
      const get = await rest(name + "?select=probe_id", jwt);
      equal(get.status, 200, role + " native GET");
      equal(JSON.stringify(get.data), "[]", role + " zero rows");
      equal((await rest(name + "?select=probe_id", jwt, "HEAD")).status, 200, role + " native HEAD");
      deny(await rest(closed + "?select=probe_id", jwt), role + " closed control denied");
      deny(await rest(name, jwt, "POST", '{"probe_id":1}'), role + " insert denied");
      deny(await rest(name + "?probe_id=eq.1", jwt, "PATCH", '{"probe_id":2}'), role + " update denied");
      deny(await rest(name + "?probe_id=eq.1", jwt, "DELETE"), role + " delete denied");
    }
    const logout = await ordinary.auth.signOut({scope:"local"});
    check(!logout.error, "ordinary fixture signout");
    await sql(guard);
    pass("native ordinary Auth/GET/HEAD, empty RLS positive control, two denied closed-control reads and six denied writes");
  } finally {
    // No broad cleanup: refuse a changed identity/dependency; RESTRICT only.
    if (installed) {
      check(probeOid && /^\d+$/.test(probeOid), "cleanup requires captured probe identity");
      await sql(`BEGIN; LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE;
        SELECT 1/((to_regclass('${table}')::oid=${probeOid})::int);
        ${guard}
        DROP TABLE ${table} RESTRICT;
        DROP TABLE ${other} RESTRICT;
        COMMIT; NOTIFY pgrst, 'reload schema';`);
    }
    if (id) {
      const removed = await service.auth.admin.deleteUser(id);
      check(!removed.error, "synthetic ordinary identity cleanup");
    }
  }
  equal(await sql("SELECT " + empty), "t", "probe/control relations and generated types absent");
  equal(await sql(baselineQuery), baseline, "original relation/ACL/policy/Auth inventory restored");
  let gone = false;
  for (let n = 0; n < 60; n++) {
    const r = await rest(name + "?select=probe_id", anonKey);
    if (r.status === 404 && (r.data as {code?: string})?.code === "PGRST205") { gone = true; break; }
    await delay(250);
  }
  check(gone, "cleaned probe route is absent from native cache");
  pass("exact synthetic probe cleanup and independent native catalog/API postcheck");
});
