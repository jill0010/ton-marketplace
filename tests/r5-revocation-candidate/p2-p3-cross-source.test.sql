-- Actual integrated source views and installed candidate role, rollback only.
begin;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values('-100990099','990099','fixtureledger','Fixture ledger');
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano)
values('f1000000-0000-4000-8000-000000000099',gen_random_uuid(),'-100990099','fixtureledger','990099','990100','0:'||repeat('a',64),'0:'||repeat('b',64),'fixturebuyer',100);
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at,state)
values('f1000000-0000-4000-8000-000000000099','-100990099',-3,'0:'||repeat('c',64),repeat('d',64),repeat('e',64),clock_timestamp(),'disputed');
do $verify$
declare v text;
begin
 if not exists(select 1 from v4_ops_private.attention_sources where module='channels' and source_ref='auto:channel:f1000000-0000-4000-8000-000000000099') then raise exception 'actual channel not projected to workspace';end if;
 if not exists(select 1 from public.v4_channel_order_links where order_id='f1000000-0000-4000-8000-000000000099' and asset_key='telegram:chat:-100990099' and network_global_id=-3) then raise exception 'actual channel not projected to namespaced ledger';end if;
 foreach v in array array['v4_channel_order_links','v4_trade_order_ledger','v4_nft_listing_identity','v4_nft_listing_conflicts'] loop
  if not exists(select 1 from pg_class where oid=to_regclass('public.'||v) and reloptions @> array['security_invoker=true']) or has_table_privilege('anon','public.'||v,'SELECT') or has_table_privilege('authenticated','public.'||v,'SELECT') then raise exception 'unsafe source view %',v;end if;
 end loop;
 if public.v4_offchain_group_trade_enabled() or public.v4_offchain_native_import_enabled() or exists(select 1 from public.v4_spot_rate_cache) then raise exception 'closed fixture gate changed';end if;
 if has_table_privilege('v4_offchain_candidate_operator','public.v4_offchain_orders','INSERT,UPDATE,DELETE') or has_table_privilege('v4_offchain_candidate_operator','public.v4_offchain_delivery','INSERT,UPDATE,DELETE') then raise exception 'candidate can mutate legacy trade';end if;
end $verify$;
set local role v4_offchain_candidate_operator;
do $deny$ begin
 begin perform 1 from public.v4_channel_order_links;raise exception 'candidate ledger scope leak';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
rollback;
select 'PASS actual cross-source channel attention and ledger, asset namespace, invoker views, role isolation and closed gates';
