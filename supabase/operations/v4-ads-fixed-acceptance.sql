begin;
-- Same lock used by normal bookings. No second paid booking under first-acceptance gate.
create function public.ads_book_fixed_acceptance(p_id uuid,p_campaign uuid,p_wallet text,p_days integer,p_expected bigint,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_days is distinct from 1 or p_expected is distinct from 10000000::bigint then raise exception 'Invalid fixed acceptance amount';end if;
 perform pg_advisory_xact_lock(4817061204);
 if exists(select 1 from public.ads_fixed_bookings where id<>p_id) then raise exception 'Fixed acceptance already used';end if;
 return public.ads_book_fixed(p_id,p_campaign,p_wallet,p_days,p_expected,p_actor);
end $$;
revoke all on function public.ads_book_fixed_acceptance(uuid,uuid,text,integer,bigint,uuid) from public,anon,authenticated;
grant execute on function public.ads_book_fixed_acceptance(uuid,uuid,text,integer,bigint,uuid) to service_role;
commit;
