begin;
set local role service_role;
do $$
declare w text:='0:'||repeat('a',64);a uuid:=gen_random_uuid();c uuid;b uuid:=gen_random_uuid();
begin
 perform public.ads_grant_credit(gen_random_uuid(),w,'gift',100000000,null,a,'Acceptance fixture');
 c:=public.ads_submit_campaign(w,'{"title":"Fixed acceptance","description":"","target_url":"https://example.org","languages":["zh"],"mode":"fixed","placement":"L1"}');
 perform public.ads_review_campaign(a,c,'approved');
 perform public.ads_configure_billing(a,true,0,0,10000000);
 begin perform public.ads_book_fixed_acceptance(b,c,w,2,20000000,a);raise exception 'Wrong amount accepted';exception when others then if sqlerrm<>'Invalid fixed acceptance amount' then raise;end if;end;
 if public.ads_book_fixed_acceptance(b,c,w,1,10000000,a) is distinct from true then raise exception 'Booking failed';end if;
 if public.ads_book_fixed_acceptance(b,c,w,1,10000000,a) is distinct from true then raise exception 'Replay failed';end if;
 begin perform public.ads_book_fixed_acceptance(gen_random_uuid(),c,w,1,10000000,a);raise exception 'Second booking accepted';exception when others then if sqlerrm<>'Fixed acceptance already used' then raise;end if;end;
 if (select count(*) from public.ads_fixed_bookings)<>1 or (select count(*) from public.ads_charges)<>1 or (select gift_nano from public.ads_accounts where wallet_raw=w)<>90000000 then raise exception 'Booking accounting';end if;
 if jsonb_array_length(public.ads_fixed_display('zh'))<>1 or jsonb_array_length(public.ads_fixed_display('en'))<>0 then raise exception 'Language display';end if;
 if has_function_privilege('authenticated','public.ads_book_fixed_acceptance(uuid,uuid,text,integer,bigint,uuid)','EXECUTE') or has_function_privilege('anon','public.ads_book_fixed_acceptance(uuid,uuid,text,integer,bigint,uuid)','EXECUTE') then raise exception 'Public RPC';end if;
end $$;
rollback;
