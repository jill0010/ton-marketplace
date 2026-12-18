-- Disposable CI only. Distinct narrow claim owner. No login, bypass or role membership.
begin;
create role r5_claim_owner nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
grant usage on schema public,v4_channel_admin_private to r5_claim_owner;
grant select on public.v4_telegram_login_challenges to r5_claim_owner;
grant update(claimed_at) on public.v4_telegram_login_challenges to r5_claim_owner;
create policy r5_claim_owner_read on public.v4_telegram_login_challenges for select to r5_claim_owner using(true);
create policy r5_claim_owner_claim on public.v4_telegram_login_challenges for update to r5_claim_owner using(claimed_at is null) with check(claimed_at is not null);
grant execute on function public.v4_telegram_login_claim(uuid,uuid,text),v4_channel_admin_private.r5_auth_session_live(uuid,uuid) to r5_claim_owner;
alter function public.r5_oauth_claim(uuid,uuid,text) owner to r5_claim_owner;
commit;
