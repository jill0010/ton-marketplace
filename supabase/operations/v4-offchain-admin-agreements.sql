begin;
-- Immutable proposed terms, distinct participant consent, and admin decision.
-- No split payout authorization on the legacy escrow ABI.
create table if not exists v4_channel_admin_private.agreements(
 id uuid primary key, order_id uuid not null references public.v4_offchain_delivery(order_id),
 proposer text not null check(proposer in ('buyer','seller')),
 kind text not null check(kind in ('extend','split')),
 extension_days integer, buyer_principal bigint, seller_principal bigint,
 reason text not null check(length(btrim(reason)) between 5 and 1000),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '24 hours',
 check((kind='extend' and extension_days between 1 and 7 and buyer_principal is null and seller_principal is null) or
 (kind='split' and extension_days is null and buyer_principal>=0 and seller_principal>=0))
);
create table if not exists v4_channel_admin_private.agreement_votes(
 agreement_id uuid not null references v4_channel_admin_private.agreements(id),
 side text not null check(side in ('buyer','seller')), request_id uuid not null unique,
 accepted boolean not null, created_at timestamptz not null default clock_timestamp(),primary key(agreement_id,side)
);
create table if not exists v4_channel_admin_private.agreement_decisions(
 agreement_id uuid primary key references v4_channel_admin_private.agreements(id),request_id uuid not null unique,
 actor uuid not null,accepted boolean not null,reason text not null,created_at timestamptz not null default clock_timestamp(),
 new_deadline timestamptz
);
alter table v4_channel_admin_private.agreements enable row level security;
alter table v4_channel_admin_private.agreement_votes enable row level security;
alter table v4_channel_admin_private.agreement_decisions enable row level security;
revoke all on v4_channel_admin_private.agreements,v4_channel_admin_private.agreement_votes,v4_channel_admin_private.agreement_decisions from public,anon,authenticated,service_role;
create index if not exists v4_channel_agreement_order on v4_channel_admin_private.agreements(order_id,created_at desc);
create or replace function v4_channel_admin_private.delivery_deadline(p_order uuid)
returns timestamptz language sql stable security invoker set search_path='' as $fn$
 select greatest(d.funded_at+interval '7 days', (select max(k.new_deadline) from v4_channel_admin_private.agreement_decisions k join v4_channel_admin_private.agreements a on a.id=k.agreement_id where a.order_id=d.order_id and k.accepted))
 from public.v4_offchain_delivery d where d.order_id=p_order
$fn$;
create or replace function v4_channel_admin_private.agreement_open(p_order uuid,p_kind text)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select exists(select 1 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 where d.order_id=p_order and d.network_global_id=-3 and o.state='pilot_locked'
 and ((p_kind='extend' and d.state='awaiting_delivery' and d.cancellation_requested_at is null and v4_channel_admin_private.delivery_deadline(p_order)>now())
 or (p_kind='split' and d.state in ('awaiting_delivery','disputed') and o.fee_bps=0)))
 and not exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=p_order)
$fn$;
create or replace function v4_channel_admin_private.propose_agreement(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid,p_request uuid,p_kind text,p_days integer,p_buyer text,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare s text; o public.v4_offchain_orders%rowtype; old v4_channel_admin_private.agreements%rowtype; b bigint; seller bigint;
begin
 s:=v4_channel_admin_private.appeal_identity(p_actor,p_session,p_id,p_verified_at,p_order);
 if p_request is null or p_kind is null or p_kind not in ('extend','split') or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid agreement';end if;
 select * into strict o from public.v4_offchain_orders where id=p_order;
 if p_kind='extend' then
  if p_days is null or p_days not between 1 and 7 or p_buyer is not null then raise exception 'Invalid extension';end if;
 else
  if p_days is not null or p_buyer is null or p_buyer !~ '^(0|[1-9][0-9]{0,17})$' then raise exception 'Invalid split';end if;
  b:=p_buyer::bigint; if b>o.price_nano then raise exception 'Split exceeds principal';end if;seller:=o.price_nano-b;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into old from v4_channel_admin_private.agreements where id=p_request;
 if found then
  if row(old.order_id,old.proposer,old.kind,old.extension_days,old.buyer_principal,old.reason) is distinct from row(p_order,s,p_kind,p_days,b,btrim(p_reason)) then raise exception 'Request conflict';end if;return true;
 end if;
 if not v4_channel_admin_private.agreement_open(p_order,p_kind) then raise exception 'Order not eligible';end if;
 if (select count(*) from v4_channel_admin_private.agreements where order_id=p_order)>=10 then raise exception 'Agreement limit';end if;
 if exists(select 1 from v4_channel_admin_private.agreements a where a.order_id=p_order and a.expires_at>now() and not exists(select 1 from v4_channel_admin_private.agreement_decisions d where d.agreement_id=a.id) and not exists(select 1 from v4_channel_admin_private.agreement_votes v where v.agreement_id=a.id and not v.accepted)) then raise exception 'Existing open proposal';end if;
 insert into v4_channel_admin_private.agreements(id,order_id,proposer,kind,extension_days,buyer_principal,seller_principal,reason) values(p_request,p_order,s,p_kind,p_days,b,seller,btrim(p_reason));
 -- Proposer explicitly accepts the exact submitted terms.
 insert into v4_channel_admin_private.agreement_votes(agreement_id,side,request_id,accepted) values(p_request,s,p_request,true);
 return true;
end $fn$;
create or replace function v4_channel_admin_private.vote_agreement(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid,p_agreement uuid,p_request uuid,p_accept boolean)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare s text; a v4_channel_admin_private.agreements%rowtype; v v4_channel_admin_private.agreement_votes%rowtype;
begin
 s:=v4_channel_admin_private.appeal_identity(p_actor,p_session,p_id,p_verified_at,p_order);
 if p_request is null or p_accept is null then raise exception 'Invalid vote';end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into a from v4_channel_admin_private.agreements where id=p_agreement and order_id=p_order;
 if not found then raise exception 'Unknown proposal';end if;
 select * into v from v4_channel_admin_private.agreement_votes where agreement_id=a.id and side=s;
 if found then
  if row(v.request_id,v.accepted) is distinct from row(p_request,p_accept) then raise exception 'Vote already recorded';end if;return true;
 end if;
 if a.expires_at<=clock_timestamp() or not v4_channel_admin_private.agreement_open(p_order,a.kind) or exists(select 1 from v4_channel_admin_private.agreement_decisions where agreement_id=a.id) then raise exception 'Proposal closed';end if;
 insert into v4_channel_admin_private.agreement_votes(agreement_id,side,request_id,accepted) values(a.id,s,p_request,p_accept);
 return true;
end $fn$;
create or replace function v4_channel_admin_private.decide_agreement(p_order uuid,p_agreement uuid,p_accept boolean,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=v4_channel_admin_private.require_aal2(); a v4_channel_admin_private.agreements%rowtype; old v4_channel_admin_private.agreement_decisions%rowtype; deadline timestamptz;
begin
 if p_order is null or p_agreement is null or p_accept is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid decision';end if;
 -- Follow the order -> execution lock order used by participants.
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 perform 1 from public.v4_offchain_delivery where order_id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into a from v4_channel_admin_private.agreements where id=p_agreement and order_id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 select * into old from v4_channel_admin_private.agreement_decisions where agreement_id=a.id;
 if found then
  if row(old.request_id,old.actor,old.accepted,old.reason) is distinct from row(p_request,actor,p_accept,btrim(p_reason)) then raise exception 'Already decided';end if;return true;
 end if;
 if p_accept then
  if a.expires_at<=clock_timestamp() or not v4_channel_admin_private.agreement_open(a.order_id,a.kind) or (select count(*) from v4_channel_admin_private.agreement_votes where agreement_id=a.id and accepted)<>2 then raise exception 'Both active consents required';end if;
  if a.kind='split' then raise exception 'Legacy escrow does not support split payout';end if;
  deadline:=v4_channel_admin_private.delivery_deadline(a.order_id)+make_interval(days=>a.extension_days);
 end if;
 insert into v4_channel_admin_private.agreement_decisions(agreement_id,request_id,actor,accepted,reason,new_deadline) values(a.id,p_request,actor,p_accept,btrim(p_reason),deadline);
 return true;
end $fn$;
create or replace function v4_channel_admin_private.agreement_rows(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select jsonb_build_object('deadline',v4_channel_admin_private.delivery_deadline(p_order),'proposals',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
 select a.id,a.kind,a.proposer,a.extension_days,a.buyer_principal::text,a.seller_principal::text,a.reason,a.created_at,a.expires_at,
 (select accepted from v4_channel_admin_private.agreement_votes where agreement_id=a.id and side='buyer') as buyer_accept,
 (select accepted from v4_channel_admin_private.agreement_votes where agreement_id=a.id and side='seller') as seller_accept,
 k.accepted as approved,k.reason as decision_reason,k.new_deadline
 from v4_channel_admin_private.agreements a left join v4_channel_admin_private.agreement_decisions k on k.agreement_id=a.id where a.order_id=p_order order by a.created_at desc limit 10)x),'[]'::jsonb))
$fn$;
create or replace function v4_channel_admin_private.customer_agreements(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
begin perform v4_channel_admin_private.appeal_identity(p_actor,p_session,p_id,p_verified_at,p_order);return v4_channel_admin_private.agreement_rows(p_order);end $fn$;
create or replace function v4_channel_admin_private.admin_agreements(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin perform v4_channel_admin_private.require_admin();return v4_channel_admin_private.agreement_rows(p_order);end $fn$;
create or replace function public.v4_offchain_propose_agreement(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid,p_request uuid,p_kind text,p_days integer,p_buyer text,p_reason text) returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.propose_agreement(p_actor,p_session,p_id,p_verified_at,p_order,p_request,p_kind,p_days,p_buyer,p_reason) $fn$;
create or replace function public.v4_offchain_vote_agreement(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid,p_agreement uuid,p_request uuid,p_accept boolean) returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.vote_agreement(p_actor,p_session,p_id,p_verified_at,p_order,p_agreement,p_request,p_accept) $fn$;
create or replace function public.v4_offchain_customer_agreements(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid) returns jsonb language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.customer_agreements(p_actor,p_session,p_id,p_verified_at,p_order) $fn$;
create or replace function public.v4_channel_admin_agreements(p_order uuid) returns jsonb language sql stable security invoker set search_path='' as $fn$ select v4_channel_admin_private.admin_agreements(p_order) $fn$;
create or replace function public.v4_channel_admin_decide_agreement(p_order uuid,p_agreement uuid,p_accept boolean,p_reason text,p_request uuid) returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.decide_agreement(p_order,p_agreement,p_accept,p_reason,p_request) $fn$;
revoke all on function v4_channel_admin_private.delivery_deadline(uuid),v4_channel_admin_private.agreement_open(uuid,text),v4_channel_admin_private.agreement_rows(uuid),v4_channel_admin_private.propose_agreement(uuid,uuid,text,timestamptz,uuid,uuid,text,integer,text,text),v4_channel_admin_private.vote_agreement(uuid,uuid,text,timestamptz,uuid,uuid,uuid,boolean),v4_channel_admin_private.customer_agreements(uuid,uuid,text,timestamptz,uuid),v4_channel_admin_private.admin_agreements(uuid),v4_channel_admin_private.decide_agreement(uuid,uuid,boolean,text,uuid),public.v4_offchain_propose_agreement(uuid,uuid,text,timestamptz,uuid,uuid,text,integer,text,text),public.v4_offchain_vote_agreement(uuid,uuid,text,timestamptz,uuid,uuid,uuid,boolean),public.v4_offchain_customer_agreements(uuid,uuid,text,timestamptz,uuid),public.v4_channel_admin_agreements(uuid),public.v4_channel_admin_decide_agreement(uuid,uuid,boolean,text,uuid) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.propose_agreement(uuid,uuid,text,timestamptz,uuid,uuid,text,integer,text,text),v4_channel_admin_private.vote_agreement(uuid,uuid,text,timestamptz,uuid,uuid,uuid,boolean),v4_channel_admin_private.customer_agreements(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_propose_agreement(uuid,uuid,text,timestamptz,uuid,uuid,text,integer,text,text),public.v4_offchain_vote_agreement(uuid,uuid,text,timestamptz,uuid,uuid,uuid,boolean),public.v4_offchain_customer_agreements(uuid,uuid,text,timestamptz,uuid) to service_role;
grant execute on function v4_channel_admin_private.admin_agreements(uuid),v4_channel_admin_private.decide_agreement(uuid,uuid,boolean,text,uuid),public.v4_channel_admin_agreements(uuid),public.v4_channel_admin_decide_agreement(uuid,uuid,boolean,text,uuid) to authenticated;
-- Legacy signatures are explicitly sealed; no parentless compatibility path.
create or replace function v4_channel_admin_private.decide_agreement(p_agreement uuid,p_accept boolean,p_reason text,p_request uuid)
returns boolean language plpgsql security invoker set search_path='' as $fn$
begin raise exception 'Parent order required' using errcode='42501';end $fn$;
create or replace function public.v4_channel_admin_decide_agreement(p_agreement uuid,p_accept boolean,p_reason text,p_request uuid)
returns boolean language plpgsql security invoker set search_path='' as $fn$
begin raise exception 'Parent order required' using errcode='42501';end $fn$;
revoke all on function v4_channel_admin_private.decide_agreement(uuid,boolean,text,uuid),public.v4_channel_admin_decide_agreement(uuid,boolean,text,uuid) from public,anon,authenticated,service_role;
commit;
