-- One explicit replacement of an expired, unpaid first acceptance intent.
-- The original intent remains immutable and remains visible to the finality observer.
begin;
create function public.ads_acceptance_replacement_available(p_prior uuid,p_wallet text,p_treasury text,p_amount bigint,p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select public.ads_deposit_ready()
 and (select count(*) from public.ads_deposits)=1
 and exists(select 1 from public.ads_deposits d where d.id=p_prior and d.wallet_raw=p_wallet and d.treasury_raw=p_treasury
 and d.amount_nano=p_amount and d.actor=p_actor and d.expires_at<=now()
 and d.tx_hash is null and d.message_hash is null and d.buyer_tx_hash is null and d.masterchain_seqno is null and d.paid_at is null)
 and not exists(select 1 from public.ads_ledger where request_id=p_prior)
 and not exists(select 1 from public.ads_accounts where wallet_raw=p_wallet and frozen)
$$;
create function public.ads_prepare_acceptance_replacement(p_prior uuid,p_wallet text,p_treasury text,p_amount bigint,p_actor uuid,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 lock table public.ads_deposits in share row exclusive mode;
 if not public.ads_acceptance_replacement_available(p_prior,p_wallet,p_treasury,p_amount,p_actor)
 then raise exception 'Replacement acceptance unavailable';end if;
 return public.ads_prepare_deposit(p_wallet,p_treasury,p_amount,p_actor,p_request);
end $$;
revoke all on function public.ads_acceptance_replacement_available(uuid,text,text,bigint,uuid),public.ads_prepare_acceptance_replacement(uuid,text,text,bigint,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ads_acceptance_replacement_available(uuid,text,text,bigint,uuid),public.ads_prepare_acceptance_replacement(uuid,text,text,bigint,uuid,uuid) to service_role;
commit;
