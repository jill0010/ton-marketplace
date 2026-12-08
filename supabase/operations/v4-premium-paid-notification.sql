begin;
create table if not exists public.v4_premium_paid_notification_leases(
 order_id uuid primary key references public.premium_orders(id),
 lease_id uuid not null,
 leased_until timestamptz not null,
 sent_at timestamptz
);
alter table public.v4_premium_paid_notification_leases enable row level security;
revoke all on public.v4_premium_paid_notification_leases from public,anon,authenticated;
grant select,insert,update on public.v4_premium_paid_notification_leases to service_role;
create or replace function public.v4_claim_premium_paid_notification(p_order_id uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.premium_orders%rowtype; p public.premium_payments%rowtype; l public.v4_premium_paid_notification_leases%rowtype; k uuid;
begin
 select * into o from public.premium_orders where id=p_order_id for update;
 if not found or o.status not in ('payment_detected','paid','processing','completed') then return null; end if;
 select * into p from public.premium_payments where order_id=o.id and chain_status='confirmed';
 if not found or not exists(select 1 from public.v4_premium_stablecoin_receipts where invoice_id=o.id) then return null; end if;
 if p.telegram_notified_at is not null then return jsonb_build_object('already_sent',true); end if;
 select * into l from public.v4_premium_paid_notification_leases where order_id=o.id for update;
 if found and l.sent_at is not null then return jsonb_build_object('already_sent',true); end if;
 if found and l.leased_until>now() then return null; end if;
 k:=gen_random_uuid();
 insert into public.v4_premium_paid_notification_leases(order_id,lease_id,leased_until)
 values(o.id,k,now()+interval '90 seconds')
 on conflict(order_id) do update set lease_id=excluded.lease_id,leased_until=excluded.leased_until;
 return jsonb_build_object('lease_id',k,'order_no',o.order_no,'recipient_username',o.recipient_username,'plan_name',o.plan_name,'amount',p.amount::text,'payment_method',o.payment_method,'tx_hash',p.tx_hash);
end $$;
create or replace function public.v4_finish_premium_paid_notification(p_order_id uuid,p_lease_id uuid,p_sent boolean)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.v4_premium_paid_notification_leases set leased_until=case when p_sent then now() else now()+interval '30 seconds' end,sent_at=case when p_sent then now() else null end
 where order_id=p_order_id and lease_id=p_lease_id and sent_at is null;
 if not found then return false; end if;
 if p_sent then update public.premium_payments set telegram_notified_at=coalesce(telegram_notified_at,now()) where order_id=p_order_id and chain_status='confirmed'; end if;
 return true;
end $$;
revoke all on function public.v4_claim_premium_paid_notification(uuid),public.v4_finish_premium_paid_notification(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.v4_claim_premium_paid_notification(uuid),public.v4_finish_premium_paid_notification(uuid,uuid,boolean) to service_role;
commit;
