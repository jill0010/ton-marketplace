-- Apply after auction base and existing Telegram login schema. Disabled sender.
begin;
create table public.v4_auction_alert_preferences(
 wallet text primary key check(wallet ~ '^0:[a-f0-9]{64}$'),
 actor uuid not null,session_id uuid not null,
 telegram_id text not null check(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 consent_at timestamptz not null default clock_timestamp()
);
create table public.v4_auction_alert_outbox(
 event_key text primary key,auction_ref uuid not null references public.v4_nft_auctions(id),
 wallet text not null,actor uuid not null,session_id uuid not null,telegram_id text not null,
 consent_at timestamptz not null,kind text not null check(kind in ('highest_bid','ending_soon','sold')),
 title text not null,amount_nano text not null,deadline bigint,
 status text not null default 'pending' check(status in ('pending','uncertain','sent','failed','suppressed')),
 created_at timestamptz not null default clock_timestamp(),attempted_at timestamptz,
 available_at timestamptz not null default clock_timestamp(),attempts integer not null default 0,
 lease uuid,message_id text
);
create index v4_auction_alert_pending_idx on public.v4_auction_alert_outbox(available_at,created_at) where status='pending';
alter table public.v4_auction_alert_preferences enable row level security;
alter table public.v4_auction_alert_outbox enable row level security;
revoke all on public.v4_auction_alert_preferences,public.v4_auction_alert_outbox from public,anon,authenticated;
grant select,insert,update,delete on public.v4_auction_alert_preferences to service_role;
grant select,insert,update on public.v4_auction_alert_outbox to service_role;
create function public.v4_auction_alert_preference(p_wallet text,p_actor uuid,p_session uuid,p_enabled boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare t text;
begin
 if p_wallet is null or p_wallet !~ '^0:[a-f0-9]{64}$' or p_actor is null or p_session is null or p_enabled is null then raise exception 'invalid preference';end if;
 if not p_enabled then delete from public.v4_auction_alert_preferences where wallet=p_wallet;return false;end if;
 select telegram_id into t from public.v4_telegram_identities where actor=p_actor and session_id=p_session and expires_at>clock_timestamp();
 if not found then raise exception 'verified Telegram session required';end if;
 insert into public.v4_auction_alert_preferences(wallet,actor,session_id,telegram_id) values(p_wallet,p_actor,p_session,t)
 on conflict(wallet) do update set actor=excluded.actor,session_id=excluded.session_id,telegram_id=excluded.telegram_id,consent_at=clock_timestamp()
 where (v4_auction_alert_preferences.actor,v4_auction_alert_preferences.session_id,v4_auction_alert_preferences.telegram_id) is distinct from (excluded.actor,excluded.session_id,excluded.telegram_id);
 return true;
end $$;
create function public.v4_auction_queue_customer_alerts()
returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 insert into public.v4_auction_alert_outbox(event_key,auction_ref,wallet,actor,session_id,telegram_id,consent_at,kind,title,amount_nano,deadline)
 select distinct on (p.telegram_id,a.id,e.kind,e.suffix)
 p.telegram_id||':'||a.id::text||':'||e.kind||':'||e.suffix,a.id,p.wallet,p.actor,p.session_id,p.telegram_id,p.consent_at,e.kind,a.title,a.highest_nano,a.ends_at
 from public.v4_auction_alert_preferences p
 join public.v4_telegram_identities t on t.actor=p.actor and t.session_id=p.session_id and t.telegram_id=p.telegram_id and t.expires_at>clock_timestamp()
 join public.v4_auction_subscriptions w on w.wallet=p.wallet
 join public.v4_nft_auctions a on a.id=w.auction_ref
 cross join lateral (values
 ('highest_bid',coalesce(a.highest_nano,'0'),a.state='active' and a.highest_nano is not null and exists(select 1 from public.v4_nft_auction_bids b where b.auction_ref=a.id and b.state='leading' and b.principal_nano=a.highest_nano and to_timestamp(b.accepted_at)>=greatest(w.created_at,p.consent_at))),
 ('ending_soon',coalesce(a.ends_at::text,'0'),a.state='active' and a.ends_at>extract(epoch from clock_timestamp()) and a.ends_at<=extract(epoch from clock_timestamp())+3600),
 ('sold','1',a.state='settled' and exists(select 1 from public.v4_nft_auction_bids b where b.auction_ref=a.id and b.state='settled' and b.receipt_hash is not null and b.principal_nano=a.highest_nano))
 ) e(kind,suffix,eligible)
 where a.network_global_id=-239 and a.public_visible and not a.operations_hold and a.highest_nano is not null and e.eligible
 and a.observed_at between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())
 and to_timestamp(a.observed_at)>=greatest(w.created_at,p.consent_at)
 order by p.telegram_id,a.id,e.kind,e.suffix,p.wallet
 limit 500 on conflict(event_key) do nothing;
 get diagnostics n=row_count;return n;
end $$;
create function public.v4_auction_claim_customer_alert()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.v4_auction_alert_outbox;
begin
 perform pg_catalog.pg_advisory_xact_lock(74210922);
 update public.v4_auction_alert_outbox o set status='suppressed' where o.status='pending' and (
 not exists(select 1 from public.v4_auction_alert_preferences p join public.v4_telegram_identities t on t.session_id=p.session_id and t.actor=p.actor and t.telegram_id=p.telegram_id
 join public.v4_auction_subscriptions w on w.wallet=p.wallet and w.auction_ref=o.auction_ref
 where p.wallet=o.wallet and p.actor=o.actor and p.session_id=o.session_id and p.telegram_id=o.telegram_id and p.consent_at=o.consent_at and t.expires_at>clock_timestamp())
 or not exists(select 1 from public.v4_nft_auctions a where a.id=o.auction_ref and a.network_global_id=-239 and a.public_visible and not a.operations_hold and (
 (o.kind='highest_bid' and a.state='active' and a.highest_nano=o.amount_nano) or
 (o.kind='ending_soon' and a.state='active' and a.ends_at=o.deadline and a.ends_at>extract(epoch from clock_timestamp())) or
 (o.kind='sold' and a.state='settled' and exists(select 1 from public.v4_nft_auction_bids b where b.auction_ref=a.id and b.state='settled' and b.receipt_hash is not null and b.principal_nano=a.highest_nano)))));
 if exists(select 1 from public.v4_auction_alert_outbox where attempted_at>clock_timestamp()-interval '2 seconds') then return null;end if;
 select o.* into r from public.v4_auction_alert_outbox o join public.v4_nft_auctions a on a.id=o.auction_ref
 where o.status='pending' and o.available_at<=clock_timestamp() and o.attempts<5 and a.observed_at between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())
 and not exists(select 1 from public.v4_auction_alert_outbox x where x.telegram_id=o.telegram_id and x.attempted_at>clock_timestamp()-interval '60 seconds')
 order by o.created_at,o.event_key limit 1 for update of o skip locked;
 if not found then return null;end if;
 update public.v4_auction_alert_outbox set status='uncertain',attempted_at=clock_timestamp(),attempts=attempts+1,lease=gen_random_uuid() where event_key=r.event_key returning * into r;
 return to_jsonb(r);
end $$;
create function public.v4_auction_finish_customer_alert(p_key text,p_lease uuid,p_result text,p_message text,p_delay integer)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_result is null or p_result not in ('sent','retry','failed','uncertain') or (p_result='sent' and coalesce(p_message,'') !~ '^[1-9][0-9]{0,19}$') then raise exception 'invalid result';end if;
 update public.v4_auction_alert_outbox set status=case when p_result='retry' and attempts<5 then 'pending' when p_result='retry' then 'failed' else p_result end,
 available_at=clock_timestamp()+make_interval(secs=>greatest(60,least(coalesce(p_delay,60),3600))),message_id=case when p_result='sent' then p_message else null end,lease=null
 where event_key=p_key and lease=p_lease and status='uncertain';return found;
end $$;
revoke all on function public.v4_auction_alert_preference(text,uuid,uuid,boolean),public.v4_auction_queue_customer_alerts(),public.v4_auction_claim_customer_alert(),public.v4_auction_finish_customer_alert(text,uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.v4_auction_alert_preference(text,uuid,uuid,boolean),public.v4_auction_queue_customer_alerts(),public.v4_auction_claim_customer_alert(),public.v4_auction_finish_customer_alert(text,uuid,text,text,integer) to service_role;
commit;
