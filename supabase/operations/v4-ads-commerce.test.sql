-- Disposable PostgreSQL only; all fixture activity rolled back.
begin;
set local role service_role;
do $$
declare a text:='0:'||repeat('a',64);b text:='0:'||repeat('b',64);t text:='0:'||repeat('c',64);
 actor uuid:=gen_random_uuid();g uuid:=gen_random_uuid();p uuid:=gen_random_uuid();d jsonb;dep uuid;c uuid;c2 uuid;book uuid:=gen_random_uuid();v uuid;rr uuid;
begin
 perform public.ads_grant_credit(g,a,'gift',1000000000,null,actor,'Fixture gift');
 perform public.ads_grant_credit(g,a,'gift',1000000000,null,actor,'Fixture gift');
 if (select gift_nano from public.ads_accounts where wallet_raw=a)<>1000000000 then raise exception 'Gift replay';end if;
 perform public.ads_grant_credit(gen_random_uuid(),a,'coupon',500000000,now()+interval '1 day',actor,'Fixture coupon');
 d:=public.ads_prepare_deposit(a,t,5000000000,actor,p);dep:=(d->>'id')::uuid;
 if not public.ads_finalize_deposit(dep,a,t,5000000000,repeat('1',64),repeat('2',64),repeat('3',64),123,date_trunc('second',now())) then raise exception 'Deposit';end if;
 if not public.ads_finalize_deposit(dep,a,t,5000000000,repeat('1',64),repeat('2',64),repeat('3',64),123,date_trunc('second',now())) then raise exception 'Replay';end if;
 if (select paid_nano from public.ads_accounts where wallet_raw=a)<>5000000000 then raise exception 'Duplicate credit';end if;
 rr:=gen_random_uuid();
 if not public.ads_transfer_paid(rr,a,b,1000000000,actor,repeat('4',64)) or not public.ads_transfer_paid(rr,a,b,1000000000,actor,repeat('4',64)) then raise exception 'Transfer';end if;
 if (select paid_nano from public.ads_accounts where wallet_raw=b)<>1000000000 or (select lifetime_paid_nano from public.ads_accounts where wallet_raw=b)<>0 then raise exception 'Transfer accounting';end if;
 c:=public.ads_submit_campaign(a,'{"title":"Fixture","description":"","target_url":"https://example.com","languages":["en"],"mode":"fixed","placement":"L1"}');
 perform public.ads_review_campaign(actor,c,'approved');
 begin perform public.ads_book_fixed(book,c,a,2,2000000000,actor);raise exception 'Disabled billing accepted';exception when others then if sqlerrm='Disabled billing accepted' then raise;end if;end;
 update public.ads_billing_settings set enabled=true,fixed_daily_nano=1000000000,desktop_cpc_nano=10000000,mobile_cpc_nano=20000000 where id=1;
 if not public.ads_book_fixed(book,c,a,2,2000000000,actor) or not public.ads_book_fixed(book,c,a,2,2000000000,actor) then raise exception 'Book';end if;
 if (select paid_nano from public.ads_accounts where wallet_raw=a)<>3500000000 or (select gift_nano from public.ads_accounts where wallet_raw=a)<>0 or (select coupon_nano from public.ads_charges where id=book)<>500000000 then raise exception 'Allocation';end if;
 c2:=public.ads_submit_campaign(b,'{"title":"Conflict","description":"","target_url":"https://example.com","languages":["en"],"mode":"fixed","placement":"L1"}');
 perform public.ads_review_campaign(actor,c2,'approved');
 begin perform public.ads_book_fixed(gen_random_uuid(),c2,b,1,1000000000,actor);raise exception 'Overlap accepted';exception when others then if sqlerrm='Overlap accepted' then raise;end if;end;
 c2:=public.ads_submit_campaign(a,'{"title":"CPC","description":"","target_url":"https://example.com","languages":["ru"],"mode":"cpc","placement":"shared"}');
 perform public.ads_review_campaign(actor,c2,'approved');
 update public.ads_campaigns set daily_budget_nano=10000000,total_budget_nano=20000000 where id=c2;
 insert into public.ads_view_receipts(campaign_id,viewer_key,language,device,placement,price_nano,issued_at,visible_at) values(c2,repeat('5',64),'ru','desktop','L1',10000000,now()-interval '5 seconds',now()-interval '3 seconds') returning id into v;
 if not public.ads_bill_click(v,actor) or public.ads_bill_click(v,actor) then raise exception 'Click replay';end if;
 if (select paid_nano from public.ads_accounts where wallet_raw=a)<>3490000000 then raise exception 'Click charge';end if;
 if has_table_privilege('anon','public.ads_accounts','SELECT') or has_function_privilege('authenticated','public.ads_transfer_paid(uuid,text,text,bigint,uuid,text)','EXECUTE') then raise exception 'Public grant';end if;
end $$;
rollback;
