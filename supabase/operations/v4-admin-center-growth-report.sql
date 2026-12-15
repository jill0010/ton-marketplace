BEGIN;
-- Read-only root operations report. All totals are lifetime, not sampled
-- from the 200-row review queue. No financial policy or ledger writes.
CREATE FUNCTION v4_ops_private.growth_report() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 WITH claims AS (
 SELECT c.campaign_id,c.source_kind,c.reward_kind,c.state,c.amount_nano,c.customer_wallet,
 g.claim_id AS posted
 FROM v4_ops_private.growth_reward_claims c LEFT JOIN v4_ops_private.growth_credits g ON g.claim_id=c.id
 ), credit AS (
 SELECT kind,count(*) AS n,coalesce(sum(amount_nano),0)::text AS credited,
 coalesce(sum(spent_nano),0)::text AS spent,coalesce(sum(reversed_nano),0)::text AS reversed
 FROM v4_ops_private.growth_credit_detail GROUP BY kind
 ), campaigns AS (
 SELECT k.id,k.title,k.event_kind,k.reward_kind,k.state,k.budget_nano::text AS budget_nano,
 count(c.campaign_id) AS claims,
 count(DISTINCT c.customer_wallet) FILTER (WHERE c.state<>'rejected') AS qualifying_customers,
 count(c.campaign_id) FILTER (WHERE c.state='pending') AS pending,
 count(c.campaign_id) FILTER (WHERE c.state='rejected') AS rejected,
 count(c.posted) AS credited,
 coalesce(sum(c.amount_nano) FILTER (WHERE c.state<>'rejected'),0)::text AS reserved_nano,
 coalesce(sum(c.amount_nano) FILTER (WHERE c.state='pending'),0)::text AS pending_nano,
 coalesce(sum(c.amount_nano) FILTER (WHERE c.state='reviewed' AND c.posted IS NULL),0)::text AS unposted_nano,
 coalesce(sum(c.amount_nano) FILTER (WHERE c.posted IS NOT NULL),0)::text AS credited_nano
 FROM v4_ops_private.growth_campaigns k LEFT JOIN claims c ON c.campaign_id=k.id GROUP BY k.id
 ), withdraw AS (
 SELECT w.state,count(*) AS n,coalesce(sum(w.amount_nano),0)::text AS amount_nano FROM v4_ops_private.growth_withdrawals w GROUP BY w.state
 )
 SELECT jsonb_build_object(
 'as_of',statement_timestamp(),
 'referrers',(SELECT count(*) FROM v4_ops_private.growth_referrers),
 'attributions',(SELECT count(*) FROM v4_ops_private.growth_attributions),
 'sources',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.source),'[]'::jsonb) FROM (SELECT source,count(*) AS n FROM v4_ops_private.growth_attributions GROUP BY source)x),
 'campaign_count',(SELECT count(*) FROM campaigns),
 'claim_count',(SELECT count(*) FROM claims),
 'qualified_customers',(SELECT count(DISTINCT customer_wallet) FROM claims WHERE state<>'rejected'),
 'pending_count',(SELECT count(*) FROM claims WHERE state='pending'),
 'rejected_count',(SELECT count(*) FROM claims WHERE state='rejected'),
 'credited_count',(SELECT count(*) FROM claims WHERE posted IS NOT NULL),
 'credit',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.kind),'[]'::jsonb) FROM credit x),
 'withdrawals',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.state),'[]'::jsonb) FROM withdraw x),
 'prepared_unverified',(SELECT count(*) FROM v4_ops_private.growth_payouts WHERE verified_at IS NULL),
 'verified_payouts',(SELECT count(*) FROM v4_ops_private.growth_payouts WHERE verified_at IS NOT NULL),
 'campaigns',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.title,x.id),'[]'::jsonb) FROM (SELECT * FROM campaigns ORDER BY title,id LIMIT 2000)x),
 'campaign_export_limit',2000
 )
$fn$;
CREATE FUNCTION public.v4_ops_growth_report() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN v4_ops_private.growth_report();
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.growth_report(),public.v4_ops_growth_report() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_growth_report() TO authenticated;
COMMIT;
