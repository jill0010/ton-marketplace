-- Apply after v4-offchain-admin-trade.sql and v4-offchain-testnet-refunds.sql.
-- Queue a private buyer notification only after the existing receipt-authenticated
-- order closure. This never authorizes, replays, or changes a refund.
begin;
alter table v4_channel_admin_private.customer_notices
  drop constraint if exists customer_notices_kind_check;
alter table v4_channel_admin_private.customer_notices
  add constraint customer_notices_kind_check
  check(kind in ('appeal_received','appeal_accepted','appeal_rejected','seller_fault','fault_corrected','refund_completed'));
create or replace function v4_channel_admin_private.enqueue_verified_refund_notice()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if old.state is distinct from new.state and new.state='refunded'
    and exists (
      select 1 from public.v4_offchain_testnet_refunds r
      where r.order_id=new.id and r.network_global_id=-3
    )
    and new.buyer_telegram_id ~ '^[1-9][0-9]{0,19}$' then
   insert into v4_channel_admin_private.customer_notices(event_id,order_id,recipient_id,kind)
     values(new.id,new.id,new.buyer_telegram_id,'refund_completed')
     on conflict(event_id,kind) do nothing;
 end if;
 return new;
end $fn$;
revoke all on function v4_channel_admin_private.enqueue_verified_refund_notice()
  from public,anon,authenticated,service_role;
drop trigger if exists v4_channel_verified_refund_notice on public.v4_offchain_orders;
create trigger v4_channel_verified_refund_notice
 after update of state on public.v4_offchain_orders
 for each row execute function v4_channel_admin_private.enqueue_verified_refund_notice();
commit;
-- Intentionally no historical backfill. Previously settled orders and refunds
-- are never replayed or silently messaged as a side effect of this installation.
-- Existing outbox sender requires V4_OFFCHAIN_CUSTOMER_NOTICE_PILOT_ENABLED=true,
-- the exact pilot recipient allowlist, and an initiated Telegram Bot private chat.
