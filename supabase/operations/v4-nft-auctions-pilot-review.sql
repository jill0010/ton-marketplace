-- Private Testnet review queue. No custody, signing or payment permissions.
begin;
create table public.v4_auction_pilot_reviews(
 id uuid primary key default gen_random_uuid(),
 auction_address text not null references public.v4_nft_auction_testnet_pilots(auction_address),
 actor uuid not null,reason text not null check(length(trim(reason)) between 5 and 500),
 status text not null default 'pending' check(status in ('pending','running','observed','needs_review','failed')),
 requested_at timestamptz not null default clock_timestamp(),
 claimed_at timestamptz,finished_at timestamptz,lease uuid,
 report jsonb
);
create unique index v4_auction_pilot_one_review on public.v4_auction_pilot_reviews(auction_address) where status in ('pending','running');
alter table public.v4_auction_pilot_reviews enable row level security;
revoke all on public.v4_auction_pilot_reviews from public,anon,authenticated;
grant select,insert,update on public.v4_auction_pilot_reviews to service_role;
create function public.v4_auction_request_pilot_review(p_actor uuid,p_address text,p_reason text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare k uuid;
begin
 if p_actor is null or p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'invalid review';end if;
 perform 1 from public.v4_nft_auction_testnet_pilots where auction_address=p_address and network_global_id=-3 for update;
 if not found then raise exception 'unknown pilot';end if;
 update public.v4_auction_pilot_reviews set status='failed',finished_at=clock_timestamp(),lease=null,report=jsonb_build_object('reason','review_timeout')
 where auction_address=p_address and status='running' and claimed_at<clock_timestamp()-interval '15 minutes';
 insert into public.v4_auction_pilot_reviews(auction_address,actor,reason) values(p_address,p_actor,trim(p_reason)) returning id into k;
 return k;
end $$;
create function public.v4_auction_claim_pilot_review(p_address text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.v4_auction_pilot_reviews;
begin
 select * into r from public.v4_auction_pilot_reviews where auction_address=p_address and status='pending' order by requested_at limit 1 for update skip locked;
 if not found then return null;end if;
 update public.v4_auction_pilot_reviews set status='running',claimed_at=clock_timestamp(),lease=gen_random_uuid() where id=r.id returning * into r;
 return jsonb_build_object('id',r.id,'auction_address',r.auction_address,'lease',r.lease);
end $$;
create function public.v4_auction_finish_pilot_review(p_id uuid,p_lease uuid,p_status text,p_report jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_status is null or p_status not in ('observed','needs_review','failed') or jsonb_typeof(p_report) is distinct from 'object' or length(p_report::text)>16000 or p_report->>'mayBroadcast' is distinct from 'false' or p_report->>'maySign' is distinct from 'false' then raise exception 'invalid report';end if;
 if p_status<>'failed' and (coalesce(p_report->>'anchor','') !~ '^[a-f0-9]{64}$' or p_report->>'anchor'=repeat('0',64) or coalesce(p_report->>'observedAt','') !~ '^[0-9]{1,10}$' or (p_report->>'observedAt')::bigint not between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())) then raise exception 'stale report';end if;
 update public.v4_auction_pilot_reviews set status=p_status,report=p_report,finished_at=clock_timestamp(),lease=null
 where id=p_id and lease=p_lease and status='running' and claimed_at>=clock_timestamp()-interval '15 minutes'
 and p_report->>'auction'=auction_address;
 return found;
end $$;
revoke all on function public.v4_auction_request_pilot_review(uuid,text,text),public.v4_auction_claim_pilot_review(text),public.v4_auction_finish_pilot_review(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.v4_auction_request_pilot_review(uuid,text,text),public.v4_auction_claim_pilot_review(text),public.v4_auction_finish_pilot_review(uuid,uuid,text,jsonb) to service_role;
commit;
