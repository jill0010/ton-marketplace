begin;
set local role service_role;
do $fn$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); t timestamptz:=clock_timestamp();
begin
 insert into private.wallet_identities values(w,'-239','0:'||repeat('a',64));
 insert into private.wallet_identity_sessions values(a,w,t+interval '1 hour');
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,verified_at,expires_at) values(s,a,'987650010001','native',t,t+interval '1 hour');
 if public.v4_offchain_native_import('987650010001','-987650010001','supergroup','fixturegroup','Fixture')<>'not_linked' then raise exception 'unlinked admitted';end if;
 if not public.v4_offchain_link_account(a,s,'987650010001',t,'0:'||repeat('a',64)) then raise exception 'link failed';end if;
 if public.v4_offchain_native_import('987650010001','-987650010001','supergroup','fixturegroup','Fixture')<>'imported' then raise exception 'group import failed';end if;
 if public.v4_offchain_native_import('987650010001','-987650010001','supergroup','changed','Changed')<>'already_saved' then raise exception 'duplicate failed';end if;
 if not exists(select 1 from public.v4_offchain_channels where chat_id='-987650010001' and username='fixturegroup' and state='draft' and chat_type='supergroup') then raise exception 'duplicate mutated';end if;
 begin update public.v4_offchain_channels set state='listed',price_nano=100,payout_wallet='0:'||repeat('a',64) where chat_id='-987650010001';raise exception 'group listing bypass';exception when check_violation then null;end;
 if public.v4_offchain_native_import('987650010001','-987650010002','channel','fixturechannel','Fixture')<>'imported' then raise exception 'channel import failed';end if;
 if has_function_privilege('anon','public.v4_offchain_native_import(text,text,text,text,text)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_native_import(text,text,text,text,text)','EXECUTE') then raise exception 'public privilege';end if;
end
$fn$;
rollback;
