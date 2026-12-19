-- Fixed-scope catalog evidence only; no application rows or function invocation.
-- No expressions or owner identifiers from outside this scope are disclosed in CI.
-- Raw metadata output belongs to the operator; never publish a hosted snapshot.
WITH target(schema_name, object_name) AS (
 VALUES
 ('auth','users'),('auth','sessions'),
 ('public','products'),('public','ton_proof_challenges'),
 ('public','premium_orders'),('public','premium_payments'),('public','premium_pricing'),
 ('public','premium_order_logs'),('public','premium_delivery_logs'),
 ('public','manual_product_orders'),('public','manual_product_order_logs'),
 ('private','wallet_identities'),('private','wallet_identity_sessions'),
 ('public','marketplace_v3_mainnet_orders'),('public','marketplace_v3_mainnet_receipts'),
 ('public','marketplace_v3_mainnet_settlement_progress'),('public','mainnet_s09_settlement_attempts'),
 ('public','mainnet_s09_wallet_submission_gate'),('public','marketplace_v3_mainnet_payment_proof_bindings'),
 ('public','marketplace_v3_mainnet_purchase_intents')
), relations AS (
 SELECT t.schema_name,t.object_name,c.oid,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relowner
 FROM target t
 JOIN pg_catalog.pg_namespace n ON n.nspname=t.schema_name
 JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=t.object_name
), function_target(schema_name, object_name) AS (
 VALUES
 ('public','is_premium_admin'),('public','admin_complete_manual_product_delivery'),
 ('public','expire_unpaid_manual_product_orders'),('public','confirm_manual_product_payment_verified'),
 ('public','bind_verified_ton_wallet_identity'),('public','get_current_ton_wallet_identity'),
 ('public','mainnet_s09_claim_wallet_submission'),('public','mainnet_s09_finalize_verified_payment'),
 ('public','mainnet_s09_bind_chain_order_intent'),('public','mainnet_s09_replace_expired_preparation'),
 ('public','mainnet_s09_finalize_verified_completed_order'),
 ('public','w03_v3_catalog_snapshot'),('public','w03_v3_prepare_unsigned'),('public','w03_v3_order_status_snapshot')
), functions AS (
 SELECT t.schema_name,t.object_name,p.oid,p.proowner,p.prosecdef,p.provolatile,p.prokind,
        pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
        pg_catalog.pg_get_function_result(p.oid) AS result
 FROM function_target t
 JOIN pg_catalog.pg_namespace n ON n.nspname=t.schema_name
 JOIN pg_catalog.pg_proc p ON p.pronamespace=n.oid AND p.proname=t.object_name
 WHERE p.prokind='f'
), role_set(role_name) AS (VALUES ('anon'),('authenticated'),('service_role')),
 relation_evidence AS (
 SELECT r.schema_name||'.'||r.object_name AS name,
 pg_catalog.jsonb_build_object(
 'kind',r.relkind,'rls',r.relrowsecurity,'force_rls',r.relforcerowsecurity,
 'owner',pg_catalog.pg_get_userbyid(r.relowner),
 'columns',COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'name',a.attname,'type',pg_catalog.format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,
   'identity',a.attidentity,'generated',a.attgenerated,
   'default_digest',pg_catalog.md5(pg_catalog.pg_get_expr(d.adbin,d.adrelid,false)),
   'acl_digest',pg_catalog.md5(COALESCE((SELECT pg_catalog.string_agg(
      pg_catalog.concat_ws(':',pg_catalog.pg_get_userbyid(x.grantor),
      CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END,
      x.privilege_type,x.is_grantable),',' ORDER BY x.grantor,x.grantee,x.privilege_type,x.is_grantable)
      FROM pg_catalog.aclexplode(a.attacl) x),''))
 ) ORDER BY a.attnum)
 FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
 WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped),'[]'::jsonb),
 'constraints',COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
 'name',k.conname,'type',k.contype,'validated',k.convalidated,
 'digest',pg_catalog.md5(pg_catalog.pg_get_constraintdef(k.oid,false))
 ) ORDER BY k.conname) FROM pg_catalog.pg_constraint k WHERE k.conrelid=r.oid),'[]'::jsonb),
 'indexes',COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
 'name',i.relname,'valid',ix.indisvalid,'unique',ix.indisunique,'ready',ix.indisready,
 'digest',pg_catalog.md5(pg_catalog.pg_get_indexdef(ix.indexrelid,0,false))
 ) ORDER BY i.relname) FROM pg_catalog.pg_index ix JOIN pg_catalog.pg_class i ON i.oid=ix.indexrelid WHERE ix.indrelid=r.oid),'[]'::jsonb),
 'policies',COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
 'name',p.polname,'command',p.polcmd,'permissive',p.polpermissive,
 'roles_digest',pg_catalog.md5(COALESCE((SELECT pg_catalog.string_agg(CASE WHEN u=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(u) END,',' ORDER BY CASE WHEN u=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(u) END) FROM pg_catalog.unnest(p.polroles) u),'')),
 'using_digest',pg_catalog.md5(pg_catalog.pg_get_expr(p.polqual,p.polrelid,false)),
 'check_digest',pg_catalog.md5(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid,false))
 ) ORDER BY p.polname) FROM pg_catalog.pg_policy p WHERE p.polrelid=r.oid),'[]'::jsonb),
 'triggers',COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
 'name',t.tgname,'enabled',t.tgenabled,'digest',pg_catalog.md5(pg_catalog.pg_get_triggerdef(t.oid,false))
 ) ORDER BY t.tgname) FROM pg_catalog.pg_trigger t WHERE t.tgrelid=r.oid AND NOT t.tgisinternal),'[]'::jsonb),
 'access',COALESCE((SELECT pg_catalog.jsonb_object_agg(s.role_name,pg_catalog.jsonb_build_object(
 'select',pg_catalog.has_table_privilege(s.role_name,r.oid,'SELECT'),
 'insert',pg_catalog.has_table_privilege(s.role_name,r.oid,'INSERT'),
 'update',pg_catalog.has_table_privilege(s.role_name,r.oid,'UPDATE'),
 'delete',pg_catalog.has_table_privilege(s.role_name,r.oid,'DELETE'),
 'truncate',pg_catalog.has_table_privilege(s.role_name,r.oid,'TRUNCATE'),
 'references',pg_catalog.has_table_privilege(s.role_name,r.oid,'REFERENCES'),
 'trigger',pg_catalog.has_table_privilege(s.role_name,r.oid,'TRIGGER'),
 'column_select',pg_catalog.has_any_column_privilege(s.role_name,r.oid,'SELECT'),
 'column_insert',pg_catalog.has_any_column_privilege(s.role_name,r.oid,'INSERT'),
 'column_update',pg_catalog.has_any_column_privilege(s.role_name,r.oid,'UPDATE'),
 'column_references',pg_catalog.has_any_column_privilege(s.role_name,r.oid,'REFERENCES'),
 'schema_usage',pg_catalog.has_schema_privilege(s.role_name,r.schema_name,'USAGE')
 )) FROM role_set s JOIN pg_catalog.pg_roles role ON role.rolname=s.role_name),'{}'::jsonb)
 ) AS evidence
 FROM relations r WHERE r.relkind IN ('r','p','v','m','f')
), function_evidence AS (
 SELECT f.schema_name||'.'||f.object_name||'('||f.arguments||')' AS name,
 pg_catalog.jsonb_build_object('returns',f.result,'owner',pg_catalog.pg_get_userbyid(f.proowner),
 'security_definer',f.prosecdef,'volatility',f.provolatile,
 'execute',COALESCE((SELECT pg_catalog.jsonb_object_agg(s.role_name,pg_catalog.has_function_privilege(s.role_name,f.oid,'EXECUTE')) FROM role_set s JOIN pg_catalog.pg_roles role ON role.rolname=s.role_name),'{}'::jsonb)
 ) AS evidence
 FROM functions f
)
SELECT pg_catalog.jsonb_build_object(
 'format',1,
 'relations',COALESCE((SELECT pg_catalog.jsonb_object_agg(name,evidence) FROM relation_evidence),'{}'::jsonb),
 'functions',COALESCE((SELECT pg_catalog.jsonb_object_agg(name,evidence) FROM function_evidence),'{}'::jsonb),
 'unexpected_relation_kinds',COALESCE((SELECT pg_catalog.jsonb_object_agg(schema_name||'.'||object_name,relkind) FROM relations WHERE relkind NOT IN ('r','p','v','m','f')),'{}'::jsonb)
 ) AS snapshot;
