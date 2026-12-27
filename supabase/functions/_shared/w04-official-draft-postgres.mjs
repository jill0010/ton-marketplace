import {W04_FORMAL_URL} from "./w04-unified-target.mjs";
// Dormant server repository. No route, deployment, credentials, public grant or
// live publishing capability. Compatible with a dedicated native PostgreSQL pool
// (pg Pool.connect/query/release protocol), NOT a PostgREST multi-call emulation.
import { normalizeOfficialIdentity, planOfficialUploadDrafts, saveOfficialDraftsAtomically } from "./w04-official-product-domain.mjs";

const W04_NATIVE_AUTH_BODY_SHA256="d289355f3be64a588489d41547257b7628dcac2b2915860fec722ad0a33cec9f";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (code) => { throw new Error(code); };

async function verifiedClaims(request, auth, projectUrl) {
  if(typeof projectUrl!=="string"||!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(projectUrl))fail("W04_DRAFT_FORBIDDEN");
  const token = request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) fail("W04_DRAFT_FORBIDDEN");
  // Same configured Supabase Auth client as the trusted backend. Never use
  // decoded, unsigned JWT claims or accept a body-supplied user/session/role.
  const [userResult, claimResult] = await Promise.all([auth.getUser(token), auth.getClaims(token)]);
  const user = userResult.data?.user, c = claimResult.data?.claims;
  if (userResult.error || claimResult.error || !user || !c ||
      !uuid.test(user.id) || c.sub !== user.id || !uuid.test(c.session_id ?? "") ||
      user.is_anonymous !== false || c.is_anonymous !== false || c.role !== "authenticated" ||
      c.aal !== "aal2" || !Number.isSafeInteger(c.exp) ||
      c.exp <= Math.floor(Date.now()/1000) || c.iss!==projectUrl+"/auth/v1" ||
      !(c.aud==="authenticated"||(Array.isArray(c.aud)&&c.aud.length===1&&c.aud[0]==="authenticated")) ||
      !Array.isArray(c.amr)) fail("W04_DRAFT_FORBIDDEN");
  // Carry forward only verified native TOTP evidence. The private SQL gate
  // binds it to the actual Auth session and verified factor; no client claims.
  const now=Math.floor(Date.now()/1000);
  const amr=c.amr.filter(x=>x?.method==="totp"&&Number.isSafeInteger(x.timestamp)&&x.timestamp>0&&x.timestamp<=now)
    .map(x=>({method:"totp",timestamp:x.timestamp}));
  if(!amr.length)fail("W04_DRAFT_FORBIDDEN");
  return { sub: c.sub, session_id: c.session_id, aal: c.aal, is_anonymous: false, role: c.role, exp: c.exp, amr };
}

export function requiresOfficialPhaseOne(projectUrl,phaseOneOnly){
  // Server-owned restriction only; the formal target is always restricted.
  // No authentication or authorization is granted by this predicate.
  return projectUrl===W04_FORMAL_URL||phaseOneOnly===true;
}
/** Dependency is server-owned; auth is a configured Supabase auth client
 * (.auth), pool must be bound to the isolated least-privileged caller role.
 * Each invocation authenticates a real bearer before opening the transaction.
 */
export function createOfficialDraftPostgresRepository({ pool, auth, request, projectUrl, phaseOneOnly=false }) {
  return Object.freeze({
    async withDraftWriteTransaction(work) {
      const claims = await verifiedClaims(request, auth, projectUrl);
      const db = await pool.connect();
      let discard = false, begun = false, committing = false, active = false;
      const result = async (sql, parameters = []) => {
        if (!active) fail("W04_DRAFT_TRANSACTION_CLOSED");
        const r = await db.query(sql, parameters);
        if (r.rows?.length !== 1) fail("W04_DRAFT_DB_RESULT");
        return r.rows[0].value;
      };
      try {
        await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        begun = true;
        const principal = await db.query(`SELECT session_user = 'w04_official_draft_backend'
          AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit)
          AND pg_catalog.pg_has_role(session_user,'w04_official_draft_caller','MEMBER')
          AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('w04_official_review_caller','w04_official_proof_caller')
            AND pg_catalog.pg_has_role(session_user,r.oid,'MEMBER')) AS value
          FROM pg_catalog.pg_roles WHERE rolname=session_user`);
        if (principal.rows?.length !== 1 || principal.rows[0].value !== true) fail("W04_DRAFT_DB_PRINCIPAL");
        await db.query("SET LOCAL lock_timeout = '3s'");
        await db.query("SET LOCAL statement_timeout = '10s'");
        await db.query("SET LOCAL idle_in_transaction_session_timeout = '10s'");
        // Formal Route B and every explicitly restricted phase-one runtime
        // must see the same reviewed W04-only gate and permission catalog.
        // This check neither executes a new role nor changes any ACL.
        const verifyNativeGate=async()=>{
          if(!requiresOfficialPhaseOne(projectUrl,phaseOneOnly))return;
          const r=await db.query(`SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p
            WHERE p.oid=pg_catalog.to_regprocedure('w04_official_private.authorize()')
            AND p.proowner='postgres'::regrole AND p.prosecdef AND p.provolatile='v'
            AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=""']::text[] AND p.prolang=(SELECT oid FROM pg_catalog.pg_language WHERE lanname='plpgsql')
            AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')=$1
            AND pg_catalog.has_function_privilege('w04_official_draft_caller',p.oid,'EXECUTE')
            AND pg_catalog.has_function_privilege('w04_official_draft_caller',pg_catalog.to_regprocedure('w04_official_private.list_admin_products(text,integer)'),'EXECUTE')
            AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc f
              WHERE f.pronamespace=p.pronamespace
                AND f.oid<>p.oid
                AND f.oid IS DISTINCT FROM pg_catalog.to_regprocedure('w04_official_private.list_admin_products(text,integer)')
                AND (pg_catalog.has_function_privilege('w04_official_draft_caller',f.oid,'EXECUTE')
                  OR pg_catalog.has_function_privilege(session_user,f.oid,'EXECUTE')))) AS value`,[W04_NATIVE_AUTH_BODY_SHA256]);
          if(r.rows?.length!==1||r.rows[0].value!==true)fail("W04_DRAFT_FORBIDDEN");
        };
        await verifyNativeGate();
        // A pool login is NOT an admin credential. The future login must be
        // granted only this closed NOLOGIN role; never run the app as postgres.
        await db.query("SET LOCAL ROLE w04_official_draft_caller");
        await db.query("SELECT pg_catalog.set_config('request.jwt.claims',$1,true)", [JSON.stringify(claims)]);
        active = true;
        const snapshot = (keys) => result("SELECT w04_official_private.snapshot($1::text[]) AS value", [keys]);
        const tx = Object.freeze({
          authorizeOfficialDraftSave: async () => { await verifyNativeGate(); return result("SELECT w04_official_private.authorize() AS value"); },
          async readOfficialDraftSaveSnapshot(keys) {
            const { currentRecords, blockedIdentities } = await snapshot(keys);
            return { currentRecords, blockedIdentities };
          },
          readNewOfficialDraftSnapshot: snapshot,
          compareAndSwapOfficialDrafts: (changes) => result("SELECT w04_official_private.write_batch($1::jsonb,false) AS value", [JSON.stringify(changes)]),
          insertOfficialDrafts: (changes) => result("SELECT w04_official_private.write_batch($1::jsonb,true) AS value", [JSON.stringify(changes)]),
          saveCommercialBatch: (items) => result("SELECT w04_official_private.save_commercial_batch($1::jsonb) AS value", [JSON.stringify(items)]),
          readCommercialBatch: (keys) => result("SELECT w04_official_private.read_commercial_batch($1::text[]) AS value", [keys]),
          uploadAndPublishBatch: (items) => result("SELECT w04_official_private.upload_and_publish_batch($1::jsonb) AS value", [JSON.stringify(items)]),
          publishBatch: (items) => result("SELECT w04_official_private.publish_batch($1::jsonb) AS value", [JSON.stringify(items)]),
          // Forward management wrappers, not the old independently
          // callable save/hold/publish primitives. Requires separately
          // approved w04-official-management-drafts.sql before mounting.
          saveAdminDrafts: (items) => result("SELECT w04_official_private.save_admin_drafts($1::jsonb) AS value", [JSON.stringify(items)]),
          readAdminDrafts: (keys) => result("SELECT w04_official_private.read_admin_drafts($1::text[]) AS value", [keys]),
          publishAdminDrafts: (items) => result("SELECT w04_official_private.publish_admin_drafts($1::jsonb) AS value", [JSON.stringify(items)]),
          listAdminProducts: (afterKey,pageSize) => result("SELECT w04_official_private.list_admin_products($1::text,$2::integer) AS value", [afterKey,pageSize]),
          changePublishedListing: (item) => result("SELECT w04_official_private.change_published_listing($1::jsonb) AS value", [JSON.stringify(item)]),
          readPublicationBatch: (keys) => result("SELECT w04_official_private.read_publication_batch($1::text[]) AS value", [keys]),
          resolveUploadIdentifiers: (items) => result("SELECT w04_official_private.resolve_upload_identifiers($1::jsonb) AS value", [JSON.stringify(items)]),
          changeListingHold: (items, hold) => result("SELECT w04_official_private.change_listing_hold($1::jsonb,$2::boolean) AS value", [JSON.stringify(items),hold]),
        });
        const value = await work(tx);
        // Final server-side authorization; DB write_batch already rechecks all
        // evidence and occupancy. No second transaction or early ACK.
        if (await tx.authorizeOfficialDraftSave() !== true) fail("W04_DRAFT_FORBIDDEN");
        active = false;
        committing = true;
        const commit = await db.query("COMMIT");
        if (commit.command !== "COMMIT") fail("W04_DRAFT_COMMIT_UNKNOWN");
        return value;
      } catch (error) {
        active = false;
        if (committing) { discard = true; fail("W04_DRAFT_COMMIT_UNKNOWN"); }
        if (begun) {
          try { await db.query("ROLLBACK"); } catch { discard = true; }
        } else discard = true;
        throw error;
      } finally { db.release(discard); }
    },
  });
}

// Initial creation uses the existing evidence planner with the trusted DB
// snapshot, never upload-payload evidence. Existing draft saves use #76's port.
export async function createOfficialDraftsAtomically(identities, repository) {
  if (!Array.isArray(identities) || identities.length < 1 || identities.length > 50) fail("W04_BATCH_SHAPE");
  const input = identities.map(x => {
    const n = normalizeOfficialIdentity(x);
    return n.publicHandle === undefined
      ? { kind: n.kind, nftItemAddress: n.key.slice(8) }
      : { kind: n.kind, peerId: n.key.slice(14), publicHandle: n.publicHandle };
  });
  const keys = input.map(x => normalizeOfficialIdentity(x).key);
  if (new Set(keys).size !== keys.length) fail("W04_DUPLICATE_ASSET");
  return await repository.withDraftWriteTransaction(async tx => {
    if (await tx.authorizeOfficialDraftSave() !== true) fail("W04_DRAFT_FORBIDDEN");
    const { verifiedEvidence, currentRecords, blockedIdentities } = await tx.readNewOfficialDraftSnapshot(keys);
    if (!Array.isArray(currentRecords) || currentRecords.length !== 0) fail("W04_DRAFT_CAS_CONFLICT");
    const plan = planOfficialUploadDrafts(input, verifiedEvidence, blockedIdentities);
    const changes = plan.map(draft => ({ draft, expectedVersion: 0, version: 1 }));
    const ack = await tx.insertOfficialDrafts(changes);
    if (!Array.isArray(ack) || ack.length !== changes.length || new Set(ack.map(a=>a.key)).size !== keys.length ||
        ack.some(a=>!keys.includes(a.key)||a.previousVersion!==0||a.version!==1||Object.keys(a).length!==3)) fail("W04_DRAFT_CAS_CONFLICT");
    return plan.map(draft=>({draft,version:1}));
  });
}
export async function persistOfficialDraftEdits(edits, repository) {
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > 50) fail("W04_BATCH_SHAPE");
  return await saveOfficialDraftsAtomically(edits, repository);
}
