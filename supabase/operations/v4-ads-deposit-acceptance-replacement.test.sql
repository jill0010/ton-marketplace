begin;
set local role service_role;
do $$
declare w text:='0:'||repeat('a',64);t text:='0:'||repeat('b',64);a uuid:=gen_random_uuid();v jsonb;prior uuid;replacement uuid;old_exp timestamptz;
begin
 perform public.ads_deposit_heartbeat();
 v:=public.ads_prepare_acceptance_deposit(w,t,100000000,a,gen_random_uuid());
 prior:=(v->>'id')::uuid;
 if public.ads_acceptance_replacement_available(prior,w,t,100000000,a) then raise exception 'Live intent replacement';end if;
 update public.ads_deposits set created_at=now()-interval '20 minutes',expires_at=now()-interval '10 minutes' where id=prior;
 select expires_at into old_exp from public.ads_deposits where id=prior;
 if not public.ads_acceptance_replacement_available(prior,w,t,100000000,a) then raise exception 'Expired unpaid intent not available';end if;
 if public.ads_acceptance_replacement_available(prior,w,t,200000000,a) or public.ads_acceptance_replacement_available(prior,w,t,100000000,gen_random_uuid()) or public.ads_acceptance_replacement_available(gen_random_uuid(),w,t,100000000,a) then raise exception 'Wrong replacement scope';end if;
 update public.ads_deposits set tx_hash=repeat('c',64) where id=prior;
 if public.ads_acceptance_replacement_available(prior,w,t,100000000,a) then raise exception 'Confirmed intent replacement';end if;
 update public.ads_deposits set tx_hash=null where id=prior;
 v:=public.ads_prepare_acceptance_replacement(prior,w,t,100000000,a,gen_random_uuid());
 replacement:=(v->>'id')::uuid;
 if replacement=prior or v->>'created'<>'true' or (select count(*) from public.ads_deposits)<>2 then raise exception 'Replacement not created';end if;
 if (select expires_at from public.ads_deposits where id=prior)<>old_exp or exists(select 1 from public.ads_ledger) then raise exception 'Old evidence or accounting changed';end if;
 if public.ads_acceptance_replacement_available(prior,w,t,100000000,a) then raise exception 'Replacement reused';end if;
 begin perform public.ads_prepare_acceptance_replacement(prior,w,t,100000000,a,gen_random_uuid());raise exception 'Third intent allowed';
 exception when others then if sqlerrm<>'Replacement acceptance unavailable' then raise;end if;end;
 if has_function_privilege('anon','public.ads_prepare_acceptance_replacement(uuid,text,text,bigint,uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public.ads_acceptance_replacement_available(uuid,text,text,bigint,uuid)','EXECUTE') then raise exception 'Public grant';end if;
end $$;
rollback;
