-- New-business restriction only. No history rows, payment receipts, verifiers,
-- permits, or real-money switches are opened or rewritten by this increment.
-- The existing route state must already be closed (fail rather than discard state).
alter table public.v4_premium_stablecoin_routes
  add constraint v4_premium_ton_only_route_enabled check (network = 'TON' or not enabled);

create function public.v4_premium_ton_only_invoice_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if TG_OP = 'UPDATE' then
    if new.currency is not distinct from old.currency and new.network is not distinct from old.network then
      return new;
    end if;
    raise exception 'Premium invoice payment route is immutable' using errcode='23514';
  end if;
  if new.currency is distinct from 'USDT' or new.network is distinct from 'TON' then
    raise exception 'New Premium stablecoin invoices require USDT-TON' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.v4_premium_ton_only_invoice_guard() from public,anon,authenticated;
create trigger v4_premium_ton_only_invoice_guard
  before insert or update of currency,network on public.v4_premium_stablecoin_invoices
  for each row execute function public.v4_premium_ton_only_invoice_guard();

-- Legacy TRC20 checkout also writes directly to premium_orders. Block new
-- non-TON orders there, but allow the existing verified historical promotion
-- path to mirror a pre-existing invoice with the exact identity and paid state.
-- The existing promotion routines retain their payment-proof and replay checks.
create function public.v4_premium_ton_only_order_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if TG_OP = 'UPDATE' then
    if new.payment_method is not distinct from old.payment_method then return new; end if;
    raise exception 'Premium order payment method is immutable' using errcode='23514';
  end if;
  if new.payment_method in ('GRAM','USDT_TON') then return new; end if;
  if new.status = 'payment_detected' and new.paid_at is not null and exists (
    select 1 from public.v4_premium_stablecoin_invoices i
    where i.id=new.id and i.currency||'_'||i.network=new.payment_method
      and i.user_id=new.user_id and i.buyer_wallet=new.buyer_wallet
      and i.plan_id=new.plan_id and i.recipient_username=new.recipient_username
      and i.receiver=new.payment_address
  ) then return new; end if;
  raise exception 'New Premium orders require TON; historical invoices retain reconciliation' using errcode='23514';
end $$;
revoke all on function public.v4_premium_ton_only_order_guard() from public,anon,authenticated;
create trigger v4_premium_ton_only_order_guard
  before insert or update of payment_method on public.premium_orders
  for each row execute function public.v4_premium_ton_only_order_guard();
