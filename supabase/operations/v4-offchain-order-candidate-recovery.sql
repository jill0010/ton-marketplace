begin;
-- P3.6 C: service-only recovery and simulation notices, never a real outbox.
create table public.v4_offchain_candidate_notices(
 notice_id uuid primary key default gen_random_uuid(),
 candidate_id uuid not null references public.v4_offchain_order_candidates(candidate_id) on delete restrict,
 event_id bigint not null unique references public.v4_offchain_order_candidate_events(event_id) on delete restrict,
 chain_event_id bigint not null references public.v4_offchain_chain_review_events(event_id) on delete restrict,
 archive_hash text not null check(archive_hash ~ '^[0-9a-f]{64}$'),
 kind text not null check(kind in ('delivery_review','cancel_review','disputed')),
 created_at timestamptz not null default clock_timestamp(),
 fixture_only boolean not null default true check(fixture_only)
);
create table public.v4_offchain_candidate_notice_results(
 notice_id uuid primary key references public.v4_offchain_candidate_notices(notice_id) on delete restrict,
 request_id uuid not null unique,
 outcome text not null check(outcome in ('simulated','blocked','simulation_unknown')),
 created_at timestamptz not null default clock_timestamp()
);
alter table public.v4_offchain_candidate_notices enable row level security;
alter table public.v4_offchain_candidate_notice_results enable row level security;
revoke all on public.v4_offchain_candidate_notices,public.v4_offchain_candidate_notice_results from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_candidate_notices,public.v4_offchain_candidate_notice_results to service_role;

-- Stable recovery lookup, even if the original RPC response was lost.
-- No creation, no automatic retry and no client exposure.
create function public.v4_offchain_recover_order_candidate(p_attempt uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select public.v4_offchain_read_order_candidate(o.candidate_id)
 from public.v4_offchain_order_candidates o where o.attempt_id=p_attempt
$fn$;

-- Reconciliation serializes against the chain journal and delivery transitions.
-- Explicit failure of local archive integrity is reported only by trusted operator.
-- Stale data alone requires refresh; it does not remove a previously claimed identity.
create function public.v4_offchain_reconcile_order_candidate(p_attempt uuid,p_chain_event bigint,p_archive_failed boolean)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare o public.v4_offchain_order_candidates%rowtype; c public.v4_offchain_chain_review_events%rowtype; s public.v4_offchain_order_candidate_events%rowtype; v jsonb;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 if p_archive_failed is null then return null;end if;
 select * into o from public.v4_offchain_order_candidates where attempt_id=p_attempt;
 if not found then return null;end if;
 select * into strict c from public.v4_offchain_chain_review_events where attempt_id=p_attempt order by event_id desc limit 1;
 if c.event_id is distinct from p_chain_event then return null;end if;
 select * into strict s from public.v4_offchain_order_candidate_events where candidate_id=o.candidate_id order by event_id desc limit 1;
 if s.state='quarantined' then return public.v4_offchain_read_order_candidate(o.candidate_id);end if;
 if c.status<>'quarantined' and (p_archive_failed or c.evidence->>'historicalEvidenceHash' is distinct from o.historical_evidence_hash
 or c.evidence->>'buyerTransactionHash' is distinct from o.buyer_tx_hash or c.evidence->>'admissionTransactionHash' is distinct from o.admission_tx_hash
 or c.evidence->>'messageHash' is distinct from o.message_hash or c.evidence->>'fundedAt' is distinct from o.funded_at_epoch::text) then
  v:=public.v4_offchain_append_chain_review(p_attempt,c.event_id,null,case when p_archive_failed then 'archive' else 'identity_conflict' end);
  if v->>'status' is distinct from 'quarantined' then return null;end if;
  select * into strict c from public.v4_offchain_chain_review_events where attempt_id=p_attempt order by event_id desc limit 1;
 end if;
 if c.status='quarantined' then
  insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action)
  values(o.candidate_id,c.event_id,gen_random_uuid(),'quarantined','chain_quarantine');
 end if;
 return public.v4_offchain_read_order_candidate(o.candidate_id);
end $fn$;

-- No destination or message text exists in the queue. A notice is just an
-- immutable reference to one current review event.
create function public.v4_offchain_read_candidate_notice(p_notice uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select jsonb_build_object('noticeId',n.notice_id,'candidateId',n.candidate_id,'eventId',n.event_id::text,
 'kind',n.kind,'outcome',case when r.outcome is not null then r.outcome
 when o.v->>'state' is distinct from n.kind or o.v->>'eventId' is distinct from n.event_id::text
 or o.v->>'chainEventId' is distinct from n.chain_event_id::text then 'blocked' else 'pending_simulation' end,
 'fixtureOnly',true,'maySend',false,'mayNotifyDelivery',false,'realOrderCreated',false,'paymentConfirmed',false)
 from public.v4_offchain_candidate_notices n
 left join public.v4_offchain_candidate_notice_results r using(notice_id)
 cross join lateral (select public.v4_offchain_read_order_candidate(n.candidate_id) v) o
 where n.notice_id=p_notice
$fn$;
create function public.v4_offchain_prepare_candidate_notice(p_candidate uuid,p_event bigint,p_chain_event bigint,p_archive text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare o public.v4_offchain_order_candidates%rowtype; s public.v4_offchain_order_candidate_events%rowtype; v jsonb; n uuid;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 select * into o from public.v4_offchain_order_candidates where candidate_id=p_candidate;
 if not found then return null;end if;
 select * into strict s from public.v4_offchain_order_candidate_events where candidate_id=p_candidate order by event_id desc limit 1;
 if s.event_id is distinct from p_event or s.chain_event_id is distinct from p_chain_event or s.state not in ('delivery_review','cancel_review','disputed')
 or not public.v4_offchain_candidate_chain_matches(o.attempt_id,p_chain_event,p_archive) then return null;end if;
 -- Only the independently bound delivery event may generate a notice.
 if not exists(select 1 from public.v4_offchain_candidate_delivery_evidence d where d.candidate_id=p_candidate and d.request_id=s.request_id and d.chain_event_id=p_chain_event and d.observation_hash=s.simulated_observation_hash) then return null;end if;
 v:=public.v4_offchain_read_order_candidate(p_candidate);
 if v->>'state' is distinct from s.state then return null;end if;
 select notice_id into n from public.v4_offchain_candidate_notices where event_id=p_event;
 if not found then
  insert into public.v4_offchain_candidate_notices(candidate_id,event_id,chain_event_id,archive_hash,kind)
  values(p_candidate,p_event,p_chain_event,p_archive,s.state) returning notice_id into n;
 end if;
 return public.v4_offchain_read_candidate_notice(n);
end $fn$;
create function public.v4_offchain_record_candidate_notice_simulation(p_notice uuid,p_request uuid,p_outcome text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare n public.v4_offchain_candidate_notices%rowtype; r public.v4_offchain_candidate_notice_results%rowtype; v jsonb; outcome_value text;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 if p_request is null or p_outcome is null or p_outcome not in ('simulated','simulation_unknown') then return null;end if;
 select * into n from public.v4_offchain_candidate_notices where notice_id=p_notice;
 if not found then return null;end if;
 select * into r from public.v4_offchain_candidate_notice_results where notice_id=p_notice or request_id=p_request;
 if found then
  if r.notice_id=p_notice and r.request_id=p_request and r.outcome=p_outcome then return public.v4_offchain_read_candidate_notice(p_notice);end if;
  return null;
 end if;
 v:=public.v4_offchain_read_candidate_notice(p_notice);
 outcome_value:=case when v->>'outcome'='pending_simulation' then p_outcome else 'blocked' end;
 insert into public.v4_offchain_candidate_notice_results values(p_notice,p_request,outcome_value,clock_timestamp());
 return public.v4_offchain_read_candidate_notice(p_notice);
end $fn$;
revoke all on function public.v4_offchain_recover_order_candidate(uuid),public.v4_offchain_reconcile_order_candidate(uuid,bigint,boolean),public.v4_offchain_read_candidate_notice(uuid),public.v4_offchain_prepare_candidate_notice(uuid,bigint,bigint,text),public.v4_offchain_record_candidate_notice_simulation(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_recover_order_candidate(uuid),public.v4_offchain_reconcile_order_candidate(uuid,bigint,boolean),public.v4_offchain_read_candidate_notice(uuid),public.v4_offchain_prepare_candidate_notice(uuid,bigint,bigint,text),public.v4_offchain_record_candidate_notice_simulation(uuid,uuid,text) to service_role;
commit;
