import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const expected=["native_positive_chain_proof","independent_live_signer_custody","independent_telegram_observer_services","physical_wallet_device_acceptance","immutable_external_archive_and_restore","production_permissions_and_runtime_flags","p2_4_contract_release_prerequisites","independent_final_security_review"];
test("R5 keeps the exact eight original blockers and denies production",()=>{
 const p=JSON.parse(readFileSync(new URL("../../docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json",import.meta.url),"utf8"));
 assert.deepEqual(Object.keys(p.blockers).sort(),expected.sort());
 for(const key of expected)assert.equal(p.blockers[key],"not_verified",key);
 assert.equal(p.decision,"NO_GO");assert.equal(p.realPaymentEnabled,false);assert.equal(p.realTradeEnabled,false);assert.equal(p.productionVerified,false);
});

test("R5 accepted locks, architecture, blocker and device checklist bytes stay unchanged",()=>{
 const evidence=JSON.parse(readFileSync(new URL("./accepted-security-inputs-20bd2d3.json",import.meta.url),"utf8"));
 const expected={"package-lock.json":"0d37e33ad2a926fa9bd908fcc31e541d902d7857","deno.lock":"574912ce4e9741fc5f6b2345d0e813ea3b640521","supabase/functions/deno.lock":"9ded8bf812dd94934a6b81d6fec759a1a54b1b54","docs/operations/FREEGMENT_SHARED_SECURITY_ARCHITECTURE.md":"e8f03a54a6d471085ddb6ba658d0094309f4a268","docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json":"9b55d0f157f48fbaec65848aadc5f4e87318a11b","docs/operations/V4_OFFCHAIN_R5_PHYSICAL_WALLET_ACCEPTANCE.md":"4044f1f33f6dbf25ff0325195c71f7bba140a019"};
 assert.deepEqual(evidence.gitBlob,expected);
 for(const [path,hash] of Object.entries(expected)){
  const bytes=readFileSync(new URL("../../"+path,import.meta.url));
  assert.equal(createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex"),hash,path);
 }
});
test("all twelve physical wallet checks remain explicitly not run",()=>{
 const doc=readFileSync(new URL("../../docs/operations/V4_OFFCHAIN_R5_PHYSICAL_WALLET_ACCEPTANCE.md",import.meta.url),"utf8");
 const rows=doc.split("\n").filter(line=>/^\| R5-\d{2} \|/.test(line));
 assert.equal(rows.length,12);
 for(let i=0;i<12;i++){assert.ok(rows[i].startsWith("| R5-"+String(i+1).padStart(2,"0")+" |"));assert.match(rows[i],/\| not_run \|$/)}
});

test("V4 administrator chain surfaces remain read-only under NO_GO",()=>{
 const ui=readFileSync(new URL("../../src/components/V4ChainAdminControls.tsx",import.meta.url),"utf8");
 const edge=readFileSync(new URL("../../supabase/functions/marketplace-v2-state/index.ts",import.meta.url),"utf8");
 const start=edge.indexOf("async function v4AdminAction("),end=edge.indexOf("\nDeno.serve(",start),handler=edge.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.ok(ui.includes("v4AdminReadOnlyAction(body.action)")&&ui.includes("runBoundAdmin("));
 assert.ok(!/sendTransaction|signData|v4-admin-.*-prepare|challengeAndVerify/.test(ui));
 const boundary=readFileSync(new URL("../../supabase/functions/marketplace-v2-state/admin-read-only.ts",import.meta.url),"utf8");
 assert.ok(handler.includes("return readOnlyAdminHttp(request,body,")&&handler.includes("auth.auth.getUser(token)")&&edge.includes("return await v4AdminAction(request,body)"));
 assert.ok(boundary.indexOf("if(!v4AdminReadOnlyAction(body.action))")>=0);
 assert.ok(boundary.indexOf("if(!v4AdminReadOnlyAction(body.action))")<boundary.indexOf("await ports.authorize("));
 assert.ok(!/SERVICE_ROLE|\.insert\(|payload,validUntil|mayBroadcast:true/.test(handler+boundary));
});

test("R5 parent order decisions cannot use legacy RPCs and listing preparation stays closed",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 for(const [file,kind,child] of [["v4-offchain-admin-appeals.sql","appeal","appeal"],["v4-offchain-admin-unified-root.sql","appeal","appeal"],["v4-offchain-admin-agreements.sql","agreement","agreement"],["v4-offchain-admin-v2-payment.sql","agreement","agreement"]]){
  const s=read("supabase/operations/"+file);
  assert.ok(s.includes("decide_"+kind+"(p_order uuid,p_"+child+" uuid"));
  assert.ok(s.includes("id=p_"+child+" and order_id=p_order for update"));
 }
 for(const [path,child] of [["ChannelAppeals.tsx","p_appeal"],["ChannelAgreements.tsx","p_agreement"]])assert.ok(read("src/components/"+path).includes("Object.freeze({p_order:orderId,"+child));
 const s=read("supabase/functions/marketplace-v2-state/index.ts");
 const start=s.indexOf('if(body.action==="v4-listing-prepare"){'),end=s.indexOf('if (body.action === "v4-testnet-listing-status"',start);
 assert.ok(start>=0&&end>start);
 const section=s.slice(start,end);
 assert.ok(section.includes("listing_enabled:false,maySign:false,mayBroadcast:false"));
 assert.ok(!/\.rpc\(|runGetMethod|v4MainnetPreflight|cachedV4Rate|admission_snapshot_id/.test(section));
});

test("R5 listing admission is review-only and root Telegram identity requires independent numeric pin",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const edge=read("supabase/functions/marketplace-v2-state/index.ts");
 assert.ok(!edge.includes("r5_listing_review"));
 assert.ok(edge.includes("listing_enabled:false,maySign:false,mayBroadcast:false"));
 const sql=read("supabase/operations/v4-admin-center-bot-identity.sql");
 assert.ok(sql.includes("CREATE TABLE v4_ops_private.bot_root_identity_pin"));
 assert.ok(sql.includes("REVOKE ALL ON v4_ops_private.bot_root_identity_pin FROM PUBLIC,anon,authenticated,service_role"));
 assert.ok(!sql.includes("lower(p_username)"));
 const definitions=[...sql.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION ([\w.]+)\(/gm)].map(m=>m[1]);
 assert.ok(definitions.length>0);
 assert.equal(new Set(definitions).size,definitions.length,"duplicate SQL function definitions");
 assert.equal((sql.match(/^BEGIN;$/gm)??[]).length,1);
 assert.equal((sql.match(/^COMMIT;$/gm)??[]).length,1);
 assert.ok(sql.includes("CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$')"));
 assert.ok(sql.includes("p.telegram_id=e.telegram_id AND p.member_revision=e.member_revision"));
 const candidate=read("tests/r5-revocation-candidate/listing-admission.review.sql");
 // Native session lock moved into a separately owned helper. Verify the
 // actual helper body, exact scope and call order, not a token anywhere in SQL.
 const lifecycle=read("tests/r5-revocation-candidate/oauth.review.sql");
 const helper=lifecycle.match(/create function v4_channel_admin_private\.r5_auth_session_live\(a uuid,s uuid\)[\s\S]*?end \$r5auth\$;/);
 assert.ok(helper,"exact native session lock helper missing");
 const h=helper[0];
 assert.ok(h.includes("volatile security definer set search_path=''"));
 assert.ok(h.includes("if a is null or s is null then return false;end if;"));
 const lock=h.indexOf("perform 1 from auth.sessions x where x.id=s and x.user_id=a for share;");
 const missing=h.indexOf("if not found then return false;end if;");
 const expiry=h.indexOf("return exists(select 1 from auth.sessions x where x.id=s and x.user_id=a and (x.not_after is null or x.not_after>clock_timestamp()));");
 assert.ok(lock>=0&&lock<missing&&missing<expiry,"exact native row lock must precede expiry recheck");
 const native="if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session)";
 const first=candidate.indexOf(native+" then return false;end if;");
 const proof=candidate.indexOf("select * into p from r5_listing_review.proofs where id=p_proof for update;");
 const observation=candidate.indexOf("select * into o from r5_listing_review.observations where id=p_observation and proof_id=p_proof for update;");
 const asset=candidate.indexOf("perform pg_catalog.pg_advisory_xact_lock(");
 const clock=candidate.indexOf("t:=clock_timestamp();");
 const second=candidate.lastIndexOf(native);
 const write=candidate.indexOf("insert into r5_listing_review.admissions");
 assert.equal(candidate.split(native).length,3,"native authority must be checked exactly twice");
 assert.ok(first>=0&&first<proof&&proof<observation&&observation<asset&&asset<clock&&clock<second&&second<write,"native lock, evidence locks, asset gate and final authority recheck must precede admission");
 assert.ok(candidate.includes("unique(network,item)")&&candidate.includes("or p.verified_at>t or p.expires_at<=t or o.observed_at<p.verified_at or o.observed_at>t or o.observed_at<=t-interval '30 seconds' then return false;end if;"));
 assert.ok(candidate.includes("No production route, migration, signer, or transaction payload"));
});

test("R5 synthetic listing crypto adapter remains isolated from production routes",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const proof=read("tests/r5-revocation-candidate/listing-proof.review.ts"),adapter=read("tests/r5-revocation-candidate/listing-evidence.review.ts");
 assert.ok(proof.includes('listingFixtureDomain="r5-listing.invalid"')&&proof.includes('crypto.subtle.verify("Ed25519"'));
 assert.ok(adapter.includes('r5-listing-observation-fixture-v1')&&adapter.includes('Observer key reuse'));
 assert.ok(!/fetch\(|Deno\.serve\(|sendTransaction|signData\(/.test(proof+adapter));
 for(const path of ["supabase/functions/marketplace-v2-state/index.ts","supabase/functions/ton-proof-verify/index.ts","supabase/functions/v4-customer-mini-app/index.ts"])assert.ok(!/listing-(proof|evidence)\.review/.test(read(path)));
});

test("R5 uint256 evidence and SQL storage preserve exact integer precision",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const sql=read("tests/r5-revocation-candidate/listing-admission.review.sql"),adapter=read("tests/r5-revocation-candidate/listing-evidence.review.ts");
 assert.ok(!sql.includes("numeric(20,0)")&&!sql.includes("numeric(78,0)"));
 assert.equal((sql.match(/item_index=trunc\(item_index\)/g)??[]).length,3);
 assert.ok(sql.includes("115792089237316195423570985008687907853269984665640564039457584007913129639935")&&adapter.includes("BigInt(i.index)<(1n<<256n)"));
 const assembly=read("tests/r5-revocation-candidate/listing-assembled.test.ts");
 assert.ok(assembly.includes("set local role service_role")&&assembly.includes("rollback;")&&assembly.includes('Deno.Command("psql"'));
});

test("R5 Telegram asset evidence is fixture-only and V4 index recovery uses canonical parser",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const candidate=read("tests/r5-revocation-candidate/telegram-asset-authority.review.ts"),edge=read("supabase/functions/marketplace-v2-state/index.ts");
 assert.ok(candidate.includes('botfather_owner')&&candidate.includes('native_gift_owner')&&candidate.includes('mayTransfer:false'));
 assert.ok(!/fetch\(|Deno\.serve\(|sendTransaction|signData\(/.test(candidate));
 assert.ok(!edge.includes("telegram-asset-authority.review"));
 assert.ok(edge.includes("parseV4ItemIndex(body.item_index)")&&edge.includes("listing_enabled:false,maySign:false,mayBroadcast:false"));
 const contracts=read("contracts/marketplace/contracts/types.tolk");
 assert.ok((contracts.match(/itemIndex: uint256/g)??[]).length>=8);
});

test("R5 exact parent registry separates native and NFT fixture adapters",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r5-revocation-candidate/asset-order-admission.review.sql");
 assert.ok(s.includes("o.adapter<>'telegram'")&&s.includes("o.adapter<>'nft'")&&s.includes("o.revision<>1")&&s.includes("o.action<>'review_listing'"));
 assert.ok(s.includes("physical:='chat:'||p_asset")&&s.includes("physical_key text not null unique"));
 assert.ok(s.includes("revoke all on all tables in schema r5_asset_order_review from public,anon,authenticated,service_role"));
 assert.ok(s.includes("return r5_listing_review.admit("));
 for(const path of ["supabase/functions/marketplace-v2-state/index.ts","supabase/functions/v4-telegram-login/index.ts","supabase/functions/v4-offchain-delivery/index.ts"])assert.ok(!read(path).includes("r5_asset_order_review"));
});

test("R5 assembled order admission uses real OAuth identity revision and closes standalone NFT grant",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r5-revocation-candidate/asset-order-admission.review.sql");
 assert.ok(s.includes("select telegram_id,verified_at,expires_at into a from public.v4_telegram_identities where session_id=p_session and actor=p_actor for share;")&&s.includes("extract(epoch from a.verified_at)*1000000")&&s.includes("g.closed_at is null"));
 assert.ok(!s.includes("public.v4_telegram_identities%rowtype"),"order reviewer must not load unrelated OAuth profile data");
 assert.ok(!s.includes("create table r5_asset_order_review.identities"));
 assert.ok(s.includes("revoke all on function r5_listing_review.admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text) from public,anon,authenticated,service_role"));
 assert.ok(read("tests/r5-revocation-candidate/telegram-order-assembled.test.ts").includes("public.r5_oauth_finish_profile"));
 assert.ok(read("tests/r5-revocation-candidate/listing-assembled.test.ts").includes("r5_asset_order_review.admit_nft_order("));
});

test("R5 OAuth identity chronology uses exact SQL comparison and non-backdated assembly clock",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r5-revocation-candidate/asset-order-admission.review.sql"),a=read("tests/r5-revocation-candidate/telegram-order-assembled.test.ts");
 assert.ok(s.includes("e.issued_at<a.verified_at or e.issued_at>t"));
 assert.ok(!s.includes("e.issued_at<a.verified_at - interval"));
 assert.ok(a.includes("(revisionMicros+999999n)/1000000n"));
 assert.ok(a.includes("f.dispatches()===1&&f.completed()===1"));
 assert.ok(a.includes("assembled signed pre-identity evidence"));
});

test("R5 assembled OAuth requires narrow claim and denies legacy direct writes; notes lock exact parent",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const lock=read("tests/r5-revocation-candidate/oauth-locked.review.sql"),stop=read("tests/r5-revocation-candidate/quarantine.review.sql");
 assert.ok(lock.includes("public.r5_oauth_claim")&&lock.includes("revoke all on public.v4_telegram_login_challenges,public.v4_telegram_identities"));
 assert.ok(lock.includes("revoke insert,update,delete,truncate on v4_channel_admin_private.r5_session_guard"));
 assert.ok(!read("tests/r5-revocation-candidate/oauth-callback.ts").includes("v4_telegram_login_claim")&&!read("tests/r5-revocation-candidate/staging-entry.ts").includes("v4_telegram_login_claim"));
 assert.ok(stop.includes("public.r5_oauth_claim(uuid,uuid,text)")&&stop.includes("r5_asset_order_review.admit_nft_order"));
 for(const p of ["supabase/operations/v4-offchain-admin.sql","supabase/operations/v4-offchain-admin-unified-root.sql"]){
  const s=read(p).split("function v4_channel_admin_private.add_note(")[1].split("end $$;")[0];
  assert.ok(s.includes("where id=p_order for update;")&&s.includes("Administrator changed"));
 }
});

import "./workspace-rpc-inventory.test.mjs";
test("R5 seller and V2 review retain transaction gates and native root expiry checks",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 for(const p of ["supabase/operations/v4-offchain-admin-controls.sql","supabase/operations/v4-offchain-admin-unified-root.sql"]){const s=read(p);assert.ok(s.includes("order by chat_id limit 1 for share;")&&s.includes("t:=clock_timestamp();")&&s.includes("where order_id=p_order for update;"));}
 const v=read("supabase/operations/v4-offchain-admin-v2-resolution.sql");assert.ok(v.includes("t timestamptz:=clock_timestamp()")&&v.includes("i.evidence->>'orderId' is distinct from p_order::text")&&v.includes("v2_intents where order_id=p_order for share"));
 const r=read("supabase/operations/v4-admin-center-legacy-root-access.sql");assert.ok(r.includes("s.user_id=auth.uid() FOR SHARE")&&r.includes("s.not_after>clock_timestamp()"));
});

test("R5 wallet and fast authorization retain exact native and receipt locks; V2 receipt replay denies",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 assert.ok(read("supabase/operations/v4-admin-center-fast-session.sql").includes("a.user_id=auth.uid() FOR SHARE"));
 assert.ok(read("supabase/operations/v4-admin-center-wallet-step.sql").includes("r.mode='wallet' FOR SHARE"));
 assert.ok(read("supabase/operations/v4-admin-center-wallet-step-audit-fix.sql").includes("a.user_id=p_actor FOR SHARE"));
 assert.ok(read("supabase/operations/v4-admin-center-legacy-root-access.sql").includes("IF p_sensitive THEN m:=v4_ops_private.member_for_session()"));
 assert.ok(read("supabase/operations/v4-offchain-admin-v2-resolution.sql").includes("V2 payout evidence already consumed"));
 assert.ok(read("tests/r5-revocation-candidate/candidate-definer-catalog.test.sql").includes("pg_catalog.aclexplode"));
});

test("R5 wallet ticket exact native revocation and restricted owner boundaries",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 for(const p of ["supabase/operations/v4-admin-center-wallet-login.sql","supabase/operations/v4-admin-center-wallet-only.sql"]){const s=read(p);assert.ok(s.includes("n.id=p_session AND n.user_id=p_actor FOR SHARE")&&s.includes("n.id=t.requester_session AND n.user_id=t.requester_actor FOR SHARE")&&s.includes("t.expires_at<=clock_timestamp()"));}
 for(const p of ["tests/r5-revocation-candidate/oauth-claim-owner.review.sql","tests/r5-revocation-candidate/nft-admit-owner.review.sql"]){const s=read(p);assert.ok(s.includes("nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls")&&s.includes(" owner to "));}
 assert.ok(read("tests/r5-revocation-candidate/admin-wallet-ticket-source.test.py").includes("wallet step native expiry before consume"));
});

test("R5 restricted candidate owner assembly includes native lock-only RLS and actual ordered workspace RPC",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const native=read("tests/r5-revocation-candidate/lifecycle-owners.review.sql"),order=read("tests/r5-revocation-candidate/order-owners.review.sql"),a=read("tests/r5-revocation-candidate/all-candidate-owners.test.sql");
 assert.ok(native.includes("update(not_after)")&&native.includes("r5_native_lock_only")&&native.includes("with check(false)"));
 assert.ok(native.includes("owner to r5_native_owner")&&native.includes("owner to r5_oauth_lifecycle_owner")&&native.includes("owner to r5_wallet_lifecycle_owner"));
 assert.ok(order.includes("r5_order_parent_lock_only")&&order.includes("owner to r5_telegram_order_owner")&&order.includes("owner to r5_nft_order_owner"));
 assert.ok(a.includes("native expiry write allowed")&&a.includes("parent write allowed"));
 assert.ok(read("tests/r5-revocation-candidate/admin-root-native-lock.test.py").includes("effective ordered workspace ACL"));
});

test("R5 ordered workspace assembly covers all 64 exact signatures and existing SQL regressions",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const m=JSON.parse(read("tests/r5-revocation-candidate/workspace-ordered-assembly.json"));
 const names=[...new Set([...read("src/lib/admin-workspace-rpc.ts").matchAll(/"(v4_ops_[a-z0-9_]+)"/g)].map(x=>x[1]))].sort();
 assert.deepEqual(Object.keys(m.expectedSignatures).sort(),names);
 assert.equal(names.length,64);
 assert.equal(m.plan.filter(x=>x.file&&!x.file.endsWith(".test.sql")).length,50);
 assert.equal(m.plan.filter(x=>x.file?.endsWith(".test.sql")).length,35);
 assert.equal(m.plan.filter(x=>x.fixture).length,4);
 const runner=read("tests/r5-revocation-candidate/workspace-ordered-assembly.test.py");
 assert.ok(runner.includes("observed==manifest")&&runner.includes("create database r5_workspace_lab template template0")&&runner.includes("drop database r5_workspace_lab"));
 assert.ok(runner.includes('for role in ("anon","service_role")')&&runner.includes("exception when insufficient_privilege"));
});

test("R5 root identity pin survives later notification SQL overrides and legacy regression fixtures",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 for(const p of ["supabase/operations/v4-admin-center-task-notices.sql","supabase/operations/v4-admin-center-support-broadcast.sql","supabase/operations/v4-admin-center-customer-dispatch.sql","supabase/operations/v4-admin-center-customer-poll.sql","supabase/operations/v4-admin-center-growth-notices.sql","supabase/operations/v4-admin-center-growth-customer-notices.sql","supabase/operations/v4-admin-center-escrow-broadcast.sql"]) {
  const s=read(p);
  assert.ok(s.includes("bot_root_identity_pin pin")&&s.includes("pin.telegram_id=")&&s.includes("pin.member_revision="),p);
 }
 for(const p of ["supabase/operations/v4-admin-center-customer-dispatch.test.sql","supabase/operations/v4-admin-center-customer-poll.test.sql","supabase/operations/v4-admin-center-task-review.test.sql"]) {
  const s=read(p);
  assert.ok(s.includes("unprovisioned root accepted")&&s.includes("legacy expected ID without independent pin accepted")&&s.includes("INSERT INTO v4_ops_private.bot_root_identity_pin"),p);
 }
 for(const p of ["supabase/operations/v4-admin-center-growth-rewards.test.sql","supabase/operations/v4-admin-center-task-notices.test.sql"])assert.ok(read(p).includes("INSERT INTO v4_ops_private.bot_root_identity_pin"),p);
 assert.ok(read("supabase/operations/v4-admin-center-customer-dispatch.test.sql").includes("unpinned root menu authorized"));
 assert.ok(read("supabase/operations/v4-admin-center-task-notices.test.sql").includes("unpinned root notice claimed")&&read("supabase/operations/v4-admin-center-task-notices.test.sql").includes("unpinned root send authorized"));
});

test("R5 actual channel and workspace integration retains source order and closed production boundary",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const m=JSON.parse(read("tests/r5-revocation-candidate/channel-workspace-assembly.json"));
 assert.equal(m.core.length,19);assert.equal(m.modules.length,13);
 const runner=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py"),sql=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.sql");
 assert.ok(runner.includes("Active channel orders")&&runner.includes("partial schema after rejected installer")&&runner.includes("create database r5_channel_workspace_lab template template0")&&runner.includes("drop database r5_channel_workspace_lab"));
 assert.ok(runner.includes("integrated workspace effective ACL changed")&&runner.includes("not public.v4_offchain_group_trade_enabled()"));
 assert.ok(sql.includes("workspace staff elevated to channel root")&&sql.includes("other task history leaked")&&sql.includes("expired root mutation admitted")&&sql.includes("financial function exposed")&&sql.includes("rollback;"));
});

test("R5 P2/P3 final role matrix and data foundation run with real integrated source relations",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const m=JSON.parse(read("tests/r5-revocation-candidate/p2-p3-integrated-assembly.json"));
 assert.equal(m.history.length,35);
 assert.equal(m.p2.length,21);
 assert.equal(m.preData.length,8);
 assert.equal(m.rates.length,2);
 assert.ok(m.p2.includes("supabase/operations/v4-offchain-order-candidate-final-security.test.sql"));
 const s=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(s.includes("P2/P3 source order drift")&&s.includes("data foundation source order drift")&&s.includes("p2-p3-cross-source.test.sql"));
 assert.ok(read("tests/r5-revocation-candidate/p2-p3-cross-source.test.sql").includes("candidate ledger scope leak")&&read("tests/r5-revocation-candidate/p2-p3-cross-source.test.sql").includes("security_invoker=true"));
});

test("R5 business OAuth lifecycle uses candidate-only RPCs and caller-observed logout revision",()=>{
 const s=readFileSync(new URL("../../supabase/functions/v4-telegram-login/index.ts",import.meta.url),"utf8");
 const gate=s.indexOf('Deno.env.get("V4_TELEGRAM_R5_CANDIDATE_ENABLED")!=="true"');
 assert.ok(gate>=0&&gate<s.indexOf("const db=createClient("));
 assert.ok(s.includes('if(Deno.env.get("V4_TELEGRAM_R5_CANDIDATE_ENABLED")!=="true")return reply(200,{success:true,available:false});'));
 for(const name of ["v4_telegram_login_start","v4_telegram_login_claim","v4_telegram_login_finish","v4_telegram_login_finish_profile","v4_telegram_login_logout"])assert.ok(!s.includes('db.rpc("'+name+'"'),name);
 for(const name of ["r5_oauth_start","r5_oauth_claim","r5_oauth_finish_profile","r5_oauth_logout"])assert.equal(s.split('db.rpc("'+name+'"').length,2,name);
 const logout=s.slice(s.indexOf('if(body.action==="logout")'),s.indexOf('if(body.action==="start")'));
 assert.ok(logout.includes('LOGOUT_REVISION_REQUIRED')&&logout.includes('p_id:body.telegram_id,p_verified_at:body.verified_at'));
 assert.ok(logout.includes('r.error||r.data!==true')&&logout.includes('LOGOUT_UNCONFIRMED'));
 assert.ok(!logout.includes('.from(')&&!logout.includes('r5_lookup_live_identity'),"delayed logout must not resolve a newer revision");
 const claim=s.indexOf('db.rpc("r5_oauth_claim"'),exchange=s.indexOf('stage="exchange"'),verify=s.indexOf("await jwtVerify("),persist=s.indexOf('db.rpc("r5_oauth_finish_profile"');
 assert.ok(claim>=0&&claim<exchange&&exchange<verify&&verify<persist);
 assert.ok(s.includes("payload.nonce!==challenge.nonce")&&s.includes("code_verifier:challenge.verifier"));
 assert.ok(s.includes('claims.data?.claims.sub!==actor')&&s.includes('scope={p_actor:actor,p_session:session}'));
 // Source routing only: profile/avatar, all legacy consumers, and full
 // restricted-owner assembly remain separate offline acceptance work.
});

test("R5 actual profile and logout callers use exact scoped RPCs without direct identity table access",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const api=read("supabase/functions/v4-telegram-login/index.ts"),lib=read("src/lib/telegram-login.ts");
 assert.ok(!api.includes('.from("v4_telegram_identities")'));
 for(const name of ["r5_profile_lookup","r5_avatar_claim","r5_avatar_save"])assert.ok(api.includes('db.rpc("'+name+'"'));
 assert.ok(api.includes("p_claim_at:claim.data")&&api.includes("current.data.verified_at!==identity.data.verified_at"));
 assert.ok(lib.includes("verified_at:identity.verified_at")&&lib.includes("observedTelegramAuthority.run(identity,readAnonymousScopeSession")&&!lib.includes("new Date(identity.verified_at)"));
 for(const p of ["src/pages/TelegramLoginPage.tsx","src/components/ConnectTelegramButton.tsx"]){
  const s=read(p);assert.ok(s.includes('telegramIdentityAction("logout",identity)')&&!s.includes('call({action:"logout"}'));
 }
});

test("R5 integrated OAuth candidate replay preserves historical SQL and inventories shared readers",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const runner=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(runner.indexOf('psql(LAB,file=HERE/"p2-p3-cross-source.test.sql")')<runner.indexOf('psql(LAB,file=HERE/"integrated-oauth-inventory.test.sql")'));
 for(const n of ["oauth-locked.test.sql","profile-scope.review.sql","profile-scope.test.sql","integrated-oauth-closure.test.sql"])assert.ok(runner.includes(n),n);
 assert.ok(runner.includes("actual P3.4 constrained evidence relations reused")&&runner.includes("actual P3.4 evidence identity/constraints/rows changed")&&runner.includes("actual P3.4 evidence constraints drift")&&runner.includes("shared restricted role drift")&&runner.includes("profile rollback residual"));
 const closure=read("tests/r5-revocation-candidate/integrated-oauth-closure.test.sql");
 assert.ok(closure.includes("has_any_column_privilege")&&closure.includes("legacy shared reader unexpectedly executable")&&closure.includes("rollback;"));
});

test("R5 first shared readers retain original business projections and exact guard binding",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const sql=read("tests/r5-revocation-candidate/business-reader-scope.review.sql");
 const testSql=read("tests/r5-revocation-candidate/business-reader-scope.test.sql");
 for(const n of ["v4_offchain_read_intent","v4_offchain_read_payment_attempt","v4_offchain_list_payment_attempts"])assert.ok(sql.includes("create or replace function public."+n+"("));
 assert.ok(sql.includes("g.revision=r and g.closed_at is null for share")&&sql.includes("r5_native_guard_lock_only")&&sql.includes("with check(false)"));
 assert.ok(!sql.includes("grant select on public.v4_telegram_identities to service_role"));
 assert.ok(testSql.includes("own intent projection")&&testSql.includes("own attempt projection")&&testSql.includes("own attempt list")&&testSql.includes("expired intent allowed")&&testSql.includes("rollback;"));
 const runner=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(runner.includes('file=HERE/"business-reader-scope.review.sql"')&&runner.includes('file=HERE/"business-reader-scope.test.sql"')&&runner.includes("original evidence columns/RLS changed"));
 assert.ok(runner.includes('if name=="payment-attempt":')&&runner.includes("expected one original P3.4 attempt/review/intent binding")&&runner.includes("original_p34_binding=original_p34_binding"));
 for(const [column,index] of [["attempt_id",1],["review_id",2],["intent_id",3]])assert.ok(testSql.includes("p."+column+"=split_part(current_setting('r5.original_p34_binding'),':',"+index+")::uuid"));
 assert.ok(testSql.includes("select p.* into strict pa")&&testSql.includes("actual_ids is distinct from expected_ids"));
});

test("R5 purchase intent and recipient code paths use exact scoped identity without broad grants",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const sql=read("tests/r5-revocation-candidate/business-intent-scope.review.sql");
 const testSql=read("tests/r5-revocation-candidate/business-intent-scope.test.sql");
 for(const n of ["prepare_intent","issue_intent_code","preview_intent_recipient","confirm_intent_recipient"])assert.ok(sql.includes("create or replace function public.v4_offchain_"+n+"("),n);
 assert.ok(sql.includes("grant select(username) on public.v4_telegram_identities to r5_native_owner"));
 assert.ok(!sql.includes("grant select on public.v4_telegram_identities to service_role"));
 assert.ok(sql.includes("r5_business_identity_live")&&sql.includes("r5_business_identity_username"));
 for(const n of ["Intent preview invalid","Code rotation failed","Old code accepted","Recipient confirmation failed","Consumed code accepted","stale recipient preview admitted","foreign recipient session admitted","logged out intent retry admitted","native expired recipient preview admitted","Intent mutated orders or delivery"])assert.ok(testSql.includes(n),n);
 assert.ok(testSql.includes("rollback;")&&!testSql.includes("insert into public.v4_telegram_identities"));
 assert.ok(testSql.includes("immutable three-revision rate history mismatch")&&testSql.includes("duplicate rate revision admitted")&&testSql.includes("routine observation created rate history")&&testSql.includes("native expiry helper accepted"));
 const runner=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(runner.includes('file=HERE/"business-intent-scope.review.sql"')&&runner.includes('file=HERE/"business-intent-scope.test.sql"')&&runner.includes("intent fixture rollback residual"));
});

test("R5 actual browser SDK request phases and exact logout are fail closed",()=>{
 const s=readFileSync(new URL("./auth-browser-sdk-fixture.mjs",import.meta.url),"utf8");
 for(const marker of ["readyOnce??=","refreshRequests.has(refreshPhase)","wrong refresh predecessor","scope\")!==\"local\"","logoutCalls===1&&exactLogoutCalls===1","Logout not queued behind pending refresh","Worker HTTP lifecycle mismatch","requestTrace,unexpected","SDK cross-page logout and storage cleanup"])assert.ok(s.includes(marker),marker);
 assert.ok(s.includes('status:400')&&s.includes("Unexpected SDK HTTP request: "));
 assert.ok(s.includes("localStorage.getItem(storageKey)===null")&&s.includes("pending.some(x=>x.name===sdkLockName)"));
 assert.ok(s.includes("strictBrowserAuthOptions.lock(name,timeout,async()=>")&&s.includes("Near-expiry fixture staged without exclusive SDK lock")&&s.includes("controller refresh forbidden")&&s.includes("stagedRefreshes.size===2")&&s.includes("Wrong near-expiry predecessor"));
});

test("R5 wallet association and group/channel saves preserve exact native and payout scope",()=>{
 const sql=readFileSync(new URL("./business-wallet-channel-scope.review.sql",import.meta.url),"utf8");
 const t=readFileSync(new URL("./business-wallet-channel-scope.test.sql",import.meta.url),"utf8");
 for(const n of ["v4_offchain_link_account","v4_offchain_wallet_assets","v4_offchain_save","v4_offchain_save_linked","v4_offchain_delist"])assert.ok(sql.includes("create or replace function public."+n+"(")&&sql.includes("integrated source drift: "+n),n);
 for(const n of ["direct draft payout bypass","direct payout replacement bypass","failed linked save retained association","foreign payout asset leak","cross-wallet leak","rebind bypass","native expired delist admitted","wallet operations changed orders or delivery"])assert.ok(t.includes(n),n);
 assert.ok(sql.includes("grant select(display_name) on public.v4_telegram_identities to r5_native_owner")&&sql.includes("r5_business_identity_live")&&sql.includes("v4_offchain_channels.chat_type=excluded.chat_type"));
 assert.ok(!sql.includes("grant select on public.v4_telegram_identities to service_role")&&t.includes("rollback;")&&!t.includes("insert into public.v4_telegram_identities"));
 const runner=readFileSync(new URL("./channel-workspace-assembly.test.py",import.meta.url),"utf8");
 assert.ok(runner.includes('file=HERE/"business-wallet-channel-scope.review.sql"')&&runner.includes('file=HERE/"business-wallet-channel-scope.test.sql"')&&runner.includes("wallet channel fixture rollback residual"));
});

test("R6.2 observed Telegram identity and page authority preserve native session and exact revision",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("src/lib/anonymous-operation-scope.ts"),lib=read("src/lib/telegram-login.ts");
 for(const marker of ["native.key,native.aal,i.telegram_id,i.verified_at","new WeakMap","observations.get(identity)","runBoundAnonymousAuthority(observed.native","await verify();throw error"])assert.ok(s.includes(marker),marker);
 assert.ok(lib.includes('if(body.action==="status")return callBound(body,session)')&&lib.includes("observedTelegramAuthority.remember(result.identity,before,Date.now())")&&lib.includes("observedTelegramAuthority.run(identity,readAnonymousScopeSession"));
 assert.ok(!lib.includes("return call({action,telegram_id:identity.telegram_id"));
});

test("R6.2-A actual business dispatch preserves observed revision and profile installation is isolated",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const api=read("supabase/functions/v4-telegram-login/index.ts"),lib=read("src/lib/telegram-login.ts"),runner=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(api.indexOf("if(!matchesObservedIdentity(body,identity.data,Date.now()))")>api.indexOf('const identity=await db.rpc("r5_profile_lookup",scope)'));
 assert.ok(api.includes("p_verified_at:body.expected_verified_at")&&api.indexOf("if(!matchesObservedIdentity(body,identity.data,Date.now()))")<api.indexOf("const binding={p_actor:actor,p_session:session"));
 assert.ok(lib.includes("expected_telegram_id:identity.telegram_id,expected_verified_at:identity.verified_at")&&lib.includes("callObservedTelegram(body,scope.identity,live)"));
 for(const p of ["src/components/OffchainPurchaseIntent.tsx","src/pages/OffchainIntentRecipientPage.tsx","src/pages/OffchainRecipientPage.tsx"])assert.ok(read(p).includes("callObservedTelegram(")&&!read(p).includes("callBound("),p);
 assert.ok(runner.includes('psql(LAB,profile+"\\ncommit;")')&&runner.includes("persistent profile fixture residual")&&runner.includes("persistent profile owner cleanup failed"));
});

test("R6.2-B candidate preserves no new unpaid reservation and actual restricted order scope",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r6-baseline-inventory/order-scope.review.sql"),t=read("tests/r6-baseline-inventory/order-scope.test.sql"),r=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py"),edge=read("supabase/functions/v4-telegram-login/index.ts");
 for(const n of ["v4_offchain_reserve","v4_offchain_cancel_reservation","v4_offchain_bind_recipient","v4_offchain_request_delivery_cancel"])assert.ok(s.includes("create or replace function public."+n+"("),n);
 assert.ok(s.includes("OFFCHAIN_RESERVATIONS_DISABLED")&&!/insert into public\.v4_offchain_orders/i.test(s)&&!s.includes("grant execute"));
 assert.ok(s.includes("r5_business_identity_live")&&s.includes("r5_business_identity_username")&&s.includes("recipient_seen_at is not null")&&s.includes("cancellation_source is distinct from 'timeout'"));
 assert.ok(edge.includes('if(body.action==="reserve-offchain-order")return fail(503,"OFFCHAIN_RESERVATIONS_DISABLED");'));
 assert.ok(t.includes("new unpaid reservation allowed")&&t.includes("review-only notice")&&t.includes("rollback;")&&r.includes("R6 B fixture rollback residual"));
});

test("R6.2-B indirect pilot cancellation checks locked enrollment and real quota race without reopening payment ledger",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r6-baseline-inventory/pilot-cancel-scope.review.sql"),r=read("tests/r6-baseline-inventory/pilot-cancel-race.py"),f=read("tests/r6-baseline-inventory/pilot-cancel-race.setup.sql"),runner=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(s.includes("2086e60c3d3261c65d2eaea087ebbb1c")&&s.includes("r5_business_identity_live")&&s.includes("41964")&&s.includes("for share of p"));
 assert.ok(s.indexOf("for update;")<s.indexOf("for share of p")&&s.includes("d.recipient_seen_at is null")&&s.includes("private payment ledger privilege reopened")&&!s.includes("grant execute"));
 assert.ok(s.includes("return public.v4_offchain_request_delivery_cancel")&&!/insert into public\.v4_offchain_testnet_payment_intents/i.test(s));
 assert.ok(r.includes("pg_blocking_pids")&&r.includes('race("buyer-daily-quota"')&&r.includes('race("recipient-observation"')&&r.includes("drop database ")&&r.includes("with (force)"));
 assert.ok(r.includes(")=10 and")&&r.includes("cancellation_source='timeout'")&&f.includes("n<=9 then 'buyer'")&&f.includes("n=10 then 'timeout'")&&runner.includes("R6 B race escaped clone"));
});

test("R6.2-C legacy wallet issue and append-only outcome use shared authority and existing proof lifecycle",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r6-baseline-inventory/payment-proof-scope.review.sql"),t=read("tests/r6-baseline-inventory/payment-proof-scope.test.sql"),r=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(s.includes("266f8c1f2204b2866cda0ce9a47a297f")&&s.includes("d5397635f5b0ae8708929df8d6ae8a9f")&&s.includes("657b09b9896dd1de820b3c1c328c76e1"));
 assert.ok(s.includes("r5_business_identity_live")&&s.includes("return public.r5_issue_test_wallet_attempt")&&s.includes("R6 C proof direct mutation reopened")&&s.includes("R6 C append-only permission drift"));
 assert.ok(!s.includes("grant execute")&&!/insert into public\.v4_offchain_test_wallet_challenges/i.test(s)&&! /update public\.v4_offchain_payment_attempt_results/i.test(s));
 assert.ok(t.includes("revoked proof reused")&&t.includes("original outcome mutated")&&t.includes("rollback;")&&r.includes("C original attempt binding invalid")&&r.includes("R6 C fixture rollback residual"));
});

test("R6.2-C exact buyer/recipient pair and review ordering retain revocation-aware nonpayable fixture chain",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r6-baseline-inventory/eligibility-pair-scope.review.sql"),t=read("tests/r6-baseline-inventory/eligibility-pair-scope.test.sql"),r=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(s.includes("pg_catalog.pg_advisory_xact_lock(least(ka,kb))")&&s.includes("pg_catalog.pg_advisory_xact_lock(greatest(ka,kb))")&&s.includes("expected->'recipient_verified_at'"));
 assert.ok(s.includes("owner to r5_native_owner")&&s.includes("R6 C identity table reopened")&&!s.includes("grant select"));
 assert.ok((s.match(/Pair is now locked/g)||[]).length===2&&s.includes("r6_eligibility_snapshot_expected")&&s.includes("c.revoked_at is null")&&s.includes("public.r5_test_wallet_attempt_valid"));
 assert.ok(t.includes("proofless attempt accepted")&&t.includes("revoked proof attempt accepted")&&t.includes("revoked recipient still eligible")&&t.includes("eligibility created trade")&&t.includes("rollback;")&&r.includes("R6 C pair fixture rollback residual"));
});

test("R6.2-C publication and lifecycle lock order, legacy pilot only and real reciprocal races",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r6-baseline-inventory/pair-lifecycle-pilot.review.sql"),r=read("tests/r6-baseline-inventory/pair-lifecycle-race.py"),f=read("tests/r6-baseline-inventory/pair-lifecycle-race.setup.sql"),runner=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(s.includes("pg_try_advisory_xact_lock(pg_catalog.hashtextextended(ri,41970))")&&s.includes("pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41970))")&&s.includes("native_live:=v4_channel_admin_private.r5_auth_session_live"));
 assert.ok(s.includes("OFFCHAIN_RESERVATIONS_DISABLED")&&!/insert into public\.v4_offchain_orders/i.test(s)&&s.includes("C private lock helper exposed"));
 assert.ok(["reciprocal-pair","review-once","immutable-outcome","lifecycle-native","new-recipient-session"].every(x=>r.includes('race("'+x+'"'))&&r.includes("pg_blocking_pids")&&r.includes("busy publication gate not fail-closed")&&r.includes("old recipient binding substituted"));
 assert.ok(r.includes("with (force)")&&f.includes("reciprocal intent fixture")&&runner.includes("R6 C pair race escaped clone"));
 const state=s.slice(s.indexOf("create or replace function public.r5_wallet_session_state("),s.indexOf("create or replace function public.r5_close_wallet_session("));
 assert.ok(state.includes("pg_advisory_xact_lock")&&state.indexOf("pg_advisory_xact_lock")<state.indexOf("r5_auth_session_live")&&state.indexOf("r5_auth_session_live")<state.indexOf("for update;")&&state.includes("return 'pending'")&&state.includes("c.revoked_at is null"));
 assert.ok(s.includes("C actual issue entry source drift")&&s.includes("C wallet state accepted source drift")&&s.includes("C actual wallet state ACL drift")&&r.includes("w.wait_event='advisory'")&&r.includes("pending buyer unexpectedly admitted another challenge")&&r.includes("post-race exact challenge scope"));
});

test("R6.2-D native import preserves closed gate and draft-only linked authority",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r6-baseline-inventory/native-import-scope.review.sql"),t=read("tests/r6-baseline-inventory/native-import-scope.test.sql"),r=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(s.includes("fe56e115b36a84902d1a3cfaac34dccb")&&s.includes("59aa6b9bfcbe3b96e620ea3915f43f7c")&&s.includes("owner to r5_native_owner"));
 assert.ok(s.includes("r5_business_identity_live(picked.a,picked.sid,p_id,picked.rev)")&&s.includes("pg_try_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41970))")&&s.includes("hashtextextended(p_id,41962)")&&s.includes("for update of s")&&s.includes("for share"));
 assert.ok(s.includes("D native import identity table reopened")&&s.includes("D native import default gate open")&&!s.includes("grant select")&&s.includes("p_type,'draft'")&&!/insert into public\.v4_offchain_orders/i.test(s));
 assert.ok(t.includes("closed native gate bypass")&&t.includes("foreign asset conflict failed")&&t.includes("expired native session admitted")&&t.includes("rollback;")&&r.includes("R6 D native import fixture rollback residual"));
});

test("R6.2-D alert revision and subscription generation, restricted worker ownership and no direct writes",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r6-baseline-inventory/auction-alert-scope.review.sql"),t=read("tests/r6-baseline-inventory/auction-alert-scope.test.sql"),r=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py"),w=read("contracts/marketplace/scripts/nft-auction-customer-alerts.mjs");
 assert.ok(["6fc37b03fa7d53f3bd342d4c05c24754","68717785571e1ff172763db90d9c0543","731cc9500e92f9b23d0d21b3ac6a7e29","7604b919f1d9ab2fc95c3af64a1f6ede"].every(x=>s.includes(x)));
 assert.ok(s.includes("create role r6_alert_owner nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls")&&s.includes("D alert direct write reopened")&&s.includes("D alert private authority leak")&&s.includes("Exact observed Telegram revision required"));
 assert.ok(s.includes("r5_business_identity_live")&&s.includes("pg_try_advisory_xact_lock")&&s.includes("identity_revision=o.identity_revision")&&s.includes("w.created_at=o.subscription_created_at")&&s.includes("w.subscription_generation=o.subscription_generation")&&s.includes("subscription_generation uuid not null default gen_random_uuid()")&&s.includes("when not ok then 'suppressed'")&&s.includes("lease=p_lease"));
 assert.ok(t.includes("foreign wallet preference accepted")&&t.includes("wrong lease accepted")&&t.includes("revoked subscription retried")&&t.includes("same-transaction subscription generation not rotated")&&t.includes("o.lease is null")&&t.includes("rollback;")&&r.includes("R6 D alert fixture rollback residual")&&r.includes("D alert role cleanup failed"));
 assert.ok(w.includes('if(env.V4_AUCTION_CUSTOMER_ALERTS_ENABLED!=="true")return {enabled:false,sent:false}'));
});

test("R6.2-D actual native quota/rebind and alert revocation contention retain owner lock-only policy",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r6-baseline-inventory/native-alert-race.setup.sql"),r=read("tests/r6-baseline-inventory/native-alert-race.py"),runner=read("tests/r5-revocation-candidate/channel-workspace-assembly.test.py");
 assert.ok(s.includes("generate_series(1,199)")&&s.includes("set local role r6_alert_owner")&&s.includes("D owner wallet write accepted")&&s.includes("D owner subscription write accepted")&&s.includes("D owner projection write accepted")&&s.includes("D owner identity read accepted"));
 assert.ok(["native-quota","native-wallet-rebind","native-logout","alert-opt-out","alert-unsubscribe","alert-logout"].every(x=>r.includes('race("'+x+'"'))&&r.includes("pg_blocking_pids")&&r.includes("count(*)=200")&&r.includes("durable link overwritten")&&r.includes("logged-out event reclaimed"));
 assert.ok(r.includes("with (force)")&&r.includes("message_id is null")&&runner.includes("R6 D native/alert race escaped clone"));
});

test("R6.2-D observed alert caller, exact status and one-shot final dispatch remain closed by default",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("tests/r6-baseline-inventory/auction-alert-scope.review.sql"),t=read("tests/r6-baseline-inventory/auction-alert-scope.test.sql"),r=read("tests/r6-baseline-inventory/native-alert-race.py"),p=read("src/pages/MyBidsPage.tsx"),a=read("src/lib/nftAuction.ts"),e=read("supabase/functions/v4-nft-auctions/index.ts"),h=read("supabase/functions/v4-nft-auctions/alert-scope.ts"),w=read("contracts/marketplace/scripts/nft-auction-customer-alerts.mjs"),wf=read(".github/workflows/r5-full-project-offline.yml");
 assert.ok(s.includes("create function public.v4_auction_alert_status")&&s.includes("create function public.v4_auction_authorize_customer_alert")&&s.includes("dispatch_authorized_at is null")&&s.includes("p_result='sent' and o.dispatch_authorized_at is null"));
 assert.ok(t.includes("one-shot dispatch authorization failed")&&t.includes("exact alert status projection failed")&&r.includes("revoked claimed lease dispatch denied and suppressed"));
 assert.ok(p.includes("readExistingTelegramIdentity")&&p.includes("alertGeneration")&&p.includes("telegramIdentityChanged")&&a.includes("runObservedTelegramRequest")&&a.includes("Observed alert authority required"));
 assert.ok(e.includes("scopedAuctionAlert(body,actor.id,session,w.wallet_address")&&!e.includes('list("v4_telegram_identities"')&&h.includes("matchesObservedIdentity")&&h.includes("v4_auction_alert_status")&&h.includes("delivery_enabled:false"));
 assert.ok(w.indexOf('rpc("v4_auction_authorize_customer_alert"')<w.indexOf('fetcher("https://api.telegram.org/bot"')&&w.includes("sameAuthorizedAlert")&&w.includes("authorization_blocked")&&wf.includes("contracts/marketplace/scripts/nft-auction-alert-dispatch.test.mjs")&&wf.includes("supabase/functions/v4-nft-auctions/alert-scope_test.ts"));
});

test("R6.2-E collectible auction exact asset scope and existing anonymous bearer",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("supabase/functions/_shared/collectible-auction-scope.ts"),f=read("src/lib/auction-business-scope.ts"),a=read("src/lib/nftAuction.ts"),e=read("supabase/functions/v4-nft-auctions/index.ts"),t=read("scripts/anonymous-operation-scope.test.ts");
 assert.ok(s.includes('network!==-239')&&s.includes('(1n<<256n)')&&s.includes('a.collection_address,a.nft_address,a.item_index,action'));
 assert.ok(f.includes("structuredClone(body)")&&f.includes("runBoundAnonymous(before,read,live,now")&&f.includes("r.asset_scope!==assetScope")&&f.includes("r.transactions_enabled!==false"));
 assert.ok(a.includes("publicAuctionRead(body.action)")&&a.includes("anonymousSupabase.auth.getSession()")&&a.includes('Authorization:"Bearer "+token'));
 assert.ok(e.includes("collectibleAuctionScope(body.action,-239,a)")&&(e.match(/asset_scope:assetScope/g)||[]).length===3&&e.includes("checkAuctionAsset(a,w.wallet_address)"));
 assert.ok(t.includes("native adapter accepted as collectible")&&t.includes("request mutated or wrong bearer")&&t.includes("delayed auction result rejected"));
});

test("R6.2-E auction displayed snapshot and click use same native session and exact target",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const b=read("src/lib/auction-business-scope.ts"),c=read("src/lib/nftAuction.ts"),p=read("src/pages/AuctionPage.tsx"),h=read("src/pages/MyBidsPage.tsx"),e=read("supabase/functions/v4-nft-auctions/index.ts"),s=read("src/lib/auction-page-scope.ts"),hook=read("src/hooks/useAuctionPageScope.ts"),t=read("scripts/anonymous-operation-scope.test.ts");
 assert.ok(b.includes("sameAdminAuthority(expected,nativeSessionScope(before,now(),true))")&&c.includes("Auction page observation required")&&c.includes("runAuctionPageRequest(scope,body"));
 assert.ok(s.includes("scope.target===auctionDraftTarget(request.asset)")&&s.includes("scope.target===auctionDetailTarget(request.id)")&&s.includes("r?.auction_ref!==request.id")&&s.includes("scope.authority")&&s.includes("busy=true"));
 assert.ok(hook.includes("useLayoutEffect")&&hook.includes("onAuthStateChange")&&hook.includes('event==="SIGNED_OUT"')&&hook.includes("observed?.seal()")&&hook.includes("window.removeEventListener"));
 assert.ok(p.includes("requestsReady===draftScope")&&p.includes("draftScope.begin()")&&p.includes("detailScope.begin()")&&p.includes("subscription?.scope===detailScope")&&p.includes("quote.scope===detailScope")&&h.includes("result?.scope===historyScope")&&h.includes("auctionPageRequest(historyScope"));
 assert.ok(e.includes("auction_ref:body.id,subscribed")&&e.includes("listing_request_id:body.id,cancelled:true")&&e.includes("id,nft_address,collection_address,item_index,asset_type,title"));
 assert.ok(t.includes("displayed auction page cannot adopt a new native session at click")&&t.includes("page sealing and single operation lifetime reject delayed results"));
});

test("R6.2-E actual auction page browser integration uses synthetic ports and observed cancellation ID",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("src/lib/auction-page-scope.ts"),t=read("scripts/anonymous-operation-scope.test.ts"),f=read("tests/r5-revocation-candidate/auction-page-browser-fixture.jsx"),p=read("tests/r5-revocation-candidate/auction-page-fixture-ports.mjs"),h=read("tests/r5-revocation-candidate/admin-browser-test.mjs"),r=read("tests/r5-revocation-candidate/run-browser-offline.sh"),w=read(".github/workflows/r5-full-project-offline.yml");
 assert.ok(s.includes("observedListingRequests.get(scope)===request.id")&&s.includes("auctionDraftTarget(x)===scope.target")&&s.includes("Ambiguous listing request snapshot")&&t.includes("unobserved cancellation dispatched"));
 assert.ok(f.includes("AuctionDraftDialog")&&f.includes("<AuctionPage/>")&&f.includes("<MyBidsPage/>")&&f.includes("old detail sealed after native replacement")&&f.includes("actual unmount discards pending result"));
 assert.ok(p.includes("incorrect captured bearer or wallet")&&p.includes("wallet action forbidden")&&p.includes("unapproved action")&&h.includes("PASS all eight actual auction page browser assertions")&&h.includes("isolated-auction-fixture-ports"));
 assert.ok(r.includes("iframe|tabs|sdk|auction")&&w.includes("run-browser-offline.sh auction")&&w.includes("run-browser-offline.sh sdk"));
 const boot=read("tests/r5-revocation-candidate/auction-browser-bootstrap.mjs");assert.ok(h.includes('define:{"process.env.NODE_ENV":JSON.stringify("production")}')&&h.includes("Unexpected external browser imports")&&h.includes("45000")&&h.includes("/auction-bootstrap.mjs")&&boot.includes('await import("/sdk-bundle.mjs")')&&boot.includes("unhandledrejection")&&boot.includes("securitypolicyviolation")&&boot.includes("Auction fixture finished without a result")&&f.includes("reportAuctionFixture"));
});

test("R6.2-E fixed listing caller preserves native page and exact asset/receipt through all listing endpoints",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const h=read("src/hooks/useNftListing.ts"),p=read("src/pages/AssetsPage.tsx"),s=read("src/lib/fixed-listing-scope.ts"),t=read("scripts/anonymous-operation-scope.test.ts"),e=read("supabase/functions/marketplace-v2-state/index.ts");
 assert.ok(!h.includes("ensureAnonymousSession")&&(h.match(/anonymousSupabase.functions.invoke/g)||[]).length===1&&h.includes('headers:{Authorization:"Bearer "+token}'));
 assert.ok(["next-listing-ids","recover-unregistered-listing","escrow-registration","v4-listing-prepare","v4-listing-status","v4-sync-listing","nft-wallet-assets"].every(x=>h.includes(x)&&s.includes(x)));
 assert.ok(h.includes('useAuctionPageScope(scopedWallet,"fixed-price-listing")')&&h.includes("fixedListingAssetMatches")&&h.includes("finishOperation(requestId)")&&(h.match(/await verifyListingBeforeWallet\(requestId\)/g)||[]).length===3);
 assert.ok(s.includes("auctionPageMatches(scope.page,before,now())")&&s.includes("structuredClone(body)")&&s.includes("Fixed listing receipt changed")&&s.includes("Fixed listing terms or network changed")&&s.includes("Fixed listing price changed"));
 assert.ok(p.includes("!listingScopeReady")&&p.includes("continueListing(pending, false, true)")&&e.includes("V4 listing identity and atomic admission not released")&&e.includes("maySign:false,mayBroadcast:false"));
 assert.ok(t.includes("fixed listing immutable request and late session replacement")&&t.includes("fixed listing exact existing endpoint prepare status recover sync and wallet read"));
});

test("R6.2-E discovery snapshot is in-memory exact live inventory, not display cache or renewed native session",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("src/lib/observed-nft-inventory.ts"),h=read("src/hooks/useNftListing.ts"),a=read("src/pages/AssetsPage.tsx"),p=read("src/pages/PublishPage.tsx"),e=read("supabase/functions/nft-wallet-assets/index.ts"),t=read("scripts/anonymous-operation-scope.test.ts");
 assert.ok(s.includes("new WeakMap<AuctionPageScope,Observation>()")&&s.includes("authorized.get(asset)")&&s.includes("obs.authorized=authorized")&&s.includes("observations.get(page)===obs")&&s.includes("auctionPageMatches(page,before,now())")&&s.includes("d.partial!==false")&&s.includes("Ambiguous inventory identity"));
 assert.ok(h.includes("hasObservedListingAsset(selectedAsset)")&&h.includes("readObservedInventory(listingPage")&&h.includes("checkListingProof")&&e.includes("wallet_address: walletAddress"));
 assert.ok(a.includes("Cached rows are display-only")&&!a.includes("ASSET_CACHE_FRESH_MS")&&!a.includes("ensureAnonymousSession")&&a.includes("readListingAssets(address,current)")&&a.includes("checkListingProof(seller,asset")&&!a.includes("intent.awaitingProof")&&a.includes("continueListing(pending, false, true)"));
 assert.ok(p.includes("readListingAssets(walletAddress")&&p.includes("!hasObservedListingAsset(selectedAsset)")&&!p.includes("ensureAnonymousSession"));
 assert.ok(t.includes("never serialized cache")&&t.includes("superseded inventory response cannot revive")&&t.includes("wrong-wallet inventory"));
});

test("R6.2-E fixed buyer intent status quote and recovery use exact native page and canonical wallet",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const p=read("src/pages/ProductPage.tsx"),b=read("src/lib/fixed-buyer-scope.ts"),w=read("supabase/functions/_shared/fixed-buyer-wallet.ts"),s=read("supabase/functions/marketplace-v3-mainnet-order-status/handler.ts"),i=read("supabase/functions/marketplace-v3-mainnet-purchase-intent/handler.ts"),t=read("scripts/anonymous-operation-scope.test.ts");
 assert.ok(p.includes("fixedBuyerTarget(buyerListing)")&&p.includes("runFixedBuyerRequest(buyerPage")&&p.includes('headers:{Authorization:"Bearer "+token}')&&p.includes("await checkBuyerPage(epoch)")&&p.includes("buyerRequest(observationEpoch")&&p.includes("buyerPage])"));
 assert.ok(b.includes("auctionPageMatches(page,before,now())")&&b.includes("structuredClone(body)")&&b.includes("Buyer status scope mismatch")&&b.includes("Buyer quote response mismatch")&&b.includes("d.maySign!==false"));
 assert.ok(w.includes("u.is_anonymous!==true")&&w.includes("rows.length!==1")&&w.includes("Date.parse(r.proof_expires_at)>now")&&s.includes("if(!await buyerAdmitted())")&&s.includes("get_current_ton_wallet_identity")&&i.includes("await requireBuyer();")&&i.includes("get_current_ton_wallet_identity"));
 assert.ok(t.includes("buyer response substitution and replacement session")&&t.includes("canonical buyer proof rejects supplied address"));
});

test("R6.2-E actual buyer Edge HTTP handlers retain production wiring and exact native claim proof observation",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const s=read("supabase/functions/marketplace-v3-mainnet-order-status/handler.ts"),i=read("supabase/functions/marketplace-v3-mainnet-purchase-intent/handler.ts"),si=read("supabase/functions/marketplace-v3-mainnet-order-status/index.ts"),ii=read("supabase/functions/marketplace-v3-mainnet-purchase-intent/index.ts"),w=read("supabase/functions/_shared/fixed-buyer-wallet.ts"),t=read("supabase/functions/_shared/fixed-buyer-http_test.ts"),wf=read(".github/workflows/r5-full-project-offline.yml");
 assert.ok(si.includes("Deno.serve(createOrderStatusHandler")&&ii.includes("Deno.serve(createPurchaseIntentHandler")&&ii.includes("signAnchor:buildSignedAnchor")&&ii.includes("fetcher:fetch"));
 assert.ok(s.includes("admin.auth.getClaims(token.slice(7))")&&i.includes("db.auth.getClaims(userBearer.slice(7))")&&s.includes("key!==observedAdmission")&&i.includes("key!==observedAdmission")&&w.includes("c.sub!==u.id")&&w.includes("r.proof_expires_at"));
 assert.ok(i.includes('!["username","number","gift"].includes(catalog.type)')&&i.includes("V4 Mainnet checkout not approved")&&i.includes("await requireBuyer();")&&s.includes("Mainnet purchase intent/order identity mismatch"));
 assert.ok(t.includes("actual status HTTP exact order and not found")&&t.includes("actual intent HTTP synthetic unsigned insert")&&t.includes("x.signs===0")&&wf.includes("supabase/functions/_shared/fixed-buyer-http_test.ts")&&wf.includes("run-offline.sh deno test --frozen --cached-only"));
});

test("R6.2-E persistent proof revision and rollback-only atomic read review",()=>{
 const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
 const w=read("supabase/functions/_shared/fixed-buyer-wallet.ts"),t=read("supabase/functions/_shared/fixed-buyer-http_test.ts"),s=read("tests/r5-revocation-candidate/fixed-buyer-atomic-read.test.sql"),wf=read(".github/workflows/r5-full-project-offline.yml");
 assert.ok(w.includes("r.verified_at,r.proof_expires_at")&&t.includes("persistent wallet reproof at unchanged expiry")&&t.includes("same-expiry reproof inserted intent"));
 assert.ok(s.includes("current_database()<>'wallet_identity_test'")&&s.includes("for share of p,q")&&s.includes("where x.id=intent for share")&&s.includes("where x.id=ord for update")&&s.includes("where x.order_id=ord order by x.id for share")&&s.includes("with check(false)")&&s.includes("rollback;")&&wf.includes("tests/r5-revocation-candidate/fixed-buyer-atomic-read.test.sql"));
});
