begin;
set local role service_role;
do $$
declare a text:='0:'||repeat('1',64); k uuid; c jsonb; actor uuid:='20000000-0000-0000-0000-000000000001';t bigint:=floor(extract(epoch from clock_timestamp()))::bigint; r jsonb;
begin
 if not public.v4_auction_sync_testnet_pilot(jsonb_build_object('auction_address',a,'network_global_id',-3,'nft_address','0:'||repeat('2',64),'auction_id','1','observed_at',t,'anchor',repeat('a',64),'bids',jsonb_build_array(),'public_visible',false)) then raise exception 'sync failed';end if;
 k:=public.v4_auction_request_pilot_review(actor,a,'test review');
 begin perform public.v4_auction_request_pilot_review(actor,a,'duplicate');raise exception 'duplicate accepted';exception when unique_violation then null;end;
 c:=public.v4_auction_claim_pilot_review(a);
 if c->>'id' is distinct from k::text or public.v4_auction_claim_pilot_review(a) is not null then raise exception 'claim mismatch';end if;
 r:=jsonb_build_object('auction',a,'anchor',repeat('b',64),'observedAt',t,'maySign',false,'mayBroadcast',false);
 if public.v4_auction_finish_pilot_review(k,gen_random_uuid(),'observed',r) then raise exception 'wrong lease accepted';end if;
 if not public.v4_auction_finish_pilot_review(k,(c->>'lease')::uuid,'observed',r) then raise exception 'finish failed';end if;
 if public.v4_auction_finish_pilot_review(k,(c->>'lease')::uuid,'observed',r) then raise exception 'duplicate finish';end if;
 perform public.v4_auction_request_pilot_review(actor,a,'next review');
end $$;
reset role;
do $$ begin if has_table_privilege('authenticated','public.v4_auction_pilot_reviews','SELECT') or has_function_privilege('anon','public.v4_auction_claim_pilot_review(text)','EXECUTE') then raise exception 'review access leaked';end if;end $$;
rollback;
