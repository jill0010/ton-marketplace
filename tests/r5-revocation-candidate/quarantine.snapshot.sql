-- Disposable CI only; same psql session as quarantine and assertions.
create temp table r5_before_proofs as select * from public.v4_offchain_test_wallet_proofs;
create temp table r5_before_challenges as select to_jsonb(c)-'revoked_at' as row_data from public.v4_offchain_test_wallet_challenges c;
create temp table r5_before_guards as select to_jsonb(g)-'closed_at' as row_data from v4_channel_admin_private.r5_session_guard g;
