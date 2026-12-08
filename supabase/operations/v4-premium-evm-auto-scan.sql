begin;
create table if not exists public.v4_premium_evm_scan_state(
 invoice_id uuid primary key references public.v4_premium_stablecoin_invoices(id),
 lease_id uuid not null, leased_until timestamptz not null, next_scan_at timestamptz not null,
 attempts bigint not null default 0, last_failed boolean not null default false
);
alter table public.v4_premium_evm_scan_state enable row level security;
revoke all on public.v4_premium_evm_scan_state from public,anon,authenticated;
grant select,insert,update on public.v4_premium_evm_scan_state to service_role;
create or replace function public.v4_claim_premium_evm_scan()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare i public.v4_premium_stablecoin_invoices%rowtype; k uuid;
begin
 select x.* into i from public.v4_premium_stablecoin_invoices x
 left join public.v4_premium_evm_scan_state s on s.invoice_id=x.id
 where x.network in ('ETH','POL','BSC','Base','TRX','TON') and x.expires_at>now()-interval '7 days'
 and not exists(select 1 from public.v4_premium_stablecoin_receipts r where r.invoice_id=x.id)
 and (s.invoice_id is null or (s.leased_until<=now() and s.next_scan_at<=now()))
 order by coalesce(s.next_scan_at,x.created_at),x.id
 limit 1 for update of x skip locked;
 if not found then return null; end if;
 k:=gen_random_uuid();
 insert into public.v4_premium_evm_scan_state(invoice_id,lease_id,leased_until,next_scan_at)
 values(i.id,k,now()+interval '5 minutes',now())
 on conflict(invoice_id) do update set lease_id=excluded.lease_id,leased_until=excluded.leased_until;
 return to_jsonb(i)||jsonb_build_object('lease_id',k,'amount_micros',i.amount_micros::text);
end $$;
create or replace function public.v4_finish_premium_evm_scan(p_invoice_id uuid,p_lease_id uuid,p_failed boolean)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.v4_premium_evm_scan_state s set leased_until=now(),next_scan_at=now()+case when p_failed then interval '5 minutes' else interval '1 minute' end,attempts=attempts+1,last_failed=p_failed where s.invoice_id=p_invoice_id and s.lease_id=p_lease_id;
 return found;
end $$;
create or replace function public.v4_pending_premium_paid_notifications()
returns table(order_id uuid) language sql security invoker set search_path=public,pg_temp as $$
 select p.order_id from public.premium_payments p join public.v4_premium_stablecoin_receipts r on r.invoice_id=p.order_id
 left join public.v4_premium_paid_notification_leases l on l.order_id=p.order_id
 where p.chain_status='confirmed' and p.telegram_notified_at is null and (l.order_id is null or (l.sent_at is null and l.leased_until<=now()))
 order by p.created_at limit 3
$$;
revoke all on function public.v4_claim_premium_evm_scan(),public.v4_finish_premium_evm_scan(uuid,uuid,boolean),public.v4_pending_premium_paid_notifications() from public,anon,authenticated;
grant execute on function public.v4_claim_premium_evm_scan(),public.v4_finish_premium_evm_scan(uuid,uuid,boolean),public.v4_pending_premium_paid_notifications() to service_role;
commit;
