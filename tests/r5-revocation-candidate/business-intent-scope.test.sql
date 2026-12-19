-- Actual original purchase-intent regression replayed after restricted OAuth installation.
-- Source supabase/operations/v4-offchain-purchase-intents.test.sql blob 1950732d426bca9d60cd33a62fa4e1a2f4647811.
-- Adapt synthetic wallet shape, live OAuth fixture setup and revision-aware repricing
-- to the actual integrated schema; preserve all original business assertions.
begin;
create or replace function public.get_current_ton_wallet_identity(uuid)
returns table(wallet_address text,network text,verified_at timestamptz,proof_expires_at timestamptz)
language sql as $fn$
 select case $1 when '10000000-0000-4000-8000-000000000211'::uuid then '0:'||repeat('b',64)
 when '10000000-0000-4000-8000-000000000212'::uuid then '0:'||repeat('c',64)
 when '10000000-0000-4000-8000-000000000213'::uuid then '0:'||repeat('a',64) end,
 '-239'::text,now(),now()+interval '1 hour'
$fn$;
-- Exact native sessions and a fresh synthetic spot rate for the real rate trigger.
insert into auth.sessions(id,user_id,not_after) values
 ('f5000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000211',clock_timestamp()+interval '1 hour'),
 ('f5000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000212',clock_timestamp()+interval '1 hour'),
 ('f5000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000000213',clock_timestamp()+interval '1 hour');
insert into public.v4_spot_rate_cache(id,rate_micros,observed_at_epoch) values(1,2000000,floor(extract(epoch from clock_timestamp()))::bigint);
-- Ensure both table and RPC are inaccessible to untrusted client roles.
do $acl$ declare f text; r text; begin
 foreach f in array array['public.v4_offchain_prepare_intent(uuid,uuid,text,timestamptz,text,text,text,text,uuid)','public.v4_offchain_issue_intent_code(uuid,uuid,text,timestamptz,uuid,text)','public.v4_offchain_preview_intent_recipient(uuid,uuid,text,timestamptz,text)','public.v4_offchain_confirm_intent_recipient(uuid,uuid,text,timestamptz,text)','v4_channel_admin_private.r5_business_identity_username(uuid,uuid,text,timestamptz)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'purchase intent ACL % %',r,f;end if;
  end loop;
 end loop;
 if has_any_column_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,REFERENCES') or has_any_column_privilege('service_role','public.v4_telegram_login_challenges','SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'direct identity permissions reopened';end if;
end $acl$;
do $fn$ begin
 if has_table_privilege('anon','public.v4_offchain_purchase_intents','SELECT') or has_table_privilege('authenticated','public.v4_offchain_purchase_intents','INSERT') or has_function_privilege('authenticated','public.v4_offchain_prepare_intent(uuid,uuid,text,timestamptz,text,text,text,text,uuid)','EXECUTE') or has_function_privilege('anon','public.v4_offchain_confirm_intent_recipient(uuid,uuid,text,timestamptz,text)','EXECUTE') then raise exception 'Intent permissions leaked';end if;
end $fn$;
set local role service_role;
do $fn$
declare
 a uuid:='10000000-0000-4000-8000-000000000211'; b uuid:='10000000-0000-4000-8000-000000000212'; s uuid:='10000000-0000-4000-8000-000000000213';
 sa uuid:='f5000000-0000-4000-8000-000000000011'; sb uuid:='f5000000-0000-4000-8000-000000000012'; ss uuid:='f5000000-0000-4000-8000-000000000013';
 va timestamptz; vb timestamptz; vs timestamptz; st text; epoch uuid; obs uuid; repriced uuid; restored uuid; r uuid:=gen_random_uuid(); i uuid; i2 uuid; i3 uuid; j jsonb; before_orders bigint; before_delivery bigint;
 ch text:='-100999002011'; ch2 text:='-100999002012'; seller text:='999002013'; buyer text:='999002011'; other text:='999002012';
 wb text:='0:'||repeat('b',64); wc text:='0:'||repeat('c',64); ws text:='0:'||repeat('a',64);
begin
 st:=repeat('A',43);
 if public.r5_oauth_start(a,sa,st,repeat('B',43),repeat('C',43)) is distinct from true then raise exception 'fixture OAuth start';end if;
 if not exists(select 1 from public.r5_oauth_claim(a,sa,st)) then raise exception 'fixture OAuth claim';end if;
 if public.r5_oauth_finish_profile(a,sa,st,buyer,'p22-buyer','p22buyer',null,null) is distinct from true then raise exception 'fixture OAuth finish';end if;
 select verified_at into strict va from public.r5_lookup_live_identity(a,sa);
 st:=repeat('D',43);
 if public.r5_oauth_start(b,sb,st,repeat('B',43),repeat('C',43)) is distinct from true then raise exception 'fixture OAuth start';end if;
 if not exists(select 1 from public.r5_oauth_claim(b,sb,st)) then raise exception 'fixture OAuth claim';end if;
 if public.r5_oauth_finish_profile(b,sb,st,other,'p22-other','p22other',null,null) is distinct from true then raise exception 'fixture OAuth finish';end if;
 select verified_at into strict vb from public.r5_lookup_live_identity(b,sb);
 st:=repeat('E',43);
 if public.r5_oauth_start(s,ss,st,repeat('B',43),repeat('C',43)) is distinct from true then raise exception 'fixture OAuth start';end if;
 if not exists(select 1 from public.r5_oauth_claim(s,ss,st)) then raise exception 'fixture OAuth claim';end if;
 if public.r5_oauth_finish_profile(s,ss,st,seller,'p22-seller','p22seller',null,null) is distinct from true then raise exception 'fixture OAuth finish';end if;
 select verified_at into strict vs from public.r5_lookup_live_identity(s,ss);
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
 values(ch,seller,'p22fixtureone','P2.2 fixture','listed',20000000000,ws) returning purchase_epoch,revision into epoch,obs;
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
 values(ch2,seller,'p22fixturetwo','P2.2 fixture','listed',20000000000,ws);
 select count(*) into before_orders from public.v4_offchain_orders;
 select count(*) into before_delivery from public.v4_offchain_delivery;
 j:=public.v4_offchain_prepare_intent(a,sa,buyer,va,ch,'20000000000',wb,'p22buyer',r);
 i:=(j->>'id')::uuid;
 if i is null or j->>'status'<>'prepared' or j->>'payment_enabled'<>'false' or j->>'may_broadcast'<>'false' or j->>'reserve_nano'<>'200000000' then raise exception 'Intent preview invalid';end if;
 if (public.v4_offchain_prepare_intent(a,sa,buyer,va,ch,'20000000000',wb,'p22buyer',r)->>'id')::uuid is distinct from i then raise exception 'Retry failed';end if;
 begin perform public.v4_offchain_prepare_intent(a,sa,buyer,va,ch2,'20000000000',wb,'p22buyer',r);raise exception 'Changed request accepted';exception when raise_exception then if sqlerrm<>'Request mismatch' then raise;end if;end;
 i2:=(public.v4_offchain_prepare_intent(b,sb,other,vb,ch,'20000000000',wc,'p22other',gen_random_uuid())->>'id')::uuid;
 i3:=(public.v4_offchain_prepare_intent(a,sa,buyer,va,ch2,'20000000000',wb,'p22other',gen_random_uuid())->>'id')::uuid;
 if i2 is null or i2=i or i3 is null or public.v4_offchain_intent_status(i3)<>'recipient_pending' then raise exception 'Nonexclusive preparation failed';end if;
 if (public.v4_offchain_catalog(ch,0)->0->>'reserved')::boolean is distinct from false or (public.v4_offchain_catalog(ch2,0)->0->>'reserved')::boolean is distinct from false then raise exception 'Unexpected listing lock';end if;
 if public.v4_offchain_read_intent(b,sb,other,vb,i) is not null then raise exception 'Private quote leaked';end if;
 if public.v4_offchain_issue_intent_code(b,sb,other,vb,i3,repeat('a',64)) then raise exception 'Nonbuyer issued code';end if;
 if not public.v4_offchain_issue_intent_code(a,sa,buyer,va,i3,repeat('a',64)) then raise exception 'Code issue failed';end if;
 if public.v4_offchain_preview_intent_recipient(a,sa,buyer,va,repeat('a',64)) is not null then raise exception 'Wrong recipient previewed';end if;
 if public.v4_offchain_confirm_intent_recipient(a,sa,buyer,va,repeat('a',64)) then raise exception 'Wrong recipient accepted';end if;
 if not public.v4_offchain_issue_intent_code(a,sa,buyer,va,i3,repeat('b',64)) then raise exception 'Code rotation failed';end if;
 if public.v4_offchain_confirm_intent_recipient(b,sb,other,vb,repeat('a',64)) then raise exception 'Old code accepted';end if;
 begin perform public.v4_offchain_preview_intent_recipient(b,sb,other,vb-interval '1 microsecond',repeat('b',64));raise exception 'stale recipient preview admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_confirm_intent_recipient(b,sa,other,vb,repeat('b',64));raise exception 'foreign recipient session admitted';exception when insufficient_privilege then null;end;
 if public.v4_offchain_issue_intent_code(a,sa,buyer,va-interval '1 microsecond',i3,repeat('d',64)) then raise exception 'stale code rotation admitted';end if;
 j:=public.v4_offchain_preview_intent_recipient(b,sb,other,vb,repeat('b',64));
 if j is null or j->>'username'<>'p22fixturetwo' or j ? 'buyer_wallet' or j ? 'id' then raise exception 'Recipient preview invalid';end if;
 if not public.v4_offchain_confirm_intent_recipient(b,sb,other,vb,repeat('b',64)) or public.v4_offchain_intent_status(i3)<>'prepared' then raise exception 'Recipient confirmation failed';end if;
 if public.v4_offchain_confirm_intent_recipient(b,sb,other,vb,repeat('b',64)) then raise exception 'Consumed code accepted';end if;
 if public.v4_offchain_issue_intent_code(a,sa,buyer,va,i3,repeat('c',64)) then raise exception 'Confirmed recipient reopened';end if;
 begin perform public.v4_offchain_prepare_intent(s,ss,seller,vs,ch,'20000000000',ws,'p22seller',gen_random_uuid());raise exception 'Self purchase accepted';exception when raise_exception then if sqlerrm<>'Self purchase' then raise;end if;end;
 begin perform public.v4_offchain_prepare_intent(a,sa,buyer,va,ch,'20000000000',wc,'p22buyer',gen_random_uuid());raise exception 'Wrong wallet accepted';exception when raise_exception then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 if not public.v4_offchain_observe(ch,obs,'verified') then raise exception 'Observation failed';end if;
 if (select purchase_epoch from public.v4_offchain_channels where chat_id=ch) is distinct from epoch or public.v4_offchain_intent_status(i)<>'prepared' then raise exception 'Routine observation invalidated preview';end if;
 -- The integrated rate trigger keys immutable snapshots by channel revision.
 -- The actual seller save RPC rotates revision on updates; the earlier P2.2
 -- raw fixture predates that history trigger. Preserve observation semantics.
 if (select count(*) from public.v4_listing_rate_snapshots where source='channel' and asset_key='telegram:chat:'||ch)<>1 then raise exception 'routine observation created rate history';end if;
 update public.v4_offchain_channels set price_nano=21000000000,revision=gen_random_uuid() where chat_id=ch returning revision into repriced;
 if public.v4_offchain_intent_status(i)<>'invalidated' or public.v4_offchain_intent_status(i2)<>'invalidated' then raise exception 'Reprice did not invalidate';end if;
 -- Prove that reusing a revision is still rejected by the real unique index.
 begin
  update public.v4_offchain_channels set price_nano=20000000000 where chat_id=ch;
  raise exception 'duplicate rate revision admitted';
 exception when unique_violation then
  if not exists(select 1 from public.v4_listing_rate_snapshots where source='channel' and source_ref=repriced::text and principal_nano=21000000000) then raise;end if;
 end;
 if (select price_nano from public.v4_offchain_channels where chat_id=ch) is distinct from 21000000000::bigint then raise exception 'duplicate revision changed listing';end if;
 update public.v4_offchain_channels set price_nano=20000000000,revision=gen_random_uuid() where chat_id=ch returning revision into restored;
 if public.v4_offchain_intent_status(i)<>'invalidated' then raise exception 'Old price epoch resurrected';end if;
 if repriced is null or restored is null or repriced=restored or restored=obs or repriced=obs
 or (select count(*) from public.v4_listing_rate_snapshots where source='channel' and asset_key='telegram:chat:'||ch)<>3
 or not exists(select 1 from public.v4_listing_rate_snapshots where source='channel' and asset_key='telegram:chat:'||ch and source_ref=obs::text and principal_nano=20000000000 and seller_ref=ws)
 or not exists(select 1 from public.v4_listing_rate_snapshots where source='channel' and asset_key='telegram:chat:'||ch and source_ref=repriced::text and principal_nano=21000000000 and seller_ref=ws)
 or not exists(select 1 from public.v4_listing_rate_snapshots where source='channel' and asset_key='telegram:chat:'||ch and source_ref=restored::text and principal_nano=20000000000 and seller_ref=ws)
 then raise exception 'immutable three-revision rate history mismatch';end if;
 update public.v4_offchain_channels set state='suspended' where chat_id=ch2;
 if public.v4_offchain_intent_status(i3)<>'invalidated' then raise exception 'Ownership loss not invalidated';end if;
 begin perform public.v4_offchain_prepare_intent(a,sa,buyer,va-interval '1 microsecond',ch,'20000000000',wb,'p22buyer',r);raise exception 'stale intent retry admitted';exception when insufficient_privilege then null;end;
 if not public.r5_oauth_logout(a,sa,buyer,va) then raise exception 'fixture logout failed';end if;
 begin perform public.v4_offchain_prepare_intent(a,sa,buyer,va,ch,'20000000000',wb,'p22buyer',r);raise exception 'logged out intent retry admitted';exception when insufficient_privilege then null;end;
 if public.v4_offchain_issue_intent_code(a,sa,buyer,va,i3,repeat('e',64)) then raise exception 'logged out code issue admitted';end if;
 if (select count(*) from public.v4_offchain_orders)<>before_orders or (select count(*) from public.v4_offchain_delivery)<>before_delivery then raise exception 'Intent mutated orders or delivery';end if;
 if v4_channel_admin_private.r5_business_identity_live(b,sb,other,vb) is distinct from true then raise exception 'recipient not live before native expiry fixture';end if;
 perform set_config('r5.intent_recipient_revision',vb::text,true);
end $fn$;
reset role;
-- Native expiration denial independent of identity expiration.
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='f5000000-0000-4000-8000-000000000012';
-- Test expired state without sleeping, with owner-only fixture mutation.
update public.v4_offchain_purchase_intents set created_at=now()-interval '20 minutes',expires_at=now()-interval '10 minutes' where chat_id='-100999002011';
set local role service_role;
do $fn$ begin
 if exists(select 1 from public.v4_offchain_purchase_intents where chat_id='-100999002011' and public.v4_offchain_intent_status(id)<>'expired') then raise exception 'Expiry failed';end if;
 if v4_channel_admin_private.r5_business_identity_live('10000000-0000-4000-8000-000000000212','f5000000-0000-4000-8000-000000000012','999002012',current_setting('r5.intent_recipient_revision')::timestamptz) is distinct from false then raise exception 'native expiry helper accepted';end if;
 begin
  perform public.v4_offchain_preview_intent_recipient('10000000-0000-4000-8000-000000000212','f5000000-0000-4000-8000-000000000012','999002012',current_setting('r5.intent_recipient_revision')::timestamptz,repeat('b',64));
  raise exception 'native expired recipient preview admitted';exception when insufficient_privilege then if sqlerrm<>'Telegram identity changed' then raise;end if;
 end;
end $fn$;
rollback;

select 'PASS actual purchase preparation, code rotation, recipient preview and confirmation after OAuth closure; original regressions, immutable three-revision rate history, stale/foreign/logout/native expiry denial; rollback';
