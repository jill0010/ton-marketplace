-- READ ONLY: fixed seven-table production-definition scope.
-- Do not run any SQL returned by the catalog. Never publish actual results.
-- No business table is read; no raw function body, unknown literal, custom role
-- identifier or real UUID leaves the database. Unknown expressions are blocked.
WITH target(name) AS (
 VALUES ('products'),('ton_proof_challenges'),('premium_orders'),('premium_payments'),
        ('premium_pricing'),('premium_order_logs'),('premium_delivery_logs')
), rel AS (
 SELECT c.oid,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity
 FROM target t JOIN pg_catalog.pg_namespace n ON n.nspname='public'
 JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=t.name
 WHERE c.relkind IN ('r','p')
), definitions AS (
 SELECT r.relname AS relation,'default'::text AS kind,a.attname AS name,
 pg_catalog.pg_get_expr(d.adbin,d.adrelid,false) AS raw,
 pg_catalog.jsonb_build_object('ordinal',a.attnum,'type',pg_catalog.format_type(a.atttypid,a.atttypmod),
   'not_null',a.attnotnull,'identity',a.attidentity,'generated',a.attgenerated) AS meta
 FROM rel r JOIN pg_catalog.pg_attribute a ON a.attrelid=r.oid
 LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
 WHERE a.attnum>0 AND NOT a.attisdropped
 UNION ALL
 SELECT r.relname,'constraint',k.conname,pg_catalog.pg_get_constraintdef(k.oid,false),
 pg_catalog.jsonb_build_object('type',k.contype,'validated',k.convalidated,
   'deferrable',k.condeferrable,'deferred',k.condeferred)
 FROM rel r JOIN pg_catalog.pg_constraint k ON k.conrelid=r.oid
 UNION ALL
 SELECT r.relname,'index',i.relname,pg_catalog.pg_get_indexdef(ix.indexrelid,0,false),
 pg_catalog.jsonb_build_object('valid',ix.indisvalid,'ready',ix.indisready,
   'unique',ix.indisunique,'primary',ix.indisprimary,
   'constraint_owned',EXISTS(SELECT 1 FROM pg_catalog.pg_constraint k
       WHERE k.conindid=ix.indexrelid AND k.conrelid=r.oid AND k.contype IN ('p','u','x')))
 FROM rel r JOIN pg_catalog.pg_index ix ON ix.indrelid=r.oid JOIN pg_catalog.pg_class i ON i.oid=ix.indexrelid
 UNION ALL
 SELECT r.relname,x.kind,p.polname,x.raw,
 pg_catalog.jsonb_build_object('command',p.polcmd,'permissive',p.polpermissive,
   'known_roles',COALESCE((SELECT pg_catalog.jsonb_agg(v ORDER BY v)
     FROM (SELECT CASE WHEN u=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(u) END AS v
       FROM pg_catalog.unnest(p.polroles) u) s WHERE v IN ('PUBLIC','anon','authenticated','service_role')),'[]'::jsonb),
   'unknown_role_count',(SELECT count(*) FROM pg_catalog.unnest(p.polroles) u
      WHERE u<>0 AND pg_catalog.pg_get_userbyid(u) NOT IN ('anon','authenticated','service_role')))
 FROM rel r JOIN pg_catalog.pg_policy p ON p.polrelid=r.oid
 CROSS JOIN LATERAL (VALUES ('policy_using',pg_catalog.pg_get_expr(p.polqual,p.polrelid,false)),
                            ('policy_check',pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid,false))) x(kind,raw)
 UNION ALL
 SELECT r.relname,'trigger',t.tgname,pg_catalog.pg_get_triggerdef(t.oid,false),
 pg_catalog.jsonb_build_object('enabled',t.tgenabled)
 FROM rel r JOIN pg_catalog.pg_trigger t ON t.tgrelid=r.oid AND NOT t.tgisinternal
), masked AS (
 SELECT d.*,
 pg_catalog.regexp_replace(raw,
   $rx$'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'(::uuid)?$rx$,
   $replacement$'00000000-0000-4000-8000-000000000000'::uuid$replacement$,'gi') AS sanitized
 FROM definitions d
), checked AS (
 SELECT m.*,
 -- The fixed allowlist contains structural enum/state literals from source,
 -- not arbitrary text, credentials, addresses, prices or customer values.
 pg_catalog.regexp_replace(sanitized,
 $rx$'(GRAM|TON|USDT|USDT_TRC20|USDT_TON|USDT_BEP20|USDT_ERC20|USDT_ETH|USDT_POL|USDT_BSC|USDT_TRX|USDC_ETH|USDC_Base|USDC_POL|ETH|TRX|POL|BSC|TRC20|BEP20|ERC20|mainnet|testnet|ton|trc20|bep20|erc20|listed|sold|delisted|hidden|archived|available|draft|active|inactive|cancelled|canceled|completed|delivered|pending|paid|processing|payment_submitted|payment_detected|exception|refund_requested|refund_pending|detected|unconfirmed|delivery_failed|delivery_confirmed|failed|expired|refunded|awaiting_payment|payment_confirmed|delivery_pending|manual_review|unverified|verified|confirmed|rejected|confirmed_by_admin|manual|escrow|fixed|fixed_price|auction|nft|telegram_username|telegram_number|telegram_gift|telegram_channel|username|phone_number|number|gift|channel|supergroup|premium|v3-mainnet|v4-mainnet|chain_version|month|quarter|half-year|year|1_month|3_months|6_months|12_months|object|array|\{\}|\[\]|00000000-0000-4000-8000-000000000000|)'$rx$,'','g') AS remaining
 FROM masked m
), classified AS (
 SELECT c.*,
 CASE WHEN raw IS NULL THEN 'absent'
 WHEN pg_catalog.length(raw)>8000 OR remaining IS NULL
   OR remaining !~ $rx$^[A-Za-z0-9_(),.:=<>!~+*/[:space:]\[\]-]*$$rx$
   OR remaining ~ '[A-Za-z0-9_]{40,}|[0-9]{5,}|--|/\*|\*/'
   OR (kind='default' AND remaining ~ '[0-9]{2,}')
   OR (kind='default' AND remaining ~* '(password|secret|token|wallet|address|key|current_setting|vault|http|pg_read)')
   THEN 'withheld'
 WHEN sanitized IS DISTINCT FROM raw THEN 'redacted'
 ELSE 'safe' END AS disposition
 FROM checked c
), predicate AS (
 SELECT pg_catalog.jsonb_build_object(
 'name','is_premium_admin','args',pg_catalog.pg_get_function_identity_arguments(p.oid),
 'returns',pg_catalog.pg_get_function_result(p.oid),'security_definer',p.prosecdef,
 'volatility',p.provolatile,'language',l.lanname,
 'empty_search_path',COALESCE(p.proconfig=ARRAY['search_path=""']::text[],false)
    OR COALESCE(p.proconfig=ARRAY['search_path=']::text[],false),
 'source_class',CASE WHEN l.lanname='sql' AND pg_catalog.regexp_replace(pg_catalog.lower(p.prosrc),'[[:space:]();]+','','g') ~
   $rx$^select(select)?auth\.uid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'::uuid$$rx$
 THEN 'auth_uid_equals_redacted_uuid'
 WHEN l.lanname='sql' AND pg_catalog.regexp_replace(pg_catalog.lower(p.prosrc),'[[:space:]();]+','','g') ~
   $rx$^select(select)?(public\.)?v4_ops_legacy_root_access(true|false)$$rx$
 THEN 'delegates_legacy_root_access_review_required'
 ELSE 'withheld' END,
 'source_digest',pg_catalog.md5(p.prosrc),
 'access',pg_catalog.jsonb_build_object('anon',pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE'),
 'authenticated',pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE'),
 'service_role',pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
 ) evidence
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 JOIN pg_catalog.pg_language l ON l.oid=p.prolang
 WHERE n.nspname='public' AND p.proname='is_premium_admin' AND p.pronargs=0 AND p.prokind='f'
)
SELECT pg_catalog.jsonb_build_object('format',1,
 'relations',COALESCE((SELECT pg_catalog.jsonb_object_agg(relname,
  pg_catalog.jsonb_build_object('kind',relkind,'rls',relrowsecurity,'force_rls',relforcerowsecurity)) FROM rel),'{}'::jsonb),
 'definitions',COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
  'relation',relation,'kind',kind,'name',name,'meta',meta,'status',disposition,
  'digest',pg_catalog.md5(raw),'definition',CASE WHEN disposition IN ('safe','redacted') THEN sanitized ELSE NULL END
 ) ORDER BY relation,kind,name) FROM classified),'[]'::jsonb),
 'predicate',COALESCE((SELECT pg_catalog.jsonb_agg(evidence) FROM predicate),'[]'::jsonb)
) AS snapshot;
