begin;
-- Deliberately separate from legacy installers; isolated CI candidate only.
-- Do not apply to production or provision a LOGIN role without independent review.
create role v4_offchain_candidate_operator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema public,v4_channel_admin_private to v4_offchain_candidate_operator;
grant execute on function v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) to v4_offchain_candidate_operator;
-- Generic API service loses all downstream candidate table/RPC/sequence access.
revoke all on public.v4_offchain_chain_hash_claims,public.v4_offchain_chain_review_events,public.v4_offchain_order_candidates,public.v4_offchain_order_candidate_events,public.v4_offchain_candidate_delivery_evidence,public.v4_offchain_candidate_observer_claims,public.v4_offchain_candidate_notices,public.v4_offchain_candidate_notice_results from public,anon,authenticated,service_role;
revoke all on sequence public.v4_offchain_chain_review_events_event_id_seq,public.v4_offchain_order_candidate_events_event_id_seq from public,anon,authenticated,service_role;
revoke all on function public.v4_offchain_read_chain_review(uuid),public.v4_offchain_candidate_chain_matches(uuid,bigint,text),public.v4_offchain_read_order_candidate(uuid),public.v4_offchain_recover_order_candidate(uuid),public.v4_offchain_read_candidate_notice(uuid),public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text),public.v4_offchain_create_order_candidate(uuid,bigint,text),public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz),public.v4_offchain_reconcile_order_candidate(uuid,bigint,boolean),public.v4_offchain_prepare_candidate_notice(uuid,bigint,bigint,text),public.v4_offchain_record_candidate_notice_simulation(uuid,uuid,text),public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text) from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_chain_hash_claims,public.v4_offchain_chain_review_events,public.v4_offchain_order_candidates,public.v4_offchain_order_candidate_events,public.v4_offchain_candidate_delivery_evidence,public.v4_offchain_candidate_observer_claims,public.v4_offchain_candidate_notices,public.v4_offchain_candidate_notice_results to v4_offchain_candidate_operator;
grant select on public.v4_offchain_payment_attempts,public.v4_offchain_signing_jobs to v4_offchain_candidate_operator;
grant usage on sequence public.v4_offchain_chain_review_events_event_id_seq,public.v4_offchain_order_candidate_events_event_id_seq to v4_offchain_candidate_operator;
grant execute on function public.v4_offchain_read_chain_review(uuid),public.v4_offchain_candidate_chain_matches(uuid,bigint,text),public.v4_offchain_read_order_candidate(uuid),public.v4_offchain_recover_order_candidate(uuid),public.v4_offchain_read_candidate_notice(uuid),public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text),public.v4_offchain_create_order_candidate(uuid,bigint,text),public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz),public.v4_offchain_reconcile_order_candidate(uuid,bigint,boolean),public.v4_offchain_prepare_candidate_notice(uuid,bigint,bigint,text),public.v4_offchain_record_candidate_notice_simulation(uuid,uuid,text) to v4_offchain_candidate_operator;
create policy p37_operator_read on public.v4_offchain_chain_hash_claims for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_read on public.v4_offchain_chain_review_events for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_read on public.v4_offchain_order_candidates for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_read on public.v4_offchain_order_candidate_events for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_read on public.v4_offchain_candidate_delivery_evidence for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_read on public.v4_offchain_candidate_observer_claims for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_read on public.v4_offchain_candidate_notices for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_read on public.v4_offchain_candidate_notice_results for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_read on public.v4_offchain_payment_attempts for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_read on public.v4_offchain_signing_jobs for select to v4_offchain_candidate_operator using (true);
create policy p37_operator_append on public.v4_offchain_chain_hash_claims for insert to v4_offchain_candidate_operator with check (true);
create policy p37_operator_append on public.v4_offchain_chain_review_events for insert to v4_offchain_candidate_operator with check (true);
create policy p37_operator_append on public.v4_offchain_order_candidates for insert to v4_offchain_candidate_operator with check (true);
create policy p37_operator_append on public.v4_offchain_order_candidate_events for insert to v4_offchain_candidate_operator with check (true);
create policy p37_operator_append on public.v4_offchain_candidate_delivery_evidence for insert to v4_offchain_candidate_operator with check (true);
create policy p37_operator_append on public.v4_offchain_candidate_observer_claims for insert to v4_offchain_candidate_operator with check (true);
create policy p37_operator_append on public.v4_offchain_candidate_notices for insert to v4_offchain_candidate_operator with check (true);
create policy p37_operator_append on public.v4_offchain_candidate_notice_results for insert to v4_offchain_candidate_operator with check (true);
-- The operator can still append candidate metadata directly; it is a trusted
-- boundary, not a cryptographic database verifier. No role membership granted.
commit;
