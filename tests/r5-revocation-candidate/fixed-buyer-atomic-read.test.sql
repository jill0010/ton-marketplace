-- REVIEW ONLY: rollback-only SQL candidate in the existing canonical-wallet CI DB.
-- Uses original order/intent/receipt migrations; auth session/catalog rows are synthetic.
-- No production installation, runtime wiring, intent creation RPC or payment authority.
\set ON_ERROR_STOP on
begin;
do $guard$ begin
 if current_database()<>'wallet_identity_test' or current_user<>'postgres' then raise exception 'not disposable wallet identity lab'; end if;
end $guard$;
set local lock_timeout='5s';
set local statement_timeout='30s';
alter table auth.users add column is_anonymous boolean not null default false;
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),aal text not null,not_after timestamptz);
create table public.products(id uuid primary key);
\ir ../../supabase/migrations/20261204050000_add_marketplace_v3_mainnet_order_projection.sql
\ir ../../supabase/migrations/20261206210000_s09_mainnet_purchase_intents.sql
create schema r6_fixed_buyer_review;
revoke all on schema r6_fixed_buyer_review from public,anon,authenticated,service_role;
create role r6_fixed_buyer_reader nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
grant usage on schema auth,private,public,r6_fixed_buyer_review to r6_fixed_buyer_reader;
-- Lock-only grants; a non-login owner cannot write these protected rows.
do $acl$ declare r text; c text; begin
 for r,c in select * from (values
 ('auth.users','id'),('auth.sessions','id'),
 ('private.wallet_identity_sessions','auth_user_id'),('private.wallet_identities','id'),
 ('public.marketplace_v3_mainnet_purchase_intents','id'),('public.marketplace_v3_mainnet_orders','id'),
 ('public.marketplace_v3_mainnet_receipts','id')) as x(relation_name,lock_column)
 loop
  execute format('alter table %s enable row level security',r);
  execute format('grant select,update(%I) on %s to r6_fixed_buyer_reader',c,r);
  execute format('create policy r6_buyer_review_read on %s for select to r6_fixed_buyer_reader using(true)',r);
  execute format('create policy r6_buyer_review_lock on %s for update to r6_fixed_buyer_reader using(true) with check(false)',r);
 end loop;
end $acl$;
-- Trusted JWT verifier supplies claims; no browser or service-side caller can
-- treat this synthetic positive as permission after the transaction ends.
create function r6_fixed_buyer_review.observe(
 a uuid,s uuid,level text,token_exp timestamptz,w uuid,wallet text,
 revision timestamptz,expiry timestamptz,catalog uuid,market text,product numeric,
 intent uuid,ord uuid
) returns boolean language plpgsql volatile security definer set search_path='' as $fn$
declare n timestamptz; native_exp timestamptz; proof_exp timestamptz;
 i public.marketplace_v3_mainnet_purchase_intents%rowtype;
 o public.marketplace_v3_mainnet_orders%rowtype;
begin
 if a is null or s is null or level is null or level not in ('aal1','aal2') or token_exp is null or w is null
 or wallet is null or wallet !~ '^0:[0-9a-f]{64}$' or revision is null or expiry is null or catalog is null
 or market is null or market !~ '^0:[0-9a-f]{64}$' or product is null or product<>trunc(product)
 or product not between 1 and 18446744073709551615 or intent is null or ord is null then return false; end if;
 -- Lock exact actor/native session, then actual canonical wallet rows.
 perform 1 from auth.users u where u.id=a and u.is_anonymous for share;
 if not found then return false; end if;
 select x.not_after into native_exp from auth.sessions x where x.id=s and x.user_id=a and x.aal=level for share;
 if not found then return false; end if;
 select p.proof_expires_at into proof_exp from private.wallet_identity_sessions p
 join private.wallet_identities q on q.id=p.wallet_identity_id
 where p.auth_user_id=a and q.id=w and q.network='-239' and q.raw_address=wallet
 and p.proof_verified_at=revision and (case when p.proof_expires_at='infinity'::timestamptz
 then '9999-12-31 23:59:59+00'::timestamptz else p.proof_expires_at end)=expiry
 for share of p,q;
 if not found then return false; end if;
 -- Match historical intent -> order lock ordering. An exclusive order row
 -- lock also serializes new receipt FK references; existing receipts lock below.
 select * into i from public.marketplace_v3_mainnet_purchase_intents x where x.id=intent for share;
 if not found or i.requester_id is distinct from a or i.catalog_product_id is distinct from catalog
 or i.network_global_id is distinct from -239 or i.marketplace_raw is distinct from market
 or i.chain_product_id is distinct from product or i.buyer_wallet_raw is distinct from wallet
 or i.bound_order_id is distinct from ord or i.state is distinct from 'observed' then return false; end if;
 select * into o from public.marketplace_v3_mainnet_orders x where x.id=ord for update;
 if not found or row(o.network_global_id,o.marketplace_raw,o.chain_product_id,o.buyer_wallet_raw,o.payment_query_id,o.price_nano,o.reserve_nano)
 is distinct from row(i.network_global_id,i.marketplace_raw,i.chain_product_id,i.buyer_wallet_raw,i.payment_query_id,i.price_nano,i.reserve_nano)
 then return false; end if;
 perform 1 from public.marketplace_v3_mainnet_receipts x where x.order_id=ord order by x.id for share;
 n:=clock_timestamp();
 -- Recheck wall clock after all waits. No finality claim; no data is changed.
 return token_exp>n and (native_exp is null or native_exp>n) and proof_exp>n and revision<=n;
end $fn$;
alter function r6_fixed_buyer_review.observe(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,uuid,uuid) owner to r6_fixed_buyer_reader;
revoke all on function r6_fixed_buyer_review.observe(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,uuid,uuid) from public,anon,authenticated,service_role;
grant usage on schema r6_fixed_buyer_review to service_role;
grant execute on function r6_fixed_buyer_review.observe(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,uuid,uuid) to service_role;
do $test$ declare
 a uuid:='fd000000-0000-4000-8000-000000000001'; b uuid:='fd000000-0000-4000-8000-000000000002';
 s uuid:='fd000000-0000-4000-8000-000000000003'; sb uuid:='fd000000-0000-4000-8000-000000000004';
 w uuid:='fd000000-0000-4000-8000-000000000005'; c uuid:='fd000000-0000-4000-8000-000000000006';
 i uuid:='fd000000-0000-4000-8000-000000000007'; o uuid:='fd000000-0000-4000-8000-000000000008';
 wa text:='0:'||repeat('f',63)||'1'; m text:='0:'||repeat('f',63)||'2';
 r timestamptz:=clock_timestamp()-interval '1 second'; exp timestamptz:='9999-12-31 23:59:59+00';
 deadline timestamptz:=clock_timestamp()+interval '1 hour'; p numeric:=9007199254740993;
 sig text:='r6_fixed_buyer_review.observe(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,uuid,uuid)';
begin
 insert into auth.users(id,is_anonymous) values(a,true),(b,true);
 insert into auth.sessions values(s,a,'aal1',deadline),(sb,b,'aal1',deadline);
 insert into private.wallet_identities(id,network,raw_address) values(w,'-239',wa);
 insert into private.wallet_identity_sessions(auth_user_id,wallet_identity_id,proof_verified_at,proof_expires_at,wallet_version) values(a,w,r,'infinity','V5R1');
 insert into public.products values(c);
 insert into public.marketplace_v3_mainnet_orders(id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,escrow_raw,price_nano,reserve_nano)
 values(o,m,10,p,11,wa,'0:'||repeat('b',64),'0:'||repeat('c',64),'0:'||repeat('d',64),1000000000,200000000);
 insert into public.marketplace_v3_mainnet_purchase_intents(id,catalog_product_id,requester_id,marketplace_raw,chain_product_id,buyer_wallet_raw,price_nano,payment_query_id,deadline_seconds,state,bound_order_id)
 values(i,c,a,m,p,wa,1000000000,11,2000000000,'observed',o);
 insert into public.marketplace_v3_mainnet_receipts(order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,tx_success)
 values(o,'payment_inbound',m,repeat('a',64),repeat('b',64),1,true);
 if has_function_privilege('anon',sig,'EXECUTE') or has_function_privilege('authenticated',sig,'EXECUTE') or not has_function_privilege('service_role',sig,'EXECUTE') then raise exception 'buyer observation ACL'; end if;
 set local role service_role;
 if r6_fixed_buyer_review.observe(a,s,'aal1',deadline,w,wa,r,exp,c,m,p,i,o) is distinct from true then raise exception 'exact synthetic observation denied';end if;
 if r6_fixed_buyer_review.observe(a,sb,'aal1',deadline,w,wa,r,exp,c,m,p,i,o) is distinct from false
 or r6_fixed_buyer_review.observe(b,sb,'aal1',deadline,w,wa,r,exp,c,m,p,i,o) is distinct from false
 or r6_fixed_buyer_review.observe(a,s,'aal2',deadline,w,wa,r,exp,c,m,p,i,o) is distinct from false
 or r6_fixed_buyer_review.observe(a,s,'aal1',clock_timestamp(),w,wa,r,exp,c,m,p,i,o) is distinct from false
 or r6_fixed_buyer_review.observe(a,s,'aal1',deadline,w,wa,r,exp,c,m,p-1,i,o) is distinct from false
 or r6_fixed_buyer_review.observe(a,s,'aal1',deadline,w,wa,r,exp,c,m,p,i,gen_random_uuid()) is distinct from false
 or r6_fixed_buyer_review.observe(a,s,'aal1',deadline,w,wa,r,exp,gen_random_uuid(),m,p,i,o) is distinct from false then raise exception 'substitution accepted'; end if;
 reset role;
 update private.wallet_identity_sessions set proof_verified_at=r+interval '1 microsecond' where auth_user_id=a;
 set local role service_role;
 if r6_fixed_buyer_review.observe(a,s,'aal1',deadline,w,wa,r,exp,c,m,p,i,o) is distinct from false then raise exception 'same-expiry stale revision accepted'; end if;
 reset role;
 delete from auth.sessions where id=s;
 set local role service_role;
 if r6_fixed_buyer_review.observe(a,s,'aal1',deadline,w,wa,r+interval '1 microsecond',exp,c,m,p,i,o) is distinct from false then raise exception 'revoked session accepted'; end if;
 reset role;
 if (select count(*) from public.marketplace_v3_mainnet_receipts where order_id=o)<>1 or not exists(select 1 from public.marketplace_v3_mainnet_orders where id=o and payment_state='unverified') then raise exception 'review mutated evidence'; end if;
end $test$;
rollback;
select 'PASS R6 E atomic read candidate: exact session/actor/AAL/wallet revision/intent/order, substitution and revocation denial, receipt unchanged, rollback';
