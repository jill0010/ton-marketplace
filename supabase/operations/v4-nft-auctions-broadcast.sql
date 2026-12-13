-- Apply AFTER v4-nft-auctions.sql, only in an isolated database first.
begin;
create table public.v4_nft_auction_broadcast_settings(
 id integer primary key check(id=1), enabled boolean not null default false,
 listing boolean not null default true, started boolean not null default true,
 highest_bid boolean not null default true, ending_soon boolean not null default true,
 ended boolean not null default true, sold boolean not null default true,
 revision integer not null default 0, updated_at timestamptz not null default now()
);
insert into public.v4_nft_auction_broadcast_settings(id) values(1);
create table public.v4_nft_auction_broadcast_audit(
 revision integer primary key, actor uuid not null, reason text not null,
 settings jsonb not null, created_at timestamptz not null default now()
);
create table public.v4_nft_auction_outbox(
 event_key text primary key, auction_ref uuid not null references public.v4_nft_auctions(id),
 kind text not null check(kind in ('listing','started','highest_bid','ending_soon','ended','sold')),
 title text not null, amount_nano text not null, deadline bigint,
 status text not null default 'pending' check(status in ('pending','uncertain','sent','failed','suppressed')),
 created_at timestamptz not null default now(), available_at timestamptz not null default now(),
 attempted_at timestamptz, attempts integer not null default 0,
 lease uuid, message_id text, last_error text
);
create index v4_auction_outbox_ready_idx on public.v4_nft_auction_outbox(available_at,created_at) where status='pending';
alter table public.v4_nft_auction_broadcast_settings enable row level security;
alter table public.v4_nft_auction_broadcast_audit enable row level security;
alter table public.v4_nft_auction_outbox enable row level security;
revoke all on public.v4_nft_auction_broadcast_settings,public.v4_nft_auction_broadcast_audit,public.v4_nft_auction_outbox from public,anon,authenticated;
grant select,insert,update on public.v4_nft_auction_broadcast_settings,public.v4_nft_auction_broadcast_audit,public.v4_nft_auction_outbox to service_role;

create function public.v4_auction_save_broadcast(p_actor uuid,p_revision integer,p_reason text,p_settings jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare r public.v4_nft_auction_broadcast_settings;
begin
 if p_actor is null or length(trim(p_reason)) not between 5 and 500 or jsonb_typeof(p_settings) is distinct from 'object' then raise exception 'invalid settings';end if;
 if exists(select 1 from unnest(array['enabled','listing','started','highest_bid','ending_soon','ended','sold']) k where jsonb_typeof(p_settings->k) is distinct from 'boolean') then raise exception 'invalid flags';end if;
 update public.v4_nft_auction_broadcast_settings set
 enabled=(p_settings->>'enabled')::boolean,listing=(p_settings->>'listing')::boolean,started=(p_settings->>'started')::boolean,
 highest_bid=(p_settings->>'highest_bid')::boolean,ending_soon=(p_settings->>'ending_soon')::boolean,ended=(p_settings->>'ended')::boolean,sold=(p_settings->>'sold')::boolean,
 revision=revision+1,updated_at=clock_timestamp() where id=1 and revision=p_revision returning * into r;
 if not found then raise exception 'settings revision changed';end if;
 insert into public.v4_nft_auction_broadcast_audit(revision,actor,reason,settings) values(r.revision,p_actor,trim(p_reason),to_jsonb(r));
 return r.revision;
end $$;

-- Read current trusted projection only. Testnet and hidden/draft records
-- can never enter the official channel queue. No customer-controlled writes.
create function public.v4_auction_queue_notices()
returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 insert into public.v4_nft_auction_outbox(event_key,auction_ref,kind,title,amount_nano,deadline)
 select a.id::text||':'||e.kind||':'||e.suffix,a.id,e.kind,a.title,coalesce(a.highest_nano,a.opening_nano),a.ends_at
 from public.v4_nft_auctions a cross join public.v4_nft_auction_broadcast_settings s
 cross join lateral (values
 ('listing','1',s.listing and a.state in ('waiting_bid','active')),
 ('started','1',s.started and a.state='active' and a.started_at is not null),
 ('highest_bid',coalesce(a.highest_nano,'0'),s.highest_bid and a.state='active' and a.highest_nano is not null),
 ('ending_soon',coalesce(a.ends_at::text,'0'),s.ending_soon and a.state='active' and a.ends_at>a.observed_at and a.ends_at-a.observed_at<=3600 and a.ends_at>extract(epoch from clock_timestamp())),
 ('ended','1',s.ended and a.highest_nano is not null and a.state in ('ended','delivering','settlement_pending','settled')),
 ('sold','1',s.sold and a.state='settled' and a.highest_nano is not null and exists(select 1 from public.v4_nft_auction_bids b where b.auction_ref=a.id and b.state='settled' and b.receipt_hash is not null and b.principal_nano=a.highest_nano))
 ) e(kind,suffix,eligible)
 where s.id=1 and s.enabled and a.network_global_id=-239 and a.public_visible and not a.operations_hold and e.eligible
 and a.observed_at between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())
 on conflict(event_key) do nothing;
 get diagnostics n=row_count;return n;
end $$;

create function public.v4_auction_claim_notice()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.v4_nft_auction_outbox; s public.v4_nft_auction_broadcast_settings;
begin
 perform pg_catalog.pg_advisory_xact_lock(74210921);
 select * into s from public.v4_nft_auction_broadcast_settings where id=1 for update;
 if not s.enabled then return null;end if;
 -- Drop superseded highest-bid notices and events no longer public/eligible.
 update public.v4_nft_auction_outbox o set status='suppressed'
 from public.v4_nft_auctions a where a.id=o.auction_ref and o.status='pending' and
 (not a.public_visible or a.operations_hold or a.network_global_id<>-239 or a.state in ('cancelled','quarantined')
 or not coalesce((to_jsonb(s)->>o.kind)::boolean,false)
 or (o.kind in ('listing','started','highest_bid','ending_soon') and a.state not in ('waiting_bid','active'))
 or (o.kind='highest_bid' and o.amount_nano is distinct from a.highest_nano)
 or (o.kind='ending_soon' and (a.ends_at is distinct from o.deadline or a.ends_at<=extract(epoch from clock_timestamp()))));
 -- At most one attempt per minute across all workers. Timeout after claim
 -- is deliberately uncertain, not eligible for automatic resending.
 if exists(select 1 from public.v4_nft_auction_outbox where attempted_at>clock_timestamp()-interval '60 seconds') then return null;end if;
 select o.* into r from public.v4_nft_auction_outbox o join public.v4_nft_auctions a on a.id=o.auction_ref
 where o.status='pending' and o.available_at<=clock_timestamp() and o.attempts<5
 and a.observed_at between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())
 order by case o.kind when 'sold' then 0 when 'ended' then 1 else 2 end,o.created_at,o.event_key limit 1 for update of o skip locked;
 if not found then return null;end if;
 update public.v4_nft_auction_outbox set status='uncertain',attempted_at=clock_timestamp(),attempts=attempts+1,lease=gen_random_uuid()
 where event_key=r.event_key returning * into r;
 return to_jsonb(r);
end $$;

create function public.v4_auction_finish_notice(p_key text,p_lease uuid,p_result text,p_message text,p_delay integer)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_result not in ('sent','retry','failed','uncertain') or (p_result='sent' and coalesce(p_message,'') !~ '^[1-9][0-9]{0,19}$') then raise exception 'invalid delivery result';end if;
 update public.v4_nft_auction_outbox set
 status=case when p_result='retry' and attempts<5 then 'pending' when p_result='retry' then 'failed' else p_result end,
 available_at=clock_timestamp()+make_interval(secs=>greatest(60,least(coalesce(p_delay,60),3600))),
 message_id=case when p_result='sent' then p_message else null end,
 last_error=case when p_result='sent' then null else p_result end,lease=null
 where event_key=p_key and lease=p_lease and status='uncertain';
 return found;
end $$;
revoke all on function public.v4_auction_save_broadcast(uuid,integer,text,jsonb),public.v4_auction_queue_notices(),public.v4_auction_claim_notice(),public.v4_auction_finish_notice(text,uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.v4_auction_save_broadcast(uuid,integer,text,jsonb),public.v4_auction_queue_notices(),public.v4_auction_claim_notice(),public.v4_auction_finish_notice(text,uuid,text,text,integer) to service_role;
commit;
