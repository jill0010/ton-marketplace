begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); st text:=repeat('A',43); v text:=repeat('B',43); n text:=repeat('C',43);
begin
 if not public.v4_telegram_login_start(a,s,st,v,n) then raise exception 'start';end if;
 if public.v4_telegram_login_finish_profile(a,s,st,'123','subject',null,'Name','https://cdn4.telesco.pe/file/example') then raise exception 'unclaimed';end if;
 perform public.v4_telegram_login_claim(a,s,st);
 if not public.v4_telegram_login_finish_profile(a,s,st,'123','subject',null,'Name','https://cdn4.telesco.pe/file/example') then raise exception 'finish';end if;
 if not exists(select 1 from public.v4_telegram_identities where session_id=s and picture_url='https://cdn4.telesco.pe/file/example') then raise exception 'photo';end if;
 if public.v4_telegram_login_finish_profile(a,s,st,'456','subject',null,'Name',null) then raise exception 'replay';end if;
 perform public.v4_telegram_login_start(a,s,st,v,n);
 perform public.v4_telegram_login_claim(a,s,st);
 if not public.v4_telegram_login_finish_profile(a,s,st,'456','subject',null,'Name','https://evil.example/file/a') then raise exception 'optional invalid photo blocks login';end if;
 if not exists(select 1 from public.v4_telegram_identities where session_id=s and telegram_id='456' and picture_url is null) then raise exception 'invalid or stale photo';end if;
 if has_function_privilege('authenticated','public.v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text)','EXECUTE') then raise exception 'grants';end if;
end $$;
rollback;
