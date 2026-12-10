begin;
create table public.ads_account_penalties(
 id uuid primary key default gen_random_uuid(),wallet_raw text not null references public.ads_accounts(wallet_raw),
 actor uuid not null,reason text not null check(length(trim(reason)) between 5 and 500),
 created_at timestamptz not null default now(),expires_at timestamptz,ended_at timestamptz,ended_by uuid,end_reason text,
 check(expires_at is null or expires_at>created_at)
);
create unique index ads_penalty_active on public.ads_account_penalties(wallet_raw) where ended_at is null;
create index ads_penalty_expiry on public.ads_account_penalties(expires_at) where ended_at is null;
create table public.ads_account_penalty_appeals(
 id uuid primary key default gen_random_uuid(),penalty_id uuid unique not null references public.ads_account_penalties(id),
 wallet_raw text not null references public.ads_accounts(wallet_raw),reason text not null check(length(trim(reason)) between 10 and 500),
 created_at timestamptz not null default now(),state text not null default 'open' check(state in ('open','accepted','denied','closed')),
 decided_at timestamptz,decided_by uuid,decision_reason text
);
alter table public.ads_account_penalties enable row level security;
alter table public.ads_account_penalty_appeals enable row level security;
revoke all on public.ads_account_penalties,public.ads_account_penalty_appeals from public,anon,authenticated;
grant select,insert,update on public.ads_account_penalties,public.ads_account_penalty_appeals to service_role;
create function public.ads_set_account_penalty(p_actor uuid,p_wallet text,p_frozen boolean,p_reason text,p_hours integer)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v uuid;
begin
 if p_actor is null or p_frozen is null or p_reason is null or length(trim(p_reason)) not between 5 and 500 or (p_hours is not null and (not p_frozen or p_hours not between 1 and 8760)) then raise exception 'Invalid penalty';end if;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet for update;
 if not found then raise exception 'Missing account';end if;
 update public.ads_account_penalties set ended_at=now(),ended_by=p_actor,end_reason=trim(p_reason) where wallet_raw=p_wallet and ended_at is null;
 update public.ads_account_penalty_appeals set state='closed',decided_at=now(),decided_by=p_actor,decision_reason='Penalty superseded or lifted' where wallet_raw=p_wallet and state='open';
 if p_frozen then
  insert into public.ads_account_penalties(wallet_raw,actor,reason,expires_at) values(p_wallet,p_actor,trim(p_reason),case when p_hours is null then null else now()+make_interval(hours=>p_hours) end) returning id into v;
 end if;
 update public.ads_accounts set frozen=p_frozen where wallet_raw=p_wallet;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'account-freeze',p_wallet,jsonb_build_object('frozen',p_frozen,'reason',trim(p_reason),'hours',p_hours,'penalty_id',v));
 return v;
end $$;
create or replace function public.ads_freeze_account(p_actor uuid,p_wallet text,p_frozen boolean,p_reason text)
returns void language plpgsql security invoker set search_path='' as $$
begin perform public.ads_set_account_penalty(p_actor,p_wallet,p_frozen,p_reason,null);end $$;
create function public.ads_expire_account_penalties(p_limit integer)
returns integer language plpgsql security invoker set search_path='' as $$
declare w text;v uuid;n integer:=0;
begin
 for w in select a.wallet_raw from public.ads_accounts a join public.ads_account_penalties p on p.wallet_raw=a.wallet_raw
 where a.frozen and p.ended_at is null and p.expires_at<=now()
 order by p.expires_at,a.wallet_raw limit greatest(1,least(coalesce(p_limit,50),100)) for update of a skip locked
 loop
  update public.ads_account_penalties set ended_at=now(),end_reason='Temporary suspension expired' where wallet_raw=w and ended_at is null and expires_at<=now() returning id into v;
  if found then
   update public.ads_accounts set frozen=false where wallet_raw=w;
   update public.ads_account_penalty_appeals set state='closed',decided_at=now(),decision_reason='Temporary suspension expired' where penalty_id=v and state='open';
   n:=n+1;
  end if;
 end loop;
 return n;
end $$;
create function public.ads_account_penalty_snapshot(p_wallet text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('active',(select jsonb_build_object('id',p.id,'reason',p.reason,'created_at',p.created_at,'expires_at',p.expires_at,'appeal_state',ap.state,'decision_reason',ap.decision_reason) from public.ads_account_penalties p left join public.ads_account_penalty_appeals ap on ap.penalty_id=p.id where p.wallet_raw=p_wallet and p.ended_at is null),
 'history',coalesce((select jsonb_agg(to_jsonb(h)) from (select p.id,p.reason,p.created_at,p.expires_at,p.ended_at,p.end_reason,ap.state as appeal_state,ap.decision_reason from public.ads_account_penalties p left join public.ads_account_penalty_appeals ap on ap.penalty_id=p.id where p.wallet_raw=p_wallet order by p.created_at desc limit 30)h),'[]'::jsonb));
$$;
create function public.ads_appeal_account_penalty(p_wallet text,p_penalty uuid,p_reason text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v uuid;
begin
 if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'Invalid appeal';end if;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and frozen for update;
 if not found then raise exception 'No active suspension';end if;
 perform 1 from public.ads_account_penalties where id=p_penalty and wallet_raw=p_wallet and ended_at is null for update;
 if not found then raise exception 'No active suspension';end if;
 insert into public.ads_account_penalty_appeals(penalty_id,wallet_raw,reason) values(p_penalty,p_wallet,trim(p_reason)) on conflict(penalty_id) do nothing returning id into v;
 if v is null then raise exception 'Already appealed';end if;
 return v;
end $$;
create function public.ads_decide_account_penalty_appeal(p_actor uuid,p_id uuid,p_accept boolean,p_reason text)
returns void language plpgsql security invoker set search_path='' as $$
declare w text;a public.ads_account_penalty_appeals%rowtype;
begin
 if p_actor is null or p_accept is null or p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'Invalid appeal decision';end if;
 select wallet_raw into strict w from public.ads_account_penalty_appeals where id=p_id;
 perform 1 from public.ads_accounts where wallet_raw=w and frozen for update;
 if not found then raise exception 'No active suspension';end if;
 select * into strict a from public.ads_account_penalty_appeals where id=p_id and state='open' for update;
 perform 1 from public.ads_account_penalties where id=a.penalty_id and wallet_raw=w and ended_at is null for update;
 if not found then raise exception 'No active suspension';end if;
 update public.ads_account_penalty_appeals set state=case when p_accept then 'accepted' else 'denied' end,decided_at=now(),decided_by=p_actor,decision_reason=trim(p_reason) where id=p_id;
 if p_accept then
  update public.ads_account_penalties set ended_at=now(),ended_by=p_actor,end_reason=trim(p_reason) where id=a.penalty_id;
  update public.ads_accounts set frozen=false where wallet_raw=w;
 end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'account-penalty-appeal',w,jsonb_build_object('appeal_id',p_id,'accepted',p_accept,'reason',trim(p_reason)));
end $$;
create function public.ads_admin_penalty_appeals()
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select ap.id,ap.penalty_id,ap.wallet_raw,ap.reason,ap.state,ap.created_at,ap.decision_reason,p.reason as penalty_reason,p.expires_at from public.ads_account_penalty_appeals ap join public.ads_account_penalties p on p.id=ap.penalty_id order by (ap.state='open') desc,ap.created_at desc limit 200)a;
$$;
revoke all on function public.ads_set_account_penalty(uuid,text,boolean,text,integer) from public,anon,authenticated;
grant execute on function public.ads_set_account_penalty(uuid,text,boolean,text,integer) to service_role;
revoke all on function public.ads_expire_account_penalties(integer) from public,anon,authenticated;
grant execute on function public.ads_expire_account_penalties(integer) to service_role;
revoke all on function public.ads_account_penalty_snapshot(text) from public,anon,authenticated;
grant execute on function public.ads_account_penalty_snapshot(text) to service_role;
revoke all on function public.ads_appeal_account_penalty(text,uuid,text) from public,anon,authenticated;
grant execute on function public.ads_appeal_account_penalty(text,uuid,text) to service_role;
revoke all on function public.ads_decide_account_penalty_appeal(uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.ads_decide_account_penalty_appeal(uuid,uuid,boolean,text) to service_role;
revoke all on function public.ads_admin_penalty_appeals() from public,anon,authenticated;
grant execute on function public.ads_admin_penalty_appeals() to service_role;
commit;