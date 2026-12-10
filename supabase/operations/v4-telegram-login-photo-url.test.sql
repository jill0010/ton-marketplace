begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); st text:=repeat('A',43); v text:=repeat('B',43); n text:=repeat('C',43); photo text;
begin
 foreach photo in array array['https://t.me/i/userpic/320/abc_123.jpg','https://cdn5.telegram-cdn.org/file/abc.jpg','https://cdn4.telesco.pe/file/abc.jpg'] loop
  if not public.v4_telegram_login_start(a,s,st,v,n) then raise exception 'start';end if;
  perform public.v4_telegram_login_claim(a,s,st);
  if not public.v4_telegram_login_finish_profile(a,s,st,'123','subject',null,'Name',photo) then raise exception 'finish';end if;
  if not exists(select 1 from public.v4_telegram_identities where session_id=s and picture_url=photo) then raise exception 'photo not stored';end if;
 end loop;
 perform public.v4_telegram_login_start(a,s,st,v,n);
 perform public.v4_telegram_login_claim(a,s,st);
 if not public.v4_telegram_login_finish_profile(a,s,st,'123','subject',null,'Name','https://t.me.evil.example/i/userpic/320/a.jpg') then raise exception 'optional photo blocks login';end if;
 if not exists(select 1 from public.v4_telegram_identities where session_id=s and picture_url is null) then raise exception 'unsafe photo stored';end if;
end $$;
rollback;
