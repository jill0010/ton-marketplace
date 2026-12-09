begin;
-- Staged only. No existing invoice changes and no public release.
create table if not exists public.v4_premium_fast_policy(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 enabled_since timestamptz,
 max_order_micros bigint not null default 50000000 check(max_order_micros between 1000000 and 50000000),
 max_exposure_micros bigint not null default 500000000 check(max_exposure_micros between 1000000 and 500000000),
 confirmations integer not null default 6 check(confirmations between 6 and 64),
 check(max_order_micros<=max_exposure_micros),
 check(not enabled or enabled_since is not null)
);
insert into public.v4_premium_fast_policy(singleton) values(true) on conflict do nothing;
create table if not exists public.v4_premium_fast_receipts(
 invoice_id uuid primary key references public.v4_premium_stablecoin_invoices(id),
 event_id text not null unique check(event_id ~ '^0x[0-9a-f]{64}:[0-9]+$'),
 amount_micros bigint not null check(amount_micros between 1 and 50000000),
 block_number bigint not null check(block_number>0),
 block_hash text not null check(block_hash ~ '^0x[0-9a-f]{64}$'),
 confirmations integer not null check(confirmations between 6 and 64),
 state text not null default 'pending' check(state in ('pending','finalized','reorg')),
 accepted_at timestamptz not null default now(),
 last_checked_at timestamptz not null default now(),
 last_error boolean not null default false,
 next_check_at timestamptz not null default now(),
 lease_id uuid, leased_until timestamptz not null default now(),
 finalized_at timestamptz, reorg_at timestamptz, replacement_hash text,
 alert_sent_at timestamptz
);
create table if not exists public.v4_premium_fast_policy_audit(
 id uuid primary key default gen_random_uuid(), actor_id uuid not null, previous jsonb not null, updated jsonb not null, created_at timestamptz not null default now()
);
alter table public.v4_premium_fast_policy enable row level security;
alter table public.v4_premium_fast_receipts enable row level security;
alter table public.v4_premium_fast_policy_audit enable row level security;
revoke all on public.v4_premium_fast_policy,public.v4_premium_fast_receipts,public.v4_premium_fast_policy_audit from public,anon,authenticated;
grant select,insert,update on public.v4_premium_fast_policy,public.v4_premium_fast_receipts to service_role;
grant select,insert on public.v4_premium_fast_policy_audit to service_role;

create or replace function public.v4_premium_fast_available()
returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
 select not exists(select 1 from public.v4_premium_fast_receipts f where f.state='reorg' or (f.state='pending' and (f.last_error or f.last_checked_at<now()-interval '5 minutes')));
$$;
create or replace function public.v4_premium_fast_candidate(p_invoice uuid)
returns integer language sql stable security invoker set search_path=public,pg_temp as $$
 select p.confirmations from public.v4_premium_fast_policy p join public.v4_premium_stablecoin_invoices i on i.id=p_invoice
 where p.singleton and p.enabled and public.v4_premium_fast_available() and i.network='ETH' and i.currency in ('USDT','USDC')
 and i.created_at>=p.enabled_since and i.amount_micros<=p.max_order_micros
 and i.amount_micros+(select coalesce(sum(f.amount_micros),0) from public.v4_premium_fast_receipts f where f.state<>'finalized')<=p.max_exposure_micros
 and not exists(select 1 from public.v4_premium_stablecoin_receipts r where r.invoice_id=i.id);
$$;
-- Serialized under singleton lock. Existing strict promotion preserves all binding and replay checks.
create or replace function public.v4_promote_premium_fast_eth(p_invoice_id uuid,p_event_id text,p_evidence jsonb,p_block_number bigint,p_confirmations integer)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.v4_premium_fast_policy%rowtype;i public.v4_premium_stablecoin_invoices%rowtype; result uuid;
begin
 select * into p from public.v4_premium_fast_policy where singleton for update;
 if not found then return null;end if;
 select * into i from public.v4_premium_stablecoin_invoices where id=p_invoice_id for update;
 if not found or i.network<>'ETH' or i.currency not in ('USDT','USDC') then return null;end if;
 if public.v4_premium_fast_candidate(i.id) is distinct from p_confirmations or p_confirmations is null then return null;end if;
 if p_block_number is null or p_block_number<=0 or coalesce(p_evidence->>'blockHash','') !~ '^0x[0-9a-f]{64}$' or p_evidence->>'eventId' is distinct from p_event_id then raise exception 'invalid fast proof';end if;
 insert into public.v4_premium_fast_receipts(invoice_id,event_id,amount_micros,block_number,block_hash,confirmations)
 values(i.id,p_event_id,i.amount_micros,p_block_number,p_evidence->>'blockHash',p_confirmations);
 result:=public.v4_promote_premium_evm_payment(i.id,p_event_id,p_evidence);
 if result is distinct from i.id then raise exception 'fast promotion failed';end if;
 return result;
end $$;
-- Existing order transitions must not start/complete stale or reorganized payments;
-- refunds cannot proceed until the incoming transfer is finalized.
create or replace function public.v4_guard_premium_fast_order()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare f public.v4_premium_fast_receipts%rowtype;
begin
 if new.status is not distinct from old.status then return new;end if;
 select * into f from public.v4_premium_fast_receipts where invoice_id=new.id;
 if not found then return new;end if;
 if f.state='reorg' and new.status<>'exception' then raise exception 'reorganized payment quarantined';end if;
 if f.state='pending' and (new.status in ('refund_requested','refund_pending','refunded') or (new.status in ('processing','completed') and (f.last_error or f.last_checked_at<now()-interval '5 minutes'))) then raise exception 'fast receipt awaits reliable finality review';end if;
 return new;
end $$;
drop trigger if exists v4_guard_premium_fast_order on public.premium_orders;
create trigger v4_guard_premium_fast_order before update of status on public.premium_orders for each row execute function public.v4_guard_premium_fast_order();

-- Monitor runs independently of issuance; disabling fast acceptance never stops review.
create or replace function public.v4_claim_premium_fast_review()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare f public.v4_premium_fast_receipts%rowtype;k uuid;
begin
 select * into f from public.v4_premium_fast_receipts
 where (state='pending' or (state='reorg' and alert_sent_at is null)) and next_check_at<=now() and leased_until<=now()
 order by next_check_at,invoice_id limit 1 for update skip locked;
 if not found then return null;end if;
 k:=gen_random_uuid();
 update public.v4_premium_fast_receipts set lease_id=k,leased_until=now()+interval '2 minutes' where invoice_id=f.invoice_id;
 return jsonb_build_object('invoice',(select to_jsonb(i)||jsonb_build_object('amount_micros',i.amount_micros::text) from public.v4_premium_stablecoin_invoices i where id=f.invoice_id),'receipt',to_jsonb(f)||jsonb_build_object('block_number',f.block_number::text,'lease_id',k,'evidence',(select r.evidence from public.v4_premium_stablecoin_receipts r where r.invoice_id=f.invoice_id)));
end $$;
create or replace function public.v4_finish_premium_fast_review(p_invoice_id uuid,p_lease_id uuid,p_result text,p_canonical_hash text default null)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare f public.v4_premium_fast_receipts%rowtype; prior text;
begin
 -- Same lock ordering as acceptance; serialize reorg and budget changes.
 perform 1 from public.v4_premium_fast_policy where singleton for update;
 select status into prior from public.premium_orders where id=p_invoice_id for update;
 select * into f from public.v4_premium_fast_receipts where invoice_id=p_invoice_id and lease_id=p_lease_id and leased_until>now() for update;
 if not found then return false;end if;
 if f.state='reorg' then
  if p_result not in ('alerted','error') then return false;end if;
  update public.v4_premium_fast_receipts set alert_sent_at=case when p_result='alerted' then now() else alert_sent_at end,leased_until=now(),next_check_at=now()+interval '1 minute' where invoice_id=f.invoice_id;
  return true;
 end if;
 if f.state<>'pending' or p_result not in ('pending','finalized','reorg','error') then return false;end if;
 if p_result in ('pending','finalized') and p_canonical_hash is distinct from f.block_hash then raise exception 'review hash mismatch';end if;
 if p_result='reorg' and (p_canonical_hash is null or p_canonical_hash=f.block_hash or p_canonical_hash !~ '^0x[0-9a-f]{64}$') then raise exception 'invalid reorg proof';end if;
 update public.v4_premium_fast_receipts set state=case when p_result='error' then state else p_result end,
 last_error=p_result='error',last_checked_at=case when p_result='error' then last_checked_at else now() end,
 finalized_at=case when p_result='finalized' then now() else finalized_at end,
 reorg_at=case when p_result='reorg' then now() else reorg_at end,
 replacement_hash=case when p_result='reorg' then p_canonical_hash else replacement_hash end,
 leased_until=now(),next_check_at=case when p_result='reorg' then now() else now()+interval '1 minute' end
 where invoice_id=f.invoice_id;
 if p_result='reorg' then
  update public.v4_premium_fast_policy set enabled=false where singleton;
  update public.premium_payments set chain_status='exception' where order_id=f.invoice_id;
  update public.premium_orders set status='exception',updated_at=now() where id=f.invoice_id;
  insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
  values(f.invoice_id,null,'fast_payment_reorg',prior,'exception','Both safe canonical nodes report replacement block; fast acceptance paused. Delivery evidence retained.');
 end if;
 return true;
end $$;
create or replace function public.v4_admin_premium_fast_snapshot(p_actor uuid)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
begin
 if p_actor is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required';end if;
 return jsonb_build_object('policy',(select to_jsonb(p) from public.v4_premium_fast_policy p where singleton),'healthy',public.v4_premium_fast_available(),
 'exposureMicros',(select coalesce(sum(amount_micros),0)::text from public.v4_premium_fast_receipts where state<>'finalized'),
 'receipts',coalesce((select jsonb_agg(to_jsonb(x)) from (select invoice_id,state,last_checked_at,last_error,finalized_at,reorg_at,alert_sent_at from public.v4_premium_fast_receipts order by (state<>'finalized') desc,accepted_at desc limit 200) x),'[]'::jsonb));
end $$;
create or replace function public.v4_admin_premium_fast_settings(p_actor uuid,p_enabled boolean,p_max_order bigint,p_max_exposure bigint,p_confirmations integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare before_row public.v4_premium_fast_policy%rowtype;after_row public.v4_premium_fast_policy%rowtype;
begin
 if p_actor is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid or p_enabled is null or p_max_order is null or p_max_exposure is null or p_confirmations is null then raise exception 'invalid settings';end if;
 select * into before_row from public.v4_premium_fast_policy where singleton for update;
 if p_enabled and (not public.v4_premium_fast_available() or p_max_exposure<(select coalesce(sum(amount_micros),0) from public.v4_premium_fast_receipts where state<>'finalized')) then raise exception 'outstanding fast payment risk';end if;
 update public.v4_premium_fast_policy set enabled=p_enabled,enabled_since=case when p_enabled and not before_row.enabled then now() else enabled_since end,max_order_micros=p_max_order,max_exposure_micros=p_max_exposure,confirmations=p_confirmations where singleton returning * into after_row;
 insert into public.v4_premium_fast_policy_audit(actor_id,previous,updated) values(p_actor,to_jsonb(before_row),to_jsonb(after_row));
 return public.v4_admin_premium_fast_snapshot(p_actor);
end $$;
revoke all on function public.v4_premium_fast_available(),public.v4_premium_fast_candidate(uuid),public.v4_promote_premium_fast_eth(uuid,text,jsonb,bigint,integer),public.v4_guard_premium_fast_order(),public.v4_claim_premium_fast_review(),public.v4_finish_premium_fast_review(uuid,uuid,text,text),public.v4_admin_premium_fast_snapshot(uuid),public.v4_admin_premium_fast_settings(uuid,boolean,bigint,bigint,integer) from public,anon,authenticated;
grant execute on function public.v4_premium_fast_available(),public.v4_premium_fast_candidate(uuid),public.v4_promote_premium_fast_eth(uuid,text,jsonb,bigint,integer),public.v4_guard_premium_fast_order(),public.v4_claim_premium_fast_review(),public.v4_finish_premium_fast_review(uuid,uuid,text,text),public.v4_admin_premium_fast_snapshot(uuid),public.v4_admin_premium_fast_settings(uuid,boolean,bigint,bigint,integer) to service_role;
commit;
