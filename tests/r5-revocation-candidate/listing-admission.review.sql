-- REVIEW ONLY. No production route, migration, signer, or transaction payload.
-- The proof and observation rows are verified-adapter interfaces; the CI
-- fixture owner alone creates synthetic rows. Do not equate them with live proof.
create schema r5_listing_review;
revoke all on schema r5_listing_review from public,anon,authenticated,service_role;
create table r5_listing_review.proofs(
 id uuid primary key, request_id uuid not null unique, actor uuid not null, session_id uuid not null,
 network integer not null check(network=-239), wallet text not null check(wallet ~ '^0:[0-9a-f]{64}$'),
 kind text not null check(kind in ('username','phone_number','gift')),
 item text not null check(item ~ '^0:[0-9a-f]{64}$'), collection text not null check(collection ~ '^0:[0-9a-f]{64}$'),
 item_index numeric not null check(item_index=trunc(item_index) and item_index between 0 and 115792089237316195423570985008687907853269984665640564039457584007913129639935),
 terms_hash text not null check(terms_hash ~ '^[0-9a-f]{64}$'),
 verified_at timestamptz not null, expires_at timestamptz not null, consumed_at timestamptz,
 check(expires_at>verified_at and expires_at<=verified_at+interval '2 minutes')
);
create table r5_listing_review.observations(
 id uuid primary key, proof_id uuid not null unique references r5_listing_review.proofs(id),
 network integer not null check(network=-239), owner_wallet text not null check(owner_wallet ~ '^0:[0-9a-f]{64}$'),
 kind text not null check(kind in ('username','phone_number','gift')),
 item text not null check(item ~ '^0:[0-9a-f]{64}$'), collection text not null check(collection ~ '^0:[0-9a-f]{64}$'),
 item_index numeric not null check(item_index=trunc(item_index) and item_index between 0 and 115792089237316195423570985008687907853269984665640564039457584007913129639935),
 observed_at timestamptz not null, evidence_hash text not null check(evidence_hash ~ '^[0-9a-f]{64}$'),
 collection_verified boolean not null, ownership_verified boolean not null, consumed_at timestamptz
);
create table r5_listing_review.admissions(
 request_id uuid primary key, proof_id uuid not null unique references r5_listing_review.proofs(id),
 observation_id uuid not null unique references r5_listing_review.observations(id),
 actor uuid not null, session_id uuid not null, network integer not null, wallet text not null,
 kind text not null,item text not null,collection text not null,item_index numeric not null check(item_index=trunc(item_index) and item_index between 0 and 115792089237316195423570985008687907853269984665640564039457584007913129639935),
 terms_hash text not null,evidence_hash text not null, admitted_at timestamptz not null,
 -- Reserve the physical asset across category labels, not just within a kind.
 unique(network,item)
);
alter table r5_listing_review.proofs enable row level security;
alter table r5_listing_review.observations enable row level security;
alter table r5_listing_review.admissions enable row level security;
revoke all on all tables in schema r5_listing_review from public,anon,authenticated,service_role;
-- Exact caller identity is supplied only by a future trusted JWT verifier.
-- Positive result is an offline reservation, never permission to sign/broadcast.
create function r5_listing_review.admit(
 p_request uuid,p_actor uuid,p_session uuid,p_proof uuid,p_observation uuid,
 p_network integer,p_wallet text,p_kind text,p_item text,p_collection text,p_index numeric,p_terms text
) returns boolean language plpgsql security definer set search_path='' as $fn$
declare p r5_listing_review.proofs%rowtype; o r5_listing_review.observations%rowtype; t timestamptz;
begin
 if p_request is null or p_actor is null or p_session is null or p_proof is null or p_observation is null then return false;end if;
 if p_network is distinct from -239 or p_kind is null or p_kind not in ('username','phone_number','gift')
 or p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' or p_item is null or p_item !~ '^0:[0-9a-f]{64}$'
 or p_collection is null or p_collection !~ '^0:[0-9a-f]{64}$' or p_index is null or p_index<>trunc(p_index) or p_index not between 0 and 115792089237316195423570985008687907853269984665640564039457584007913129639935
 or p_terms is null or p_terms !~ '^[0-9a-f]{64}$' then return false;end if;
 -- Stable lock order: native session -> proof -> observation -> asset.
 perform 1 from auth.sessions where id=p_session and user_id=p_actor for share;
 if not found then return false;end if;
 select * into p from r5_listing_review.proofs where id=p_proof for update;
 if not found or p.consumed_at is not null or row(p.request_id,p.actor,p.session_id,p.network,p.wallet,p.kind,p.item,p.collection,p.item_index,p.terms_hash)
 is distinct from row(p_request,p_actor,p_session,p_network,p_wallet,p_kind,p_item,p_collection,p_index,p_terms) then return false;end if;
 select * into o from r5_listing_review.observations where id=p_observation and proof_id=p_proof for update;
 if not found or o.consumed_at is not null or not o.collection_verified or not o.ownership_verified
 or row(o.network,o.owner_wallet,o.kind,o.item,o.collection,o.item_index) is distinct from row(p_network,p_wallet,p_kind,p_item,p_collection,p_index) then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('r5-listing-review:'||p_network::text||':'||p_item,0));
 t:=clock_timestamp();
 if not exists(select 1 from auth.sessions where id=p_session and user_id=p_actor and (not_after is null or not_after>t))
 or p.verified_at>t or p.expires_at<=t or o.observed_at<p.verified_at or o.observed_at>t or o.observed_at<=t-interval '30 seconds' then return false;end if;
 -- No automatic release or retry: a conflicting reservation is denied.
 insert into r5_listing_review.admissions values(p_request,p_proof,p_observation,p_actor,p_session,p_network,p_wallet,p_kind,p_item,p_collection,p_index,p_terms,o.evidence_hash,t)
 on conflict do nothing;
 if not found then return false;end if;
 update r5_listing_review.proofs set consumed_at=t where id=p_proof;
 update r5_listing_review.observations set consumed_at=t where id=p_observation;
 return true;
end $fn$;
revoke all on function r5_listing_review.admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text) from public,anon,authenticated,service_role;
-- CI-only trusted invocation role; no proof issuance or direct table access.
grant usage on schema r5_listing_review to service_role;
grant execute on function r5_listing_review.admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text) to service_role;
