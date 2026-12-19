-- W03-B3-Read candidate: exact V3 read snapshot; no write or settlement authority.
-- Physical schema, ACL, lock order and PostgREST review required before separately approved deployment.
BEGIN;
SET LOCAL search_path=pg_catalog;
DO $preflight$
DECLARE r record; attr record; rel oid;
BEGIN
 IF current_setting('server_version_num')::integer<150000
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='w03_v3_status_reader')
 THEN RAISE EXCEPTION 'W03 read: incompatible version or existing role'; END IF;
 FOR r IN SELECT * FROM (VALUES
  ('auth.users',ARRAY['id']::text[]),
  ('auth.sessions',ARRAY['id']::text[]),
  ('private.wallet_identities',ARRAY['id']::text[]),
  ('private.wallet_identity_sessions',ARRAY['auth_user_id']::text[]),
  ('public.marketplace_v3_mainnet_purchase_intents',ARRAY['id']::text[]),
  ('public.marketplace_v3_mainnet_orders',ARRAY['id']::text[]),
  ('public.marketplace_v3_mainnet_settlement_progress',ARRAY['network_global_id','marketplace_raw','chain_order_id']::text[]),
  ('public.marketplace_v3_mainnet_receipts',ARRAY['id']::text[])
 ) AS x(relation_name,keys) LOOP
  rel:=to_regclass(r.relation_name);
  IF rel IS NULL OR NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=rel
     AND c.relkind='r' AND c.relrowsecurity AND NOT c.relhassubclass)
  THEN RAISE EXCEPTION 'W03 read: missing plain RLS relation %',r.relation_name; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=rel AND c.contype='p'
     AND c.convalidated AND NOT c.condeferrable AND (SELECT array_agg(p.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute p ON p.attrelid=c.conrelid AND p.attnum=k.n)=r.keys)
  THEN RAISE EXCEPTION 'W03 read: missing exact primary key %',r.relation_name; END IF;
 END LOOP;
 FOR r IN SELECT * FROM (VALUES
  ('auth.users','id','uuid'),
  ('auth.users','is_anonymous','boolean'),
  ('auth.sessions','id','uuid'),
  ('auth.sessions','user_id','uuid'),
  ('auth.sessions','aal','label'),
  ('auth.sessions','not_after','timestamp with time zone'),
  ('private.wallet_identities','id','uuid'),
  ('private.wallet_identities','network','label'),
  ('private.wallet_identities','raw_address','label'),
  ('private.wallet_identity_sessions','auth_user_id','uuid'),
  ('private.wallet_identity_sessions','wallet_identity_id','uuid'),
  ('private.wallet_identity_sessions','proof_verified_at','timestamp with time zone'),
  ('private.wallet_identity_sessions','proof_expires_at','timestamp with time zone'),
  ('public.marketplace_v3_mainnet_purchase_intents','id','uuid'),
  ('public.marketplace_v3_mainnet_purchase_intents','requester_id','uuid'),
  ('public.marketplace_v3_mainnet_purchase_intents','network_global_id','integer'),
  ('public.marketplace_v3_mainnet_purchase_intents','marketplace_raw','text'),
  ('public.marketplace_v3_mainnet_purchase_intents','chain_product_id','numeric'),
  ('public.marketplace_v3_mainnet_purchase_intents','buyer_wallet_raw','text'),
  ('public.marketplace_v3_mainnet_purchase_intents','payment_query_id','numeric'),
  ('public.marketplace_v3_mainnet_purchase_intents','price_nano','numeric'),
  ('public.marketplace_v3_mainnet_purchase_intents','reserve_nano','numeric'),
  ('public.marketplace_v3_mainnet_purchase_intents','state','text'),
  ('public.marketplace_v3_mainnet_purchase_intents','bound_order_id','uuid'),
  ('public.marketplace_v3_mainnet_orders','id','uuid'),
  ('public.marketplace_v3_mainnet_orders','network_global_id','integer'),
  ('public.marketplace_v3_mainnet_orders','marketplace_raw','text'),
  ('public.marketplace_v3_mainnet_orders','chain_order_id','numeric'),
  ('public.marketplace_v3_mainnet_orders','chain_product_id','numeric'),
  ('public.marketplace_v3_mainnet_orders','payment_query_id','numeric'),
  ('public.marketplace_v3_mainnet_orders','price_nano','numeric'),
  ('public.marketplace_v3_mainnet_orders','reserve_nano','numeric'),
  ('public.marketplace_v3_mainnet_orders','buyer_wallet_raw','text'),
  ('public.marketplace_v3_mainnet_orders','seller_wallet_raw','text'),
  ('public.marketplace_v3_mainnet_orders','nft_item_raw','text'),
  ('public.marketplace_v3_mainnet_orders','payment_tx_hash','text'),
  ('public.marketplace_v3_mainnet_orders','nft_delivery_tx_hash','text'),
  ('public.marketplace_v3_mainnet_orders','payment_state','text'),
  ('public.marketplace_v3_mainnet_orders','nft_delivery_state','text'),
  ('public.marketplace_v3_mainnet_orders','reserve_state','text'),
  ('public.marketplace_v3_mainnet_orders','settlement_state','text'),
  ('public.marketplace_v3_mainnet_orders','updated_at','timestamp with time zone'),
  ('public.marketplace_v3_mainnet_settlement_progress','network_global_id','integer'),
  ('public.marketplace_v3_mainnet_settlement_progress','marketplace_raw','text'),
  ('public.marketplace_v3_mainnet_settlement_progress','chain_order_id','numeric'),
  ('public.marketplace_v3_mainnet_settlement_progress','stage','text'),
  ('public.marketplace_v3_mainnet_settlement_progress','statement_hash','text'),
  ('public.marketplace_v3_mainnet_settlement_progress','observed_at','timestamp with time zone'),
  ('public.marketplace_v3_mainnet_receipts','id','bigint'),
  ('public.marketplace_v3_mainnet_receipts','order_id','uuid'),
  ('public.marketplace_v3_mainnet_receipts','evidence_kind','text'),
  ('public.marketplace_v3_mainnet_receipts','account_raw','text'),
  ('public.marketplace_v3_mainnet_receipts','tx_hash','text'),
  ('public.marketplace_v3_mainnet_receipts','message_hash','text'),
  ('public.marketplace_v3_mainnet_receipts','lt','numeric'),
  ('public.marketplace_v3_mainnet_receipts','amount_nano','numeric'),
  ('public.marketplace_v3_mainnet_receipts','tx_success','boolean'),
  ('public.marketplace_v3_mainnet_receipts','recipient_finalized','boolean'),
  ('public.marketplace_v3_mainnet_receipts','block_seqno','bigint')
 ) AS x(relation_name,column_name,expected_type) LOOP
  SELECT t.typtype,a.atttypid::regtype::text AS name INTO attr FROM pg_attribute a
  JOIN pg_type t ON t.oid=a.atttypid WHERE a.attrelid=to_regclass(r.relation_name)
  AND a.attname=r.column_name AND NOT a.attisdropped;
  IF NOT FOUND OR NOT (attr.name=r.expected_type OR (r.expected_type='label' AND (attr.name IN('text','character varying') OR attr.typtype='e')))
  THEN RAISE EXCEPTION 'W03 read: incompatible column %.%',r.relation_name,r.column_name; END IF;
 END LOOP;
 FOR r IN SELECT * FROM (VALUES
  ('private.wallet_identities',ARRAY['network','raw_address']::text[]),
  ('public.marketplace_v3_mainnet_purchase_intents',ARRAY['bound_order_id']::text[]),
  ('public.marketplace_v3_mainnet_orders',ARRAY['network_global_id','marketplace_raw','chain_product_id']::text[]),
  ('public.marketplace_v3_mainnet_orders',ARRAY['network_global_id','marketplace_raw','chain_order_id']::text[])
 ) AS x(relation_name,keys) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass(r.relation_name)
    AND c.contype='u' AND c.convalidated AND NOT c.condeferrable AND (SELECT array_agg(p.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute p ON p.attrelid=c.conrelid AND p.attnum=k.n)=r.keys)
  THEN RAISE EXCEPTION 'W03 read: missing exact uniqueness %',r.relation_name; END IF;
 END LOOP;
 -- The order row UPDATE lock serializes new references via exact FKs.
 FOR r IN SELECT * FROM (VALUES
  ('public.marketplace_v3_mainnet_purchase_intents',ARRAY['bound_order_id']::text[],ARRAY['id']::text[]),
  ('public.marketplace_v3_mainnet_receipts',ARRAY['order_id']::text[],ARRAY['id']::text[]),
  ('public.marketplace_v3_mainnet_settlement_progress',ARRAY['network_global_id','marketplace_raw','chain_order_id']::text[],ARRAY['network_global_id','marketplace_raw','chain_order_id']::text[])
 ) AS x(relation_name,keys,referenced_keys) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass(r.relation_name)
   AND c.confrelid='public.marketplace_v3_mainnet_orders'::regclass AND c.contype='f' AND c.convalidated AND NOT c.condeferrable
   AND (SELECT array_agg(p.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute p ON p.attrelid=c.conrelid AND p.attnum=k.n)=r.keys AND (SELECT array_agg(p.attname::text ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute p ON p.attrelid=c.confrelid AND p.attnum=k.n)=r.referenced_keys)
  THEN RAISE EXCEPTION 'W03 read: missing exact projection FK %',r.relation_name; END IF;
 END LOOP;
END $preflight$;
create role w03_v3_status_reader nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
grant usage on schema auth,private,public to w03_v3_status_reader;
grant select(id,is_anonymous) on auth.users to w03_v3_status_reader;
grant select(id,user_id,aal,not_after) on auth.sessions to w03_v3_status_reader;
grant select(id,network,raw_address) on private.wallet_identities to w03_v3_status_reader;
grant select(auth_user_id,wallet_identity_id,proof_verified_at,proof_expires_at) on private.wallet_identity_sessions to w03_v3_status_reader;
grant select(id,requester_id,network_global_id,marketplace_raw,chain_product_id,buyer_wallet_raw,payment_query_id,price_nano,reserve_nano,state,bound_order_id) on public.marketplace_v3_mainnet_purchase_intents to w03_v3_status_reader;
grant select(id,network_global_id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,price_nano,reserve_nano,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,payment_tx_hash,nft_delivery_tx_hash,payment_state,nft_delivery_state,reserve_state,settlement_state,updated_at) on public.marketplace_v3_mainnet_orders to w03_v3_status_reader;
grant select(network_global_id,marketplace_raw,chain_order_id,stage,statement_hash,observed_at) on public.marketplace_v3_mainnet_settlement_progress to w03_v3_status_reader;
grant select(id,order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,amount_nano,tx_success,recipient_finalized,block_seqno) on public.marketplace_v3_mainnet_receipts to w03_v3_status_reader;
DO $acl$ DECLARE r record; c record; BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('auth.users',ARRAY['id','is_anonymous']::text[],'id'),
  ('auth.sessions',ARRAY['id','user_id','aal','not_after']::text[],'id'),
  ('private.wallet_identities',ARRAY['id','network','raw_address']::text[],'id'),
  ('private.wallet_identity_sessions',ARRAY['auth_user_id','wallet_identity_id','proof_verified_at','proof_expires_at']::text[],'auth_user_id'),
  ('public.marketplace_v3_mainnet_purchase_intents',ARRAY['id','requester_id','network_global_id','marketplace_raw','chain_product_id','buyer_wallet_raw','payment_query_id','price_nano','reserve_nano','state','bound_order_id']::text[],'id'),
  ('public.marketplace_v3_mainnet_orders',ARRAY['id','network_global_id','marketplace_raw','chain_order_id','chain_product_id','payment_query_id','price_nano','reserve_nano','buyer_wallet_raw','seller_wallet_raw','nft_item_raw','payment_tx_hash','nft_delivery_tx_hash','payment_state','nft_delivery_state','reserve_state','settlement_state','updated_at']::text[],'id'),
  ('public.marketplace_v3_mainnet_settlement_progress',ARRAY['network_global_id','marketplace_raw','chain_order_id','stage','statement_hash','observed_at']::text[],'network_global_id'),
  ('public.marketplace_v3_mainnet_receipts',ARRAY['id','order_id','evidence_kind','account_raw','tx_hash','message_hash','lt','amount_nano','tx_success','recipient_finalized','block_seqno']::text[],'id')
 ) AS x(relation_name,read_columns,lock_column) LOOP
  execute format('grant update(%I) on %s to w03_v3_status_reader',r.lock_column,r.relation_name);
  execute format('create policy w03_status_read on %s for select to w03_v3_status_reader using(true)',r.relation_name);
  execute format('create policy w03_status_lock on %s for update to w03_v3_status_reader using(true) with check(false)',r.relation_name);
  execute format('create policy w03_status_no_update on %s as restrictive for update to w03_v3_status_reader using(true) with check(false)',r.relation_name);
  IF has_table_privilege('w03_v3_status_reader',r.relation_name,'select,insert,update,delete,truncate,references,trigger')
  THEN RAISE EXCEPTION 'W03 read: excessive table ACL %',r.relation_name; END IF;
  FOR c IN SELECT attname::text AS name FROM pg_attribute WHERE attrelid=to_regclass(r.relation_name)
    AND attnum>0 AND NOT attisdropped LOOP
   IF (NOT c.name=ANY(r.read_columns) AND has_column_privilege('w03_v3_status_reader',r.relation_name,c.name,'select'))
   OR (c.name<>r.lock_column AND has_column_privilege('w03_v3_status_reader',r.relation_name,c.name,'update'))
   OR has_column_privilege('w03_v3_status_reader',r.relation_name,c.name,'insert,references')
   THEN RAISE EXCEPTION 'W03 read: excessive column ACL %.%',r.relation_name,c.name; END IF;
  END LOOP;
 END LOOP;
 IF has_schema_privilege('w03_v3_status_reader','public','create') OR has_schema_privilege('w03_v3_status_reader','auth','create')
 OR has_schema_privilege('w03_v3_status_reader','private','create') THEN RAISE EXCEPTION 'W03 read: excessive schema ACL'; END IF;
END $acl$;
-- Nonunique additive index; no historical row or RLS setting changes.
create index w03_v3_status_bound_requester_idx on public.marketplace_v3_mainnet_purchase_intents
 (requester_id,marketplace_raw,chain_product_id,buyer_wallet_raw) where bound_order_id is not null;

create function public.w03_v3_order_status_snapshot(
 a uuid,s uuid,level text,token_exp timestamptz,w uuid,wallet text,
 revision timestamptz,expiry timestamptz,market text,product numeric
) returns jsonb language plpgsql volatile security definer set search_path='' as $fn$
declare
 denied constant jsonb:=jsonb_build_object('outcome','denied');
 missing constant jsonb:=jsonb_build_object('outcome','not_found');
 native_exp timestamptz; proof_exp timestamptz; n timestamptz;
 i record; cand record; o record; cnt integer:=0; result jsonb;
begin
 if current_setting('transaction_isolation')<>'read committed'
 or a is null or s is null or level is null or level not in ('aal1','aal2')
 or token_exp is null or not isfinite(token_exp) or token_exp<=clock_timestamp()
 or w is null or wallet is null or wallet !~ '^0:[0-9a-f]{64}$'
 or revision is null or not isfinite(revision) or expiry is null
 or market is null or market not in ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:878c97aade95786b00574f1edea3b371664b71c9b4f81b3dd4903237ed36be40')
 or product is null or product<>trunc(product) or product not between 1 and 18446744073709551615
 then return denied; end if;
 -- Same actor -> session -> canonical wallet -> proof order as B3 writer.
 perform 1 from auth.users u where u.id=a and u.is_anonymous is true for share;
 if not found then return denied; end if;
 select x.not_after into native_exp from auth.sessions x
 where x.id=s and x.user_id=a and x.aal::text=level for share;
 if not found then return denied; end if;
 perform 1 from private.wallet_identities q
 where q.id=w and q.network::text='-239' and q.raw_address::text=wallet for share;
 if not found then return denied; end if;
 select p.proof_expires_at into proof_exp from private.wallet_identity_sessions p
 where p.auth_user_id=a and p.wallet_identity_id=w and p.proof_verified_at=revision
 and (case when p.proof_expires_at='infinity'::timestamptz then '9999-12-31 23:59:59+00'::timestamptz
 else p.proof_expires_at end)=expiry for share;
 if not found then return denied; end if;
 -- No cross-actor order probe. Prepared/unbound intent, other actor and
 -- index lag are indistinguishable. Intent -> order matches S09 binder.
 for cand in select x.id,x.requester_id,x.network_global_id,x.marketplace_raw,x.chain_product_id,x.buyer_wallet_raw,x.payment_query_id,x.price_nano,x.reserve_nano,x.state,x.bound_order_id
 from public.marketplace_v3_mainnet_purchase_intents x where x.requester_id=a and x.network_global_id=-239
 and x.marketplace_raw=market and x.chain_product_id=product and x.buyer_wallet_raw=wallet
 and x.bound_order_id is not null order by x.id for share
 loop
  cnt:=cnt+1; i:=cand;
  if cnt>1 then return denied; end if;
 end loop;
 if cnt=1 then
  if i.state is distinct from 'observed' then return denied; end if;
  select x.id,x.network_global_id,x.marketplace_raw,x.chain_order_id,x.chain_product_id,x.payment_query_id,x.price_nano,x.reserve_nano,x.buyer_wallet_raw,x.seller_wallet_raw,x.nft_item_raw,x.payment_tx_hash,x.nft_delivery_tx_hash,x.payment_state,x.nft_delivery_state,x.reserve_state,x.settlement_state,x.updated_at into o
  from public.marketplace_v3_mainnet_orders x where x.id=i.bound_order_id for update;
  if not found or row(o.network_global_id,o.marketplace_raw,o.chain_product_id,o.buyer_wallet_raw,
   o.payment_query_id,o.price_nano,o.reserve_nano)
   is distinct from row(i.network_global_id,i.marketplace_raw,i.chain_product_id,i.buyer_wallet_raw,
   i.payment_query_id,i.price_nano,i.reserve_nano) then return denied; end if;
  perform 1 from public.marketplace_v3_mainnet_settlement_progress x
   where x.network_global_id=-239 and x.marketplace_raw=market and x.chain_order_id=o.chain_order_id for share;
  perform 1 from public.marketplace_v3_mainnet_receipts x where x.order_id=o.id and
   x.evidence_kind in ('payment_inbound','nft_delivery','reserve_refund_receipt','seller_payout','platform_payout')
   order by x.id limit 33 for share;
  -- One MVCC statement reads dependent rows; exact numeric identity/amount/lt
  -- travel as text, not rounded PostgREST/JavaScript JSON numbers.
  select jsonb_build_object('outcome','found',
   'order',jsonb_build_object('id',o.id,'network_global_id',o.network_global_id,'marketplace_raw',o.marketplace_raw,'chain_order_id',o.chain_order_id::text,'chain_product_id',o.chain_product_id::text,'payment_query_id',o.payment_query_id::text,'price_nano',o.price_nano::text,'reserve_nano',o.reserve_nano::text,'buyer_wallet_raw',o.buyer_wallet_raw,'seller_wallet_raw',o.seller_wallet_raw,'nft_item_raw',o.nft_item_raw,'payment_tx_hash',o.payment_tx_hash,'nft_delivery_tx_hash',o.nft_delivery_tx_hash,'payment_state',o.payment_state,'nft_delivery_state',o.nft_delivery_state,'reserve_state',o.reserve_state,'settlement_state',o.settlement_state,'updated_at',o.updated_at),
   'intent',jsonb_build_object('id',i.id,'requester_id',i.requester_id,'network_global_id',i.network_global_id,'marketplace_raw',i.marketplace_raw,'chain_product_id',i.chain_product_id::text,'buyer_wallet_raw',i.buyer_wallet_raw,'payment_query_id',i.payment_query_id::text,'price_nano',i.price_nano::text,'reserve_nano',i.reserve_nano::text,'state',i.state,'bound_order_id',i.bound_order_id),
   'progress',(select jsonb_build_object('network_global_id',p.network_global_id,'marketplace_raw',p.marketplace_raw,'chain_order_id',p.chain_order_id::text,'stage',p.stage,'statement_hash',p.statement_hash,'observed_at',p.observed_at) from public.marketplace_v3_mainnet_settlement_progress p
    where p.network_global_id=-239 and p.marketplace_raw=market and p.chain_order_id=o.chain_order_id),
   'receipts',(select coalesce(jsonb_agg(jsonb_build_object('evidence_kind',r.evidence_kind,'account_raw',r.account_raw,'tx_hash',r.tx_hash,'message_hash',r.message_hash,'lt',r.lt::text,'amount_nano',r.amount_nano::text,'tx_success',r.tx_success,'recipient_finalized',r.recipient_finalized,'block_seqno',r.block_seqno) order by r.id),'[]'::jsonb)
    from (select x.id,x.order_id,x.evidence_kind,x.account_raw,x.tx_hash,x.message_hash,x.lt,x.amount_nano,x.tx_success,x.recipient_finalized,x.block_seqno from public.marketplace_v3_mainnet_receipts x where x.order_id=o.id
      and x.evidence_kind in ('payment_inbound','nft_delivery','reserve_refund_receipt','seller_payout','platform_payout')
      order by x.id limit 33) r))
   into result;
  if jsonb_array_length(result->'receipts')>32 then return denied; end if;
 else result:=missing;
 end if;
 n:=clock_timestamp();
 if token_exp<=n or (native_exp is not null and native_exp<=n) or proof_exp<=n or revision>n then return denied; end if;
 return result;
end $fn$;
alter function public.w03_v3_order_status_snapshot(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,text,numeric) owner to w03_v3_status_reader;
revoke all on function public.w03_v3_order_status_snapshot(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,text,numeric) from public,anon,authenticated,service_role;
grant execute on function public.w03_v3_order_status_snapshot(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,text,numeric) to service_role;
comment on function public.w03_v3_order_status_snapshot(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,text,numeric) is
 'Candidate read-only V3 exact actor/intent/order snapshot; no payment or finality authority.';
COMMIT;
