-- W03-B2: REVIEW ONLY. Install solely in a uniquely named disposable CI clone.
-- Original S09 intent table is used; never run on a deployed DB, never sign/pay.
\set ON_ERROR_STOP on
begin;
do $guard$ begin
 if current_database() !~ '^w03_buyer_write_[0-9a-f]{12}$'
 or current_user <> 'postgres'
 or to_regnamespace('r6_fixed_buyer_review') is null
 then raise exception 'not disposable W03-B2 lab'; end if;
end $guard$;

create schema w03_buyer_write_review;
revoke all on schema w03_buyer_write_review from public,anon,authenticated,service_role;
create role w03_buyer_writer nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
grant usage on schema auth,private,public,w03_buyer_write_review to w03_buyer_writer;

-- Explicit selected columns only. UPDATE(id) is required by PostgreSQL row
-- locks; the corresponding RLS policy NEVER permits changing protected rows.
grant select(id,is_anonymous) on auth.users to w03_buyer_writer;
grant select(id,user_id,aal,not_after) on auth.sessions to w03_buyer_writer;
grant select(id,network,raw_address) on private.wallet_identities to w03_buyer_writer;
grant select(auth_user_id,wallet_identity_id,proof_verified_at,proof_expires_at)
 on private.wallet_identity_sessions to w03_buyer_writer;
grant select(id,type,price,currency,status,delivery_mode,listing_kind,product_metadata,
 marketplace_contract_address,marketplace_product_id,nft_item_address,seller_wallet_raw)
 on public.products to w03_buyer_writer;
grant select(id,network_global_id,catalog_product_id,requester_id,marketplace_raw,
 chain_product_id,buyer_wallet_raw,price_nano,reserve_nano,payment_query_id,deadline_seconds,
 state,bound_order_id,created_at,observed_at)
 on public.marketplace_v3_mainnet_purchase_intents to w03_buyer_writer;
grant insert(network_global_id,catalog_product_id,requester_id,marketplace_raw,
 chain_product_id,buyer_wallet_raw,price_nano,reserve_nano,payment_query_id,deadline_seconds,
 state,created_at) on public.marketplace_v3_mainnet_purchase_intents to w03_buyer_writer;

do $acl$ declare r text; c text; begin
 for r,c in select * from (values
 ('auth.users','id'),('auth.sessions','id'),('private.wallet_identities','id'),
 ('private.wallet_identity_sessions','auth_user_id'),('public.products','id'),
 ('public.marketplace_v3_mainnet_purchase_intents','id')) as x(relation_name,lock_column)
 loop
  execute format('alter table %s enable row level security',r);
  execute format('grant update(%I) on %s to w03_buyer_writer',c,r);
  execute format('create policy w03_buyer_write_read on %s for select to w03_buyer_writer using(true)',r);
  execute format('create policy w03_buyer_write_lock on %s for update to w03_buyer_writer using(true) with check(false)',r);
 end loop;
end $acl$;
create policy w03_buyer_write_unsigned on public.marketplace_v3_mainnet_purchase_intents
 for insert to w03_buyer_writer with check
 (state='prepared' and network_global_id=-239 and reserve_nano=200000000 and bound_order_id is null and observed_at is null);

-- Normalize address only for matching an already verified, pinned listing.
-- Accept workchain 0 canonical raw and checksummed non-test-only friendly
-- encodings. This does not validate NFT ownership or certify a payment.
create function w03_buyer_write_review.mainnet_raw(v text)
returns text language plpgsql immutable strict set search_path='' as $fn$
declare b bytea; crc integer:=0; i integer; j integer;
begin
 if v ~ '^0:[0-9a-f]{64}$' then return v; end if;
 if v !~ '^[A-Za-z0-9_-]{48}$' then return null; end if;
 b:=decode(translate(v,'-_','+/'),'base64');
 if octet_length(b)<>36 or get_byte(b,0) not in (17,81) or get_byte(b,1)<>0 then return null; end if;
 for i in 0..33 loop
  crc:=crc # (get_byte(b,i)<<8);
  for j in 1..8 loop
   if (crc & 32768)<>0 then crc:=((crc<<1) # 4129) & 65535;
   else crc:=(crc<<1) & 65535; end if;
  end loop;
 end loop;
 if crc<>get_byte(b,34)*256+get_byte(b,35) then return null; end if;
 return '0:'||encode(substring(b from 3 for 32),'hex');
end $fn$;
alter function w03_buyer_write_review.mainnet_raw(text) owner to w03_buyer_writer;
revoke all on function w03_buyer_write_review.mainnet_raw(text) from public,anon,authenticated,service_role;

-- The caller is the trusted service-side JWT verifier and existing V3 release/
-- chain getter verifier, not a browser. Inputs are the original verified
-- claims and exact selected catalog snapshot, NOT arbitrary client asserts.
-- Only prepared unsigned V3 intents; no V4/signed quote, order/receipt changes,
-- payment eligibility, signing or broadcast authorization.
create function w03_buyer_write_review.prepare_unsigned(
 a uuid,s uuid,level text,token_exp timestamptz,w uuid,wallet text,
 revision timestamptz,expiry timestamptz,catalog uuid,market text,product numeric,
 price numeric,query_id numeric,deadline bigint,expected_catalog jsonb
) returns jsonb language plpgsql volatile security definer set search_path='' as $fn$
declare
 denied constant jsonb:=jsonb_build_object('outcome','denied','maySign',false,'mayBroadcast',false);
 native_exp timestamptz; proof_exp timestamptz; n timestamptz;
 c record; prior record; cand record; cnt integer:=0; recent bigint; new_id uuid;
 prior_id uuid; prior_query numeric; prior_deadline bigint; ts bigint;
begin
 -- Per-statement READ COMMITTED visibility is necessary after waiting for
 -- serialization locks. No stale transaction snapshot or unlocked fallback.
 if current_setting('transaction_isolation')<>'read committed'
 or a is null or s is null or level is null or level not in ('aal1','aal2')
 or token_exp is null or not isfinite(token_exp) or token_exp<=clock_timestamp()
 or w is null or wallet is null or wallet !~ '^0:[0-9a-f]{64}$'
 or revision is null or not isfinite(revision) or expiry is null or catalog is null
 or market is null or market !~ '^0:[0-9a-f]{64}$' or wallet=market
 or product is null or product<>trunc(product) or product not between 1 and 18446744073709551615
 or price is null or price<>trunc(price) or price not between 1 and 999999999999999999999999999999999999
 or query_id is null or query_id<>trunc(query_id) or query_id not between 1 and 4503599627370496
 or deadline is null or deadline not between 1 and 4294967295
 or expected_catalog is null or jsonb_typeof(expected_catalog)<>'object'
 or octet_length(expected_catalog::text)>65536 then return denied; end if;

 -- Actor lock serializes all same-actor preparation/rate checks. NO KEY
 -- UPDATE is compatible with FK KEY SHARE. Native auth session is exact.
 perform 1 from auth.users u where u.id=a and u.is_anonymous is true for no key update;
 if not found then return denied; end if;
 select x.not_after into native_exp from auth.sessions x
 where x.id=s and x.user_id=a and x.aal::text=level for share;
 if not found then return denied; end if;
 -- Match actual wallet reproof ordering (wallet identity before proof row).
 -- Wallet lock also serializes different anonymous actors sharing one wallet.
 perform 1 from private.wallet_identities q
 where q.id=w and q.network='-239' and q.raw_address=wallet for no key update;
 if not found then return denied; end if;
 select p.proof_expires_at into proof_exp from private.wallet_identity_sessions p
 where p.auth_user_id=a and p.wallet_identity_id=w and p.proof_verified_at=revision
 and (case when p.proof_expires_at='infinity'::timestamptz then '9999-12-31 23:59:59+00'::timestamptz
 else p.proof_expires_at end)=expiry for share;
 if not found then return denied; end if;

 select p.id,p.type,p.price,p.currency,p.status,p.delivery_mode,p.listing_kind,p.product_metadata,
 p.marketplace_contract_address,p.marketplace_product_id,p.nft_item_address,p.seller_wallet_raw into c
 from public.products p where p.id=catalog for share;
 if not found then return denied; end if;
 -- Exact snapshot as read by trusted server before chain verification; strings
 -- preserve numeric precision. Require V3 listed escrow fixed-price only.
 if jsonb_build_object('id',c.id,'type',c.type::text,'price',c.price::text,'currency',c.currency::text,
 'status',c.status::text,'delivery_mode',c.delivery_mode::text,'listing_kind',c.listing_kind::text,
 'product_metadata',c.product_metadata,'marketplace_contract_address',c.marketplace_contract_address,
 'marketplace_product_id',c.marketplace_product_id::text,'nft_item_address',c.nft_item_address,
 'seller_wallet_raw',c.seller_wallet_raw) is distinct from expected_catalog
 or c.type::text is null or c.type::text not in ('username','number','gift')
 or c.currency::text is distinct from 'TON' or c.status::text is distinct from 'listed'
 or c.delivery_mode::text is distinct from 'escrow'
 or c.listing_kind::text is null or c.listing_kind::text not in ('sale','fixed_price')
 or c.price is null or c.price*1000000000 is distinct from price
 or (c.product_metadata->>'chain_version' is not null and c.product_metadata->>'chain_version'<>'v3-mainnet')
 or c.product_metadata->>'v4_mainnet_product_id' is not null
 or c.product_metadata->>'v3_mainnet_product_id' is distinct from trunc(product)::text
 or w03_buyer_write_review.mainnet_raw(c.product_metadata->>'v3_mainnet_marketplace_address') is distinct from market
 or (c.marketplace_contract_address is not null and
     w03_buyer_write_review.mainnet_raw(c.marketplace_contract_address) is distinct from market)
 or (c.marketplace_product_id is not null and c.marketplace_product_id is distinct from product)
 or w03_buyer_write_review.mainnet_raw(c.nft_item_address) is null
 or w03_buyer_write_review.mainnet_raw(c.seller_wallet_raw) is null
 or w03_buyer_write_review.mainnet_raw(c.seller_wallet_raw)=wallet
 then return denied; end if;

 -- Do not reserve a listing. Only serialize competing requests of this actor
 -- or canonical buyer wallet, including actor/wallet switch. Existing observer
 -- intent->order ordering is retained: this writer never takes an order lock.
 -- Any retained recent prior which is not exactly recoverable is denied.
 n:=clock_timestamp();
 for cand in select i.id,i.network_global_id,i.catalog_product_id,i.requester_id,i.marketplace_raw,
 i.chain_product_id,i.buyer_wallet_raw,i.price_nano,i.reserve_nano,i.payment_query_id,
 i.deadline_seconds,i.state,i.bound_order_id,i.created_at,i.observed_at
 from public.marketplace_v3_mainnet_purchase_intents i
 where (i.catalog_product_id=catalog or (i.marketplace_raw=market and i.chain_product_id=product))
 and (i.requester_id=a or i.buyer_wallet_raw=wallet)
 and i.created_at>=n-interval '10 minutes' order by i.id for share
 loop
  cnt:=cnt+1; prior:=cand;
  if cnt>1 then return denied; end if;
 end loop;
 n:=clock_timestamp(); ts:=floor(extract(epoch from n))::bigint;
 if token_exp<=n or (native_exp is not null and native_exp<=n)
 or proof_exp<=n or revision>n then return denied; end if;
 if cnt=1 then
  if prior.requester_id is distinct from a or prior.buyer_wallet_raw is distinct from wallet
  or prior.network_global_id is distinct from -239 or prior.catalog_product_id is distinct from catalog
  or prior.marketplace_raw is distinct from market or prior.chain_product_id is distinct from product
  or prior.price_nano is distinct from price or prior.reserve_nano is distinct from 200000000
  or prior.state is distinct from 'prepared' or prior.bound_order_id is not null
  or prior.observed_at is not null or prior.deadline_seconds<=ts+30 then return denied; end if;
  prior_id:=prior.id; prior_query:=prior.payment_query_id; prior_deadline:=prior.deadline_seconds;
  return jsonb_build_object('outcome','recovered','intent_id',prior_id,'query_id',prior_query::text,
   'deadline_seconds',prior_deadline,'maySign',false,'mayBroadcast',false);
 end if;

 -- Cap recent new intents by either actor or wallet; repeated exact recovery
 -- above is not a new intent. Other independent buyers remain unaffected.
 select count(*) into recent from public.marketplace_v3_mainnet_purchase_intents i
 where (i.requester_id=a or i.buyer_wallet_raw=wallet) and i.created_at>=n-interval '10 minutes';
 if recent>=5 then return denied; end if;
 n:=clock_timestamp(); ts:=floor(extract(epoch from n))::bigint;
 if token_exp<=n or (native_exp is not null and native_exp<=n)
 or proof_exp<=n or revision>n or deadline<=ts+30 or deadline>ts+300 then return denied; end if;
 -- An INSERT may wait for a unique-index or other lock. Use a subtransaction
 -- so a late expiry rolls back the row, not just its response. Never delete
 -- an earlier intent. A query collision gives no other buyer's information.
 begin
  insert into public.marketplace_v3_mainnet_purchase_intents
   (network_global_id,catalog_product_id,requester_id,marketplace_raw,chain_product_id,
    buyer_wallet_raw,price_nano,reserve_nano,payment_query_id,deadline_seconds,state,created_at)
  values(-239,catalog,a,market,product,wallet,price,200000000,query_id,deadline,'prepared',clock_timestamp())
  on conflict(network_global_id,marketplace_raw,payment_query_id) do nothing returning id into new_id;
  if new_id is null then return denied; end if;
  n:=clock_timestamp(); ts:=floor(extract(epoch from n))::bigint;
  if token_exp<=n or (native_exp is not null and native_exp<=n)
  or proof_exp<=n or revision>n or deadline<=ts+30 then
   raise exception 'W03 late admission expired' using errcode='P0301';
  end if;
 exception when sqlstate 'P0301' then return denied;
 end;
 return jsonb_build_object('outcome','created','intent_id',new_id,'query_id',trunc(query_id)::text,
  'deadline_seconds',deadline,'maySign',false,'mayBroadcast',false);
end $fn$;
alter function w03_buyer_write_review.prepare_unsigned(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,numeric,numeric,bigint,jsonb) owner to w03_buyer_writer;
revoke all on function w03_buyer_write_review.prepare_unsigned(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,numeric,numeric,bigint,jsonb) from public,anon,authenticated,service_role;
grant usage on schema w03_buyer_write_review to service_role;
grant execute on function w03_buyer_write_review.prepare_unsigned(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,numeric,numeric,bigint,jsonb) to service_role;
commit;
