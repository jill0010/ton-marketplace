begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); st text:=repeat('A',43); v text:=repeat('B',43); n text:=repeat('C',43);
begin
 if not public.v4_telegram_login_start(a,s,st,v,n) then raise exception 'start';end if;
 if public.v4_telegram_login_start(a,s,st,v,n) then raise exception 'rate limit';end if;
 if exists(select 1 from public.v4_telegram_login_claim(other,s,st)) then raise exception 'wrong actor';end if;
 if exists(select 1 from public.v4_telegram_login_claim(a,other,st)) then raise exception 'wrong session';end if;
 if exists(select 1 from public.v4_telegram_login_claim(a,s,repeat('D',43))) then raise exception 'wrong state';end if;
 if public.v4_telegram_login_finish(a,s,st,'123','subject',null,null) then raise exception 'unclaimed finish';end if;
 if not exists(select 1 from public.v4_telegram_login_claim(a,s,st) c where c.verifier=v and c.nonce=n) then raise exception 'claim';end if;
 if exists(select 1 from public.v4_telegram_login_claim(a,s,st)) then raise exception 'replay';end if;
 if not public.v4_telegram_login_finish(a,s,st,'123','subject','name','Name') then raise exception 'finish';end if;
 if public.v4_telegram_login_finish(a,s,st,'124','subject',null,null) then raise exception 'finish replay';end if;
 if not exists(select 1 from public.v4_telegram_identities where session_id=s and telegram_id='123') then raise exception 'identity';end if;
 perform public.v4_telegram_login_start(a,s,st,v,n);
 perform public.v4_telegram_login_claim(a,s,st);
 perform public.v4_telegram_login_logout(a,s);
 if public.v4_telegram_login_finish(a,s,st,'123','subject',null,null) then raise exception 'logout race';end if;
 if exists(select 1 from public.v4_telegram_identities where session_id=s) then raise exception 'logout';end if;
 perform public.v4_telegram_login_start(a,s,st,v,n);
 update public.v4_telegram_login_challenges set expires_at=now()-interval '1 second' where session_id=s;
 if exists(select 1 from public.v4_telegram_login_claim(a,s,st)) then raise exception 'expiry';end if;
 if has_table_privilege('anon','public.v4_telegram_identities','SELECT') or has_function_privilege('authenticated','public.v4_telegram_login_finish(uuid,uuid,text,text,text,text,text)','EXECUTE') then raise exception 'access grants';end if;
end $$;
rollback;
