// Dormant W04 contract candidate. Not wired to the HTTP handler or the real
// repository. No SQL, ACL, payment, public catalogue or ownership mutation.
// The future persistence implementation MUST implement the locked snapshot /
// append-only CAS port and revalidate native root, order fences and evidence.
import {nextOfficialListingVersion} from './w04-official-product-domain.mjs';

const kinds=new Set(['username','phone_number','gift','channel','group']);
const key=/^(?:ton:nft:0:[0-9a-f]{64}|telegram:chat:-[1-9][0-9]{0,18})$/;
const id=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ref=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const exact=(x,ks)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(x))&&Reflect.ownKeys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fail=()=>{throw Error('W04_LIFECYCLE_HOLD')};
const positive=n=>Number.isSafeInteger(n)&&n>0;
const modes=['fixed_gram','anchored_usdt'];
// Same decimal contract as the upload handler (nano GRAM / micro USDT), no
// float conversions or exchange-rate/checkout pricing. Current amounts are
// integer strings. Root cannot change currency, owner or payment snapshots.
export function normalizeLifecyclePrice(p){
  if(!exact(p,['mode','amount'])||!modes.includes(p.mode)||typeof p.amount!=='string')fail();
  const scale=p.mode==='fixed_gram'?9:6;
  const m=p.amount.match(new RegExp('^(0|[1-9][0-9]{0,9})(?:\\.([0-9]{1,'+scale+'}))?$'));
  if(!m)fail();
  const units=BigInt(m[1])*10n**BigInt(scale)+BigInt((m[2]??'').padEnd(scale,'0'));
  if(units<=0n||units>1000000000n*10n**BigInt(scale))fail();
  return Object.freeze({priceMode:p.mode,priceUnits:units.toString()});
}
function priceUnits(mode,amount){
  if(!modes.includes(mode)||typeof amount!=='string'||!/^[1-9][0-9]{0,18}$/.test(amount)||
     BigInt(amount)>1000000000n*10n**BigInt(mode==='fixed_gram'?9:6))fail();
}
function validateSnapshot(s){
  if(!exact(s,['current','evidence','stock','purchaseFence'])||!exact(s.current,['assetKey','productId','kind','version','state','priceMode','priceUnits','grantRef','proofRef','validUntil','revoked','checkoutEnabled'])||
     !exact(s.stock,['state','assetKey','productId'])||!exact(s.purchaseFence,['newPurchaseAllowed','paidSnapshotsPreserved']))fail();
  const c=s.current;
  if(typeof c.assetKey!=='string'||!key.test(c.assetKey)||!kinds.has(c.kind)||
     (['username','phone_number','gift'].includes(c.kind)?!c.assetKey.startsWith('ton:nft:0:'):!c.assetKey.startsWith('telegram:chat:-'))||
     typeof c.productId!=='string'||!id.test(c.productId)||!positive(c.version)||!['listed','unavailable','delisted'].includes(c.state)||
     typeof c.revoked!=='boolean'||c.checkoutEnabled!==false||!ref(c.grantRef)||!ref(c.proofRef)||!positive(c.validUntil)||
     s.stock.state!=='reserved'||s.stock.assetKey!==c.assetKey||s.stock.productId!==c.productId||
     s.purchaseFence.newPurchaseAllowed!==false||s.purchaseFence.paidSnapshotsPreserved!==true)fail();
  priceUnits(c.priceMode,c.priceUnits);
  return c;
}
function validEvidence(e,c,at){
  if(!exact(e,['assetKey','kind','grantRef','proofRef','grantExpiresAt','proofExpiresAt','observedAt','revoked','approved','identityMatches'])||
     e.assetKey!==c.assetKey||e.kind!==c.kind||!ref(e.grantRef)||!ref(e.proofRef)||
     e.revoked!==false||e.approved!==true||e.identityMatches!==true||
     ![e.grantExpiresAt,e.proofExpiresAt,e.observedAt].every(positive)||e.observedAt>at||at-e.observedAt>=300||
     e.grantExpiresAt<=at||e.proofExpiresAt<=at||e.proofExpiresAt>e.observedAt+300||e.proofExpiresAt>e.grantExpiresAt)fail();
  return Math.min(e.grantExpiresAt,e.proofExpiresAt);
}
/** Inputs: an untrusted exact command and a trusted, locked repository state.
 * `renew` is an offline design: independent renewed review + fresh proof, no
 * caller-set duration. Availability stays bounded by both existing grant and
 * proof expiry; this does not define a new listing duration. Delisting preserves
 * custody and all older revisions.
 * No command can relist a delisted/sold asset or enable checkout. */
export function planListingLifecycle(command,snapshot,at){
  const c=validateSnapshot(snapshot);
  if(!positive(at)||!command||!['reprice','renew','delist'].includes(command.action)||
     !exact(command,command.action==='reprice'?['action','assetKey','expectedVersion','price']:['action','assetKey','expectedVersion'])||
     command.assetKey!==c.assetKey||c.state==='delisted')fail();
  const version=nextOfficialListingVersion(c.version,command.expectedVersion);
  let next={...c,version};
  if(command.action==='delist'){
    // Closing must remain possible if sale evidence has expired/revoked.
    // The repository must retain the reservation even after delisting.
    next={...next,state:'delisted'};
  }else{
    if(c.revoked)fail(); // Explicit revocation is not an ordinary expiry.
    const e=snapshot.evidence,validUntil=validEvidence(e,c,at);
    if(command.action==='reprice'){
      if(c.state!=='listed'||c.validUntil<=at||e.grantRef!==c.grantRef||e.proofRef!==c.proofRef||validUntil!==c.validUntil)fail();
      const p=normalizeLifecyclePrice(command.price);
      if(p.priceMode===c.priceMode&&p.priceUnits===c.priceUnits)fail();
      next={...next,...p};
    }else{
      // Neither the root nor a repeat of the prior proof can extend a grant.
      // The separate reviewer/observer must produce new, valid evidence first.
      if(e.grantRef===c.grantRef||e.proofRef===c.proofRef||validUntil<=c.validUntil)fail();
      next={...next,state:'listed',grantRef:e.grantRef,proofRef:e.proofRef,validUntil};
    }
  }
  return Object.freeze({assetKey:c.assetKey,expectedVersion:c.version,revision:Object.freeze(next),retainReservation:true,checkoutEnabled:false});
}

/** Future transaction contract, intentionally NOT wired to existing SQL.
 * Same transaction locks all sorted distinct asset keys, authorizes live root
 * before/after, performs exactly one append-only CAS across the batch, and
 * verifies exact acknowledgements before commit. The repository must recheck
 * proof/session/order fences at write and commit time; this is not a DB lock.
 * Unknown COMMIT must be read back; no auto retry. */
export async function reviseOfficialListingsAtomically(commands,repository,clock){
  if(!Array.isArray(commands)||commands.length<1||commands.length>50||typeof clock!=='function'||
     commands.some(c=>!c||typeof c.assetKey!=='string'||!key.test(c.assetKey))||
     new Set(commands.map(c=>c.assetKey)).size!==commands.length)fail();
  const ordered=[...commands].sort((a,b)=>a.assetKey<b.assetKey?-1:a.assetKey>b.assetKey?1:0);
  const keys=ordered.map(c=>c.assetKey);
  if(typeof repository?.withListingLifecycleTransaction!=='function')fail();
  return repository.withListingLifecycleTransaction(async tx=>{
    if(await tx.authorizeOfficialDraftSave()!==true)fail();
    const snapshots=await tx.readLockedOfficialListingLifecycle(keys);
    if(!Array.isArray(snapshots)||snapshots.length!==keys.length)fail();
    const at=clock();
    const plans=ordered.map((command,i)=>planListingLifecycle(command,snapshots[i],at));
    const ack=await tx.compareAndAppendOfficialListingRevisions(plans);
    if(!Array.isArray(ack)||ack.length!==plans.length||ack.some((r,i)=>!exact(r,['assetKey','productId','version','state','checkoutEnabled'])||
       r.assetKey!==plans[i].assetKey||r.productId!==plans[i].revision.productId||r.version!==plans[i].revision.version||r.state!==plans[i].revision.state||r.checkoutEnabled!==false))fail();
    if(await tx.authorizeOfficialDraftSave()!==true)fail();
    return Object.freeze(ack.map(r=>Object.freeze({...r})));
  });
}
