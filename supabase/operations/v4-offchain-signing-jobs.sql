begin;
-- Dormant signing-job candidate; no signing keys, production authorization or asset lock.
create table public.v4_offchain_signing_jobs(
 review_id uuid primary key references public.v4_offchain_eligibility_reviews(id) on delete restrict,
 request jsonb not null,
 snapshot jsonb not null,
 consumed_at timestamptz not null,
 expires_at timestamptz not null,
 check(expires_at>consumed_at)
);
create table public.v4_offchain_signer_claims(
 review_id uuid not null references public.v4_offchain_signing_jobs(review_id) on delete restrict,
 signer_index smallint not null check(signer_index between 0 and 2),
 evidence_hash text not null check(evidence_hash ~ '^[0-9a-f]{64}$' and evidence_hash<>repeat('0',64)),
 claimed_at timestamptz not null,
 primary key(review_id,signer_index)
);
alter table public.v4_offchain_signing_jobs enable row level security;
alter table public.v4_offchain_signer_claims enable row level security;
revoke all on public.v4_offchain_signing_jobs,public.v4_offchain_signer_claims from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_signing_jobs,public.v4_offchain_signer_claims to service_role;

create function public.v4_offchain_bind_signing_job(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid,p_request jsonb
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype; current_snapshot jsonb; ts timestamptz; k text;
begin
 if p_request is null or jsonb_typeof(p_request)<>'object' then return null;end if;
 if p_request - array['networkGlobalId','reviewId','reviewHash','quoteHash','termsHash','anchorHash','payUntil'] <> '{}'::jsonb
 or p_request->'networkGlobalId' is distinct from '-3'::jsonb or p_request->>'reviewId' is distinct from p_review::text
 or jsonb_typeof(p_request->'payUntil') is distinct from 'number'
 or coalesce(p_request->>'payUntil','') !~ '^[1-9][0-9]{0,12}$' then return null;end if;
 foreach k in array array['reviewHash','quoteHash','termsHash','anchorHash'] loop
  if jsonb_typeof(p_request->k) is distinct from 'string' or coalesce(p_request->>k,'') !~ '^[0-9a-f]{64}$' or p_request->>k=repeat('0',64) then return null;end if;
 end loop;
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at for update;
 if not found or r.consumed_at is not null or r.expires_at<=clock_timestamp() then return null;end if;
 if (p_request->>'payUntil')::numeric<>floor(extract(epoch from r.expires_at)) then return null;end if;
 current_snapshot:=public.v4_offchain_eligibility_snapshot(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano);
 if current_snapshot is null or current_snapshot is distinct from r.snapshot then return null;end if;
 ts:=clock_timestamp();
 if floor(extract(epoch from ts)) >= (p_request->>'payUntil')::numeric then return null;end if;
 -- Insert job and consume review atomically; exception rolls both back.
 insert into public.v4_offchain_signing_jobs(review_id,request,snapshot,consumed_at,expires_at)
 values(r.id,p_request,r.snapshot,ts,to_timestamp((p_request->>'payUntil')::double precision));
 update public.v4_offchain_eligibility_reviews set consumed_at=ts where id=r.id and consumed_at is null;
 if not found then raise exception 'Review consumption race';end if;
 return jsonb_build_object('review_id',r.id,'request',p_request,'snapshot',r.snapshot,'consumed_at',ts,'expires_at',to_timestamp((p_request->>'payUntil')::double precision),'payment_enabled',false,'may_sign',false,'may_broadcast',false);
end $fn$;

-- Internal candidate claim: append-only, exactly once per job and signer.
-- SQL does not verify cryptographic evidence or authenticate a signer process.
create function public.v4_offchain_claim_signing_job(
 p_review uuid,p_request jsonb,p_index integer,p_evidence text
) returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare j public.v4_offchain_signing_jobs%rowtype; r public.v4_offchain_eligibility_reviews%rowtype; s jsonb; ts timestamptz;
begin
 if p_index is null or p_index not between 0 and 2 or p_evidence is null or p_evidence !~ '^[0-9a-f]{64}$' or p_evidence=repeat('0',64) then return false;end if;
 select * into j from public.v4_offchain_signing_jobs where review_id=p_review;
 if not found or j.request is distinct from p_request or j.expires_at<=clock_timestamp() then return false;end if;
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review;
 if not found or r.consumed_at is distinct from j.consumed_at or r.snapshot is distinct from j.snapshot then return false;end if;
 s:=public.v4_offchain_eligibility_snapshot(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,r.intent_id,r.purchase_epoch,r.price_nano);
 if s is null or s is distinct from j.snapshot then return false;end if;
 ts:=clock_timestamp();if ts>=j.expires_at then return false;end if;
 insert into public.v4_offchain_signer_claims values(p_review,p_index,p_evidence,ts) on conflict do nothing;
 return found;
end $fn$;
revoke all on function public.v4_offchain_bind_signing_job(uuid,uuid,text,timestamptz,uuid,jsonb),public.v4_offchain_claim_signing_job(uuid,jsonb,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_bind_signing_job(uuid,uuid,text,timestamptz,uuid,jsonb),public.v4_offchain_claim_signing_job(uuid,jsonb,integer,text) to service_role;
commit;
