-- Synthetic rollback transaction only. The default gate is closed before
-- and after the owner temporarily enables the isolated fixture policy.
begin;
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 if public.v4_offchain_native_import_enabled() then raise exception 'D fixture gate open';end if;
end $guard$;
insert into auth.sessions(id,user_id,not_after) values
 ('fb000000-0000-4000-8000-000000000011','fb000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour'),
 ('fb000000-0000-4000-8000-000000000012','fb000000-0000-4000-8000-000000000022',clock_timestamp()+interval '1 hour'),
 ('fb000000-0000-4000-8000-000000000013','fb000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour');
set local role service_role;
do $setup$ declare
 a uuid:='fb000000-0000-4000-8000-000000000021';b uuid:='fb000000-0000-4000-8000-000000000022';
 sa uuid:='fb000000-0000-4000-8000-000000000011';sb uuid:='fb000000-0000-4000-8000-000000000012';
 va timestamptz;vb timestamptz;w uuid:=gen_random_uuid();w2 uuid:=gen_random_uuid();
 wa text:='0:'||repeat('c',64);wb text:='0:'||repeat('d',64);
begin
 insert into private.wallet_identities(id,network,raw_address) values(w,'-239',wa),(w2,'-239',wb);
 insert into private.wallet_identity_sessions(auth_user_id,wallet_identity_id,proof_expires_at) values(a,w,clock_timestamp()+interval '1 hour'),(b,w2,clock_timestamp()+interval '1 hour');
 if not public.r5_oauth_start(a,sa,repeat('D',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa,repeat('D',43))) or not public.r5_oauth_finish_profile(a,sa,repeat('D',43),'999011101','r6-native-a','r6nativea',null,null) then raise exception 'native A login';end if;
 if not public.r5_oauth_start(b,sb,repeat('E',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,sb,repeat('E',43))) or not public.r5_oauth_finish_profile(b,sb,repeat('E',43),'999011102','r6-native-b','r6nativeb',null,null) then raise exception 'native B login';end if;
 select verified_at into strict va from public.r5_lookup_live_identity(a,sa);
 select verified_at into strict vb from public.r5_lookup_live_identity(b,sb);
 if not public.v4_offchain_link_account(a,sa,'999011101',va,wa) then raise exception 'native account link failed';end if;
 if public.v4_offchain_native_import_allowed('999011101') or public.v4_offchain_native_import('999011101','-100999011101','channel','r6nativechan','Closed') is distinct from 'not_linked' then raise exception 'closed native gate bypass';end if;
end $setup$;
reset role;
update private.v4_offchain_native_import_policy set enabled=true where singleton;
set local role service_role;
do $test$ declare
 a uuid:='fb000000-0000-4000-8000-000000000021';b uuid:='fb000000-0000-4000-8000-000000000022';
 sa uuid:='fb000000-0000-4000-8000-000000000011';sb uuid:='fb000000-0000-4000-8000-000000000012';sa2 uuid:='fb000000-0000-4000-8000-000000000013';
 ia text:='999011101';ib text:='999011102';va timestamptz;vb timestamptz;vc timestamptz;
 wa text:='0:'||repeat('c',64);wb text:='0:'||repeat('d',64);c text:='-100999011101';g text:='-100999011102';x record;
begin
 select verified_at into strict va from public.r5_lookup_live_identity(a,sa);
 select verified_at into strict vb from public.r5_lookup_live_identity(b,sb);
 select * into strict x from v4_channel_admin_private.r6_native_import_scope(ia);
 if x.actor is distinct from a or x.session_id is distinct from sa or x.verified_at is distinct from va then raise exception 'native exact authority mismatch';end if;
 if public.v4_offchain_native_import_allowed(ib) or public.v4_offchain_native_import_allowed('999011199') or public.v4_offchain_native_import(ib,c,'channel','r6nativechan','Unlinked') is distinct from 'not_linked' then raise exception 'unlinked identity admitted';end if;
 if public.v4_offchain_native_import(ia,c,'channel','r6nativechan','Channel fixture') is distinct from 'imported' or public.v4_offchain_native_import(ia,g,'supergroup','r6nativegroup','Group fixture') is distinct from 'imported' then raise exception 'draft import failed';end if;
 if public.v4_offchain_native_import(ia,c,'channel','r6nativechan','Changed title') is distinct from 'already_saved' or public.v4_offchain_native_import(ia,c,'supergroup','r6nativechan','Wrong type') is distinct from 'conflict' then raise exception 'native replay or type protection failed';end if;
 if not public.v4_offchain_link_account(b,sb,ib,vb,wb) or public.v4_offchain_native_import(ib,c,'channel','r6nativechan','Foreign') is distinct from 'conflict' then raise exception 'foreign asset conflict failed';end if;
 if (select count(*) from public.v4_offchain_channels where chat_id in(c,g) and seller_telegram_id=ia and state='draft' and price_nano is null and payout_wallet is null)<>2 or not exists(select 1 from public.v4_offchain_channels where chat_id=c and title='Channel fixture' and chat_type='channel') then raise exception 'draft immutable boundary failed';end if;
 update private.wallet_identity_sessions set proof_expires_at=clock_timestamp()-interval '1 second' where auth_user_id=a;
 if public.v4_offchain_native_import_allowed(ia) then raise exception 'expired wallet admitted';end if;
 update private.wallet_identity_sessions set proof_expires_at=clock_timestamp()+interval '1 hour' where auth_user_id=a;
 if not public.r5_oauth_logout(a,sa,ia,va) or public.v4_offchain_native_import_allowed(ia) then raise exception 'logged-out native import admitted';end if;
 if not public.r5_oauth_start(a,sa2,repeat('F',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa2,repeat('F',43))) or not public.r5_oauth_finish_profile(a,sa2,repeat('F',43),ia,'r6-native-a','r6nativea',null,null) then raise exception 'native fresh session failed';end if;
 select verified_at into strict vc from public.r5_lookup_live_identity(a,sa2);
 select * into strict x from v4_channel_admin_private.r6_native_import_scope(ia);
 if x.session_id is distinct from sa2 or x.verified_at is distinct from vc or v4_channel_admin_private.r5_business_identity_live(a,sa,ia,va) then raise exception 'native stale session substituted';end if;
 if public.v4_offchain_native_import(ia,c,'channel','r6nativechan','New observation') is distinct from 'already_saved' then raise exception 'fresh linked session replay failed';end if;
 -- No listing admission, order or delivery created by the bot path.
 if exists(select 1 from public.v4_offchain_orders where chat_id in(c,g)) or exists(select 1 from public.v4_offchain_delivery where chat_id in(c,g)) or public.v4_offchain_group_trade_enabled() then raise exception 'native import opened trade';end if;
end $test$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='fb000000-0000-4000-8000-000000000013';
set local role service_role;
do $expiry$ begin
 if public.v4_offchain_native_import_allowed('999011101') or public.v4_offchain_native_import('999011101','-100999011103','channel','r6nativeother','Expired') is distinct from 'not_linked' then raise exception 'expired native session admitted';end if;
end $expiry$;
reset role;
rollback;
select 'PASS R6.2-D native import closed gate, exact linked live identity, channel/group draft, idempotent and foreign/type conflict, expired wallet/session and logout denials, rollback';
