-- REVIEW ONLY: disposable synthetic order/identity registry, no production migration.
-- Two adapters; NFT wrapper accepts existing first-listing intent only.
create schema r5_asset_order_review;
revoke all on schema r5_asset_order_review from public,anon,authenticated,service_role;
-- Use the checked-in actual OAuth identity table, not a parallel registry.
create table r5_asset_order_review.orders(
 id uuid primary key, adapter text not null, kind text not null, asset_id text not null,
 actor uuid not null, session_id uuid not null, revision bigint not null check(revision>0),
 action text not null check(action in ('review_listing','review_delivery')), open boolean not null,
 telegram_id text, identity_revision bigint, wallet text, collection text, item_index numeric, terms_hash text,
 check((adapter='telegram' and kind in ('native_gift','channel','group','bot') and telegram_id is not null and identity_revision>0 and wallet is null and collection is null and item_index is null and terms_hash is null)
 or (adapter='nft' and kind in ('username','phone_number','gift') and telegram_id is null and identity_revision is null and wallet is not null and collection is not null and item_index is not null and terms_hash is not null))
);
create table r5_asset_order_review.telegram_evidence(
 nonce text primary key check(nonce ~ '^[0-9a-f]{64}$'), order_id uuid not null references r5_asset_order_review.orders(id),
 actor uuid not null, session_id uuid not null, telegram_id text not null, identity_revision bigint not null,
 order_revision bigint not null, action text not null, kind text not null, asset_id text not null,
 evidence_hash text not null check(evidence_hash ~ '^[0-9a-f]{64}$'),
 issued_at timestamptz not null, expires_at timestamptz not null, observed_at timestamptz not null, consumed_at timestamptz,
 check(expires_at>issued_at and expires_at<=issued_at+interval '2 minutes')
);
create table r5_asset_order_review.telegram_receipts(
 order_id uuid primary key references r5_asset_order_review.orders(id),
 nonce text not null unique references r5_asset_order_review.telegram_evidence(nonce),
 physical_key text not null unique, actor uuid not null, session_id uuid not null,
 order_revision bigint not null, action text not null, evidence_hash text not null, reviewed_at timestamptz not null
);
alter table r5_asset_order_review.orders enable row level security;
alter table r5_asset_order_review.telegram_evidence enable row level security;
alter table r5_asset_order_review.telegram_receipts enable row level security;
revoke all on all tables in schema r5_asset_order_review from public,anon,authenticated,service_role;

create function r5_asset_order_review.admit_telegram(
 p_order uuid,p_actor uuid,p_session uuid,p_telegram text,p_identity_revision bigint,p_revision bigint,
 p_action text,p_kind text,p_asset text,p_nonce text,p_hash text
) returns boolean language plpgsql security definer set search_path='' as $fn$
declare a public.v4_telegram_identities%rowtype; o r5_asset_order_review.orders%rowtype; e r5_asset_order_review.telegram_evidence%rowtype; t timestamptz; physical text;
begin
 if p_order is null or p_actor is null or p_session is null or p_telegram is null or p_telegram !~ '^[1-9][0-9]{0,15}$'
 or p_identity_revision is null or p_identity_revision<=0 or p_revision is null or p_revision<=0
 or p_action is null or p_action not in ('review_listing','review_delivery')
 or p_kind is null or p_kind not in ('native_gift','channel','group','bot') or p_asset is null
 or p_nonce is null or p_nonce !~ '^[0-9a-f]{64}$' or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return false;end if;
 if p_telegram::numeric>9007199254740991 then return false;end if;
 if p_kind in ('channel','group') then
  if p_asset !~ '^-[1-9][0-9]{0,15}$' then return false;end if;
  if p_asset::numeric< -9007199254740991 then return false;end if;
  physical:='chat:'||p_asset;
 elsif p_kind='bot' then
  if p_asset !~ '^[1-9][0-9]{0,15}$' then return false;end if;
  if p_asset::numeric>9007199254740991 then return false;end if;
  physical:='bot:'||p_asset;
 else
  if p_asset !~ '^[a-z0-9][a-z0-9_-]{0,127}$' then return false;end if;
  physical:='native-gift:'||p_asset;
 end if;
 -- Share the existing OAuth lifecycle advisory lock before any row lock.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 perform 1 from auth.sessions where id=p_session and user_id=p_actor for share;
 if not found then return false;end if;
 select * into a from public.v4_telegram_identities where session_id=p_session and actor=p_actor for share;
 if not found or a.telegram_id is distinct from p_telegram or
 extract(epoch from a.verified_at)*1000000 is distinct from p_identity_revision::numeric then return false;end if;
 -- Actual OAuth lifecycle guard: a closed guard cannot be revived by an identity row.
 perform 1 from v4_channel_admin_private.r5_session_guard g where g.actor=p_actor and g.session_id=p_session
 and g.telegram_id=p_telegram and g.revision=a.verified_at and g.closed_at is null for share;
 if not found then return false;end if;
 select * into o from r5_asset_order_review.orders where id=p_order for update;
 if not found or not o.open or o.adapter<>'telegram' or row(o.kind,o.asset_id,o.actor,o.session_id,o.revision,o.action,o.telegram_id,o.identity_revision)
 is distinct from row(p_kind,p_asset,p_actor,p_session,p_revision,p_action,p_telegram,p_identity_revision) then return false;end if;
 select * into e from r5_asset_order_review.telegram_evidence where nonce=p_nonce for update;
 if not found or e.consumed_at is not null or row(e.order_id,e.actor,e.session_id,e.telegram_id,e.identity_revision,e.order_revision,e.action,e.kind,e.asset_id,e.evidence_hash)
 is distinct from row(p_order,p_actor,p_session,p_telegram,p_identity_revision,p_revision,p_action,p_kind,p_asset,p_hash) then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('r5-telegram-review:'||physical,0));
 t:=clock_timestamp();
 if not exists(select 1 from auth.sessions where id=p_session and user_id=p_actor and (not_after is null or not_after>t))
 or a.verified_at>t or a.expires_at<=t or e.issued_at<a.verified_at - interval '1 second' or e.issued_at>t or e.expires_at<=t or e.observed_at<e.issued_at or e.observed_at>t or e.observed_at<=t-interval '30 seconds' then return false;end if;
 insert into r5_asset_order_review.telegram_receipts values(p_order,p_nonce,physical,p_actor,p_session,p_revision,p_action,p_hash,t) on conflict do nothing;
 if not found then return false;end if;
 update r5_asset_order_review.telegram_evidence set consumed_at=t where nonce=p_nonce;
 return true;
end $fn$;

-- Existing NFT proof signs request ID, not a general order revision or delivery action.
-- Bind request ID to the exact first-listing order only; no upgrade to other actions.
create function r5_asset_order_review.admit_nft_order(
 p_request uuid,p_actor uuid,p_session uuid,p_proof uuid,p_observation uuid,
 p_network integer,p_wallet text,p_kind text,p_item text,p_collection text,p_index numeric,p_terms text
) returns boolean language plpgsql security definer set search_path='' as $fn$
declare o r5_asset_order_review.orders%rowtype;
begin
 perform 1 from auth.sessions where id=p_session and user_id=p_actor for share;
 if not found then return false;end if;
 select * into o from r5_asset_order_review.orders where id=p_request for update;
 if not found or not o.open or o.adapter<>'nft' or o.revision<>1 or o.action<>'review_listing' or
 row(o.actor,o.session_id,o.wallet,o.kind,o.asset_id,o.collection,o.item_index,o.terms_hash)
 is distinct from row(p_actor,p_session,p_wallet,p_kind,p_item,p_collection,p_index,p_terms) then return false;end if;
 return r5_listing_review.admit(p_request,p_actor,p_session,p_proof,p_observation,p_network,p_wallet,p_kind,p_item,p_collection,p_index,p_terms);
end $fn$;
revoke all on function r5_asset_order_review.admit_telegram(uuid,uuid,uuid,text,bigint,bigint,text,text,text,text,text),
 r5_asset_order_review.admit_nft_order(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text) from public,anon,authenticated,service_role;
grant usage on schema r5_asset_order_review to service_role;
grant execute on function r5_asset_order_review.admit_telegram(uuid,uuid,uuid,text,bigint,bigint,text,text,text,text,text),
 r5_asset_order_review.admit_nft_order(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text) to service_role;

-- All subsequent assembled service-role calls must enter through exact parent wrapper.
-- Existing component tests run before this assembly; no direct execution grant survives it.
revoke all on function r5_listing_review.admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text) from public,anon,authenticated,service_role;
revoke usage on schema r5_listing_review from public,anon,authenticated,service_role;
