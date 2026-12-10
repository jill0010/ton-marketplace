begin;
set local role service_role;
do $$
declare w text:='0:'||repeat('a',64);r text:='0:'||repeat('b',64);a uuid:=gen_random_uuid();p uuid;ap uuid;expired integer;
begin
 perform public.ads_grant_credit(gen_random_uuid(),w,'gift',100000000,null,a,'Test credit');
 p:=public.ads_set_account_penalty(a,w,true,'Temporary fixture',1);
 if not (select frozen from public.ads_accounts where wallet_raw=w) then raise exception 'Not frozen';end if;
 begin perform public.ads_submit_campaign(w,'{"title":"New","description":"","target_url":"https://example.com","languages":["en"],"mode":"fixed","placement":"L1"}');raise exception 'Frozen bypass';exception when others then if sqlerrm<>'Frozen account' then raise;end if;end;
 ap:=public.ads_appeal_account_penalty(w,p,'Request a second review');
 begin perform public.ads_appeal_account_penalty(r,p,'Wrong wallet appeal');raise exception 'Wrong wallet bypass';exception when others then if sqlerrm<>'No active suspension' then raise;end if;end;
 perform public.ads_decide_account_penalty_appeal(a,ap,false,'Penalty upheld');
 if not (select frozen from public.ads_accounts where wallet_raw=w) then raise exception 'Rejected appeal thawed';end if;
 update public.ads_account_penalties set created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where id=p;
 -- Execute the mutating function in its own statement: a scalar subquery in
 -- the same expression can read the pre-expiry snapshot before the call.
 expired:=public.ads_expire_account_penalties(50);
 if expired<>1 then raise exception 'Expiry count: expected 1, got %',expired;end if;
 if (select frozen from public.ads_accounts where wallet_raw=w) is distinct from false then raise exception 'Expired account still frozen';end if;
 if not exists(select 1 from public.ads_account_penalties where id=p and ended_at is not null and end_reason='Temporary suspension expired') then raise exception 'Expiry evidence missing';end if;
 expired:=public.ads_expire_account_penalties(50);
 if expired<>0 then raise exception 'Repeated expiry must be idempotent';end if;
 p:=public.ads_set_account_penalty(a,w,true,'Permanent fixture',null);
 expired:=public.ads_expire_account_penalties(50);
 if expired<>0 or (select frozen from public.ads_accounts where wallet_raw=w) is distinct from true then raise exception 'Permanent penalty expired';end if;
 ap:=public.ads_appeal_account_penalty(w,p,'Request permanent review');
 perform public.ads_decide_account_penalty_appeal(a,ap,true,'Appeal granted');
 if (select frozen from public.ads_accounts where wallet_raw=w) or (select gift_nano from public.ads_accounts where wallet_raw=w)<>100000000 then raise exception 'Appeal or balance';end if;
 if jsonb_array_length(public.ads_account_penalty_snapshot(w)->'history')<>2 then raise exception 'History';end if;
 if has_table_privilege('anon','public.ads_account_penalties','SELECT') or has_function_privilege('authenticated','public.ads_set_account_penalty(uuid,text,boolean,text,integer)','EXECUTE') then raise exception 'Public privilege';end if;
end $$;
rollback;