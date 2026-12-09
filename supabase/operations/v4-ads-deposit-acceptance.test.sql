begin;
set local role service_role;
do $$
declare w text:='0:'||repeat('a',64);t text:='0:'||repeat('b',64);actor_id uuid:=gen_random_uuid();v jsonb;
begin
 if public.ads_acceptance_deposit_available(w) then raise exception 'Unready acceptance';end if;
 perform public.ads_deposit_heartbeat();
 if not public.ads_acceptance_deposit_available(w) then raise exception 'Ready acceptance missing';end if;
 v:=public.ads_prepare_acceptance_deposit(w,t,100000000,actor_id,gen_random_uuid());
 if v->>'created'<>'true' then raise exception 'First acceptance rejected';end if;
 if public.ads_acceptance_deposit_available(w) or public.ads_acceptance_deposit_available('0:'||repeat('c',64)) then raise exception 'Acceptance not consumed';end if;
 begin perform public.ads_prepare_acceptance_deposit(w,t,100000000,actor_id,gen_random_uuid());raise exception 'Second acceptance allowed';
 exception when others then if sqlerrm<>'Single deposit acceptance already used or unavailable' then raise;end if;end;
 if (select count(*) from public.ads_deposits)<>1 or exists(select 1 from public.ads_ledger) then raise exception 'Acceptance accounting';end if;
 if has_function_privilege('anon','public.ads_prepare_acceptance_deposit(text,text,bigint,uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public.ads_prepare_acceptance_deposit(text,text,bigint,uuid,uuid)','EXECUTE') then raise exception 'Public grant';end if;
end $$;
rollback;
