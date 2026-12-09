-- First production deposit: single use, exact wallet/amount from server configuration.
-- Install before enabling the independent acceptance gate. Existing public gate remains closed.
begin;
create function public.ads_acceptance_deposit_available(p_wallet text) returns boolean
language sql stable security invoker set search_path='' as $$
 select public.ads_deposit_ready() and not exists(select 1 from public.ads_deposits)
 and not exists(select 1 from public.ads_accounts where wallet_raw=p_wallet and frozen)
$$;
create function public.ads_prepare_acceptance_deposit(p_wallet text,p_treasury text,p_amount bigint,p_actor uuid,p_request uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 -- Serialize against ordinary deposit INSERTs, including concurrent acceptance requests.
 lock table public.ads_deposits in share row exclusive mode;
 if not public.ads_acceptance_deposit_available(p_wallet) then raise exception 'Single deposit acceptance already used or unavailable';end if;
 return public.ads_prepare_deposit(p_wallet,p_treasury,p_amount,p_actor,p_request);
end $$;
revoke all on function public.ads_acceptance_deposit_available(text),public.ads_prepare_acceptance_deposit(text,text,bigint,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ads_acceptance_deposit_available(text),public.ads_prepare_acceptance_deposit(text,text,bigint,uuid,uuid) to service_role;
commit;
