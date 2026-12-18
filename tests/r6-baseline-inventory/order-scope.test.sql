-- Synthetic legacy orders only; no RPC creates a new reservation or admits payment.
begin;
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
end $guard$;
-- The historical P3.3 signing regression commits a synthetic wallet lookup
-- based on the legacy Telegram relation. That is not the canonical wallet
-- lookup and cannot serve this new fixture after identity ACL closure.
-- Adapt the four-column LAB return shape only in this rollback transaction,
-- using actual fixture wallet tables, exact actor, network and stored expiry.
-- No unconditional proof, new production grant, or production helper change.
create or replace function public.get_current_ton_wallet_identity(uuid)
returns table(wallet_address text,network text,verified_at timestamptz,proof_expires_at timestamptz)
language sql stable security invoker set search_path='' as $fn$
 select w.raw_address,w.network,null::timestamptz,s.proof_expires_at
 from private.wallet_identity_sessions s join private.wallet_identities w on w.id=s.wallet_identity_id
 where s.auth_user_id=$1
$fn$;
insert into auth.sessions(id,user_id,not_after) values
 ('f7000000-0000-4000-8000-000000000011','f7000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour'),
 ('f7000000-0000-4000-8000-000000000012','f7000000-0000-4000-8000-000000000022',clock_timestamp()+interval '1 hour'),
 ('f7000000-0000-4000-8000-000000000013','f7000000-0000-4000-8000-000000000023',clock_timestamp()+interval '1 hour');
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state) values
 ('-100999007101','999007103','r6orderone','Synthetic existing order','draft'),
 ('-100999007102','999007103','r6ordertwo','Synthetic existing order','draft'),
 ('-100999007103','999007103','r6orderthree','Synthetic delivery','draft'),
 ('-100999007104','999007103','r6orderfour','Synthetic recent delivery','draft'),
 ('-100999007105','999007103','r6orderfive','Synthetic observed delivery','draft');
-- Owner-inserted historical fixtures, never through reservation or funding admission.
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano,state,ended_at)
values
 ('f7000000-0000-4000-8000-000000000101','f7000000-0000-4000-8000-000000000201','-100999007101','r6orderone','999007103','999007101','0:'||repeat('b',64),'0:'||repeat('a',64),'r6recipient',10000000,'reserved',null),
 ('f7000000-0000-4000-8000-000000000102','f7000000-0000-4000-8000-000000000202','-100999007102','r6ordertwo','999007103','999007102','0:'||repeat('c',64),'0:'||repeat('a',64),'r6buyer',10000000,'reserved',null),
 ('f7000000-0000-4000-8000-000000000103','f7000000-0000-4000-8000-000000000203','-100999007103','r6orderthree','999007103','999007101','0:'||repeat('b',64),'0:'||repeat('a',64),'r6recipient',10000000,'pilot_locked',clock_timestamp()),
 ('f7000000-0000-4000-8000-000000000104','f7000000-0000-4000-8000-000000000204','-100999007104','r6orderfour','999007103','999007101','0:'||repeat('b',64),'0:'||repeat('a',64),'r6recipient',10000000,'pilot_locked',clock_timestamp()),
 ('f7000000-0000-4000-8000-000000000105','f7000000-0000-4000-8000-000000000205','-100999007105','r6orderfive','999007103','999007101','0:'||repeat('b',64),'0:'||repeat('a',64),'r6recipient',10000000,'pilot_locked',clock_timestamp());
update public.v4_offchain_orders set expires_at=clock_timestamp()-interval '1 second' where id='f7000000-0000-4000-8000-000000000102';
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at,state,recipient_seen_at) values
 ('f7000000-0000-4000-8000-000000000103','-100999007103',-3,'0:'||repeat('1',64),repeat('1',64),repeat('4',64),clock_timestamp()-interval '25 hours','awaiting_delivery',null),
 ('f7000000-0000-4000-8000-000000000104','-100999007104',-3,'0:'||repeat('2',64),repeat('2',64),repeat('5',64),clock_timestamp()-interval '1 hour','awaiting_delivery',null),
 ('f7000000-0000-4000-8000-000000000105','-100999007105',-3,'0:'||repeat('3',64),repeat('3',64),repeat('6',64),clock_timestamp()-interval '25 hours','awaiting_delivery',clock_timestamp()-interval '1 hour');
set local role service_role;
do $test$ declare
 a uuid:='f7000000-0000-4000-8000-000000000021'; b uuid:='f7000000-0000-4000-8000-000000000022'; c uuid:='f7000000-0000-4000-8000-000000000023';
 sa uuid:='f7000000-0000-4000-8000-000000000011'; sb uuid:='f7000000-0000-4000-8000-000000000012'; sc uuid:='f7000000-0000-4000-8000-000000000013';
 ia text:='999007101'; ib text:='999007102'; ic text:='999007103'; va timestamptz; vb timestamptz; vc timestamptz;
 o1 uuid:='f7000000-0000-4000-8000-000000000101';o2 uuid:='f7000000-0000-4000-8000-000000000102';o3 uuid:='f7000000-0000-4000-8000-000000000103';o4 uuid:='f7000000-0000-4000-8000-000000000104';o5 uuid:='f7000000-0000-4000-8000-000000000105';
 req uuid:='f7000000-0000-4000-8000-000000000201';w uuid:=gen_random_uuid();wa text:='0:'||repeat('b',64);rev uuid;drev uuid;ts timestamptz;st text:=repeat('J',43);
begin
 insert into private.wallet_identities(id,network,raw_address) values(w,'-239',wa);
 insert into private.wallet_identity_sessions(auth_user_id,wallet_identity_id,proof_expires_at) values(a,w,clock_timestamp()+interval '1 hour');
 if not public.r5_oauth_start(a,sa,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa,st)) or not public.r5_oauth_finish_profile(a,sa,st,ia,'r6-order-a','r6buyer','Buyer',null) then raise exception 'buyer fixture';end if;
 st:=repeat('K',43);
 if not public.r5_oauth_start(b,sb,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,sb,st)) or not public.r5_oauth_finish_profile(b,sb,st,ib,'r6-order-b','r6recipient','Recipient',null) then raise exception 'recipient fixture';end if;
 st:=repeat('L',43);
 if not public.r5_oauth_start(c,sc,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(c,sc,st)) or not public.r5_oauth_finish_profile(c,sc,st,ic,'r6-order-c','r6seller','Seller',null) then raise exception 'seller fixture';end if;
 select verified_at into strict va from public.r5_lookup_live_identity(a,sa);
 select verified_at into strict vb from public.r5_lookup_live_identity(b,sb);
 select verified_at into strict vc from public.r5_lookup_live_identity(c,sc);
 select revision into strict rev from public.v4_offchain_channels where chat_id='-100999007101';
 if not exists(select 1 from public.get_current_ton_wallet_identity(a) x where x.wallet_address=wa and x.network='-239' and x.proof_expires_at>clock_timestamp()) or exists(select 1 from public.get_current_ton_wallet_identity(b)) then raise exception 'synthetic wallet lookup scope mismatch';end if;
 begin perform public.v4_offchain_reserve(a,sa,ia,va,'-100999007101',rev,'10000000','0:'||repeat('c',64),'r6recipient',req);raise exception 'wrong wallet replay allowed';exception when raise_exception then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 update private.wallet_identity_sessions set proof_expires_at=clock_timestamp()-interval '1 second' where auth_user_id=a;
 begin perform public.v4_offchain_reserve(a,sa,ia,va,'-100999007101',rev,'10000000',wa,'r6recipient',req);raise exception 'expired wallet replay allowed';exception when raise_exception then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 update private.wallet_identity_sessions set proof_expires_at=clock_timestamp()+interval '1 hour' where auth_user_id=a;
 if public.v4_offchain_reserve(a,sa,ia,va,'-100999007101',rev,'10000000',wa,'r6recipient',req) is distinct from o1 then raise exception 'existing matching replay failed';end if;
 begin perform public.v4_offchain_reserve(a,sa,ia,va,'-100999007101',rev,'10000000',wa,'r6recipient',gen_random_uuid());raise exception 'new unpaid reservation allowed';exception when insufficient_privilege then if sqlerrm<>'OFFCHAIN_RESERVATIONS_DISABLED' then raise;end if;end;
 begin perform public.v4_offchain_reserve(a,sa,ia,va-interval '1 microsecond','-100999007101',rev,'10000000',wa,'r6recipient',req);raise exception 'stale reserve replay allowed';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_reserve(a,sa,ia,va,'-100999007102',rev,'10000000',wa,'r6recipient',req);raise exception 'cross-order replay allowed';exception when raise_exception then if sqlerrm<>'Request mismatch' then raise;end if;end;
 if public.v4_offchain_bind_recipient(c,sc,ic,vc,o1) or public.v4_offchain_bind_recipient(a,sa,ia,va,o1) or public.v4_offchain_bind_recipient(b,sb,ib,vb-interval '1 microsecond',o1) or public.v4_offchain_bind_recipient(b,sa,ib,vb,o1) or public.v4_offchain_bind_recipient(a,sa,ia,va,o2) then raise exception 'invalid recipient admitted';end if;
 if not public.v4_offchain_bind_recipient(b,sb,ib,vb,o1) or not public.v4_offchain_bind_recipient(b,sb,ib,vb,o1) then raise exception 'recipient binding failed';end if;
 if not exists(select 1 from public.v4_offchain_orders where id=o1 and recipient_telegram_id=ib) then raise exception 'recipient row mismatch';end if;
 if public.v4_offchain_cancel_reservation(b,sb,ib,vb,o1) or public.v4_offchain_cancel_reservation(a,sb,ia,va,o1) or public.v4_offchain_cancel_reservation(a,sa,ia,va-interval '1 microsecond',o1) or public.v4_offchain_cancel_reservation(a,sa,ia,va,o3) then raise exception 'invalid or funded cancellation admitted';end if;
 if not public.v4_offchain_cancel_reservation(a,sa,ia,va,o1) or public.v4_offchain_cancel_reservation(a,sa,ia,va,o1) or not public.v4_offchain_cancel_reservation(b,sb,ib,vb,o2) then raise exception 'legacy cancel or expiry failed';end if;
 if not exists(select 1 from public.v4_offchain_orders where id=o1 and state='cancelled') or not exists(select 1 from public.v4_offchain_orders where id=o2 and state='expired') then raise exception 'legacy state mismatch';end if;
 if public.v4_offchain_request_delivery_cancel(b,sb,ib,vb,o3) or public.v4_offchain_request_delivery_cancel(a,sb,ia,va,o3) or public.v4_offchain_request_delivery_cancel(a,sa,ia,va-interval '1 microsecond',o3) or public.v4_offchain_request_delivery_cancel(a,sa,ia,va,o4) or public.v4_offchain_request_delivery_cancel(a,sa,ia,va,o5) then raise exception 'invalid, early or observed delivery cancellation admitted';end if;
 if not public.v4_offchain_request_delivery_cancel(a,sa,ia,va,o3) then raise exception 'delivery review request failed';end if;
 select revision,cancellation_requested_at into strict drev,ts from public.v4_offchain_delivery where order_id=o3 and state='cancel_review' and cancellation_source='buyer';
 if not public.v4_offchain_request_delivery_cancel(a,sa,ia,va,o3) or not exists(select 1 from public.v4_offchain_delivery where order_id=o3 and revision=drev and cancellation_requested_at=ts) or (select count(*) from public.v4_offchain_delivery_notices where order_id=o3 and kind='cancel')<>1 then raise exception 'delivery cancellation idempotency failed';end if;
 if not public.r5_oauth_logout(a,sa,ia,va) or public.v4_offchain_request_delivery_cancel(a,sa,ia,va,o3) then raise exception 'logged-out delivery cancellation admitted';end if;
 -- Preserve the actual recipient revision for the expiry test (do not
 -- accidentally test a different revision instead of native expiry).
 perform set_config('r6.b.recipient_revision',vb::text,true);
 if (select count(*) from public.v4_offchain_orders where id::text like 'f7000000-%')<>5 or (select count(*) from public.v4_offchain_delivery where order_id::text like 'f7000000-%')<>3 then raise exception 'unexpected order or delivery creation';end if;
end $test$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='f7000000-0000-4000-8000-000000000012';
set local role service_role;
do $expiry$ begin
 if v4_channel_admin_private.r5_business_identity_live('f7000000-0000-4000-8000-000000000022','f7000000-0000-4000-8000-000000000012','999007102',current_setting('r6.b.recipient_revision')::timestamptz) or public.v4_offchain_cancel_reservation('f7000000-0000-4000-8000-000000000022','f7000000-0000-4000-8000-000000000012','999007102',current_setting('r6.b.recipient_revision')::timestamptz,'f7000000-0000-4000-8000-000000000102') then raise exception 'expired native session admitted';end if;
end $expiry$;
reset role;
rollback;
select 'PASS R6.2-B actual four RPCs: no new unpaid reservation, exact legacy replay, recipient and cancellation scope, funded protection, review-only notice, stale and foreign rejection, rollback';
