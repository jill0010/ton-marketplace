begin;
-- Claims are untrusted reports; verified transfer evidence is not a buyer ownership proof.
create table if not exists public.v4_premium_unmatched_claims(
 id uuid primary key default gen_random_uuid(),
 invoice_id uuid not null references public.v4_premium_stablecoin_invoices(id),
 user_id uuid not null references auth.users(id),
 tx_hash text not null check(tx_hash ~ '^[0-9a-f]{64}$'),
 claimed_amount_micros bigint not null check(claimed_amount_micros between 1 and 9007199254740991),
 created_at timestamptz not null default now(),
 state text not null default 'reported' check(state in ('reported','verified_transfer','rejected')),
 unique(invoice_id,tx_hash,claimed_amount_micros)
);
create table if not exists public.v4_premium_unmatched_transfers(
 network text not null,event_id text not null,
 claim_id uuid not null references public.v4_premium_unmatched_claims(id),
 amount_micros bigint not null check(amount_micros>0),
 evidence jsonb not null,
 classification text not null check(classification in ('late','amount_mismatch','duplicate_payment')),
 verified_at timestamptz not null default now(),
 primary key(network,event_id)
);
alter table public.v4_premium_unmatched_claims enable row level security;
alter table public.v4_premium_unmatched_transfers enable row level security;
revoke all on public.v4_premium_unmatched_claims,public.v4_premium_unmatched_transfers from public,anon,authenticated;
grant select,insert,update on public.v4_premium_unmatched_claims to service_role;
grant select,insert on public.v4_premium_unmatched_transfers to service_role;
create or replace function public.v4_report_premium_unmatched(p_invoice uuid,p_user uuid,p_wallet text,p_hash text,p_amount bigint)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare i public.v4_premium_stablecoin_invoices%rowtype; k uuid;
begin
 select * into i from public.v4_premium_stablecoin_invoices where id=p_invoice and user_id=p_user and buyer_wallet=p_wallet for update;
 if not found or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_amount is null or p_amount not between 1 and 9007199254740991 then raise exception 'invalid report'; end if;
 select id into k from public.v4_premium_unmatched_claims where invoice_id=i.id and tx_hash=p_hash and claimed_amount_micros=p_amount;
 if found then return k; end if;
 if (select count(*) from public.v4_premium_unmatched_claims where invoice_id=i.id)>=10 then raise exception 'report limit'; end if;
 insert into public.v4_premium_unmatched_claims(invoice_id,user_id,tx_hash,claimed_amount_micros) values(i.id,p_user,p_hash,p_amount) returning id into k;
 return k;
end $$;
create or replace function public.v4_record_premium_unmatched(p_claim uuid,p_actor uuid,p_evidence jsonb)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.v4_premium_unmatched_claims%rowtype;i public.v4_premium_stablecoin_invoices%rowtype;t timestamptz;event text;kind text;
begin
 if p_actor is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required';end if;
 select * into c from public.v4_premium_unmatched_claims where id=p_claim for update;
 if not found or c.state<>'reported' then raise exception 'claim not pending';end if;
 select * into i from public.v4_premium_stablecoin_invoices where id=c.invoice_id for update;
 event:=p_evidence->>'eventId';t:=(p_evidence->>'chainTimestamp')::timestamptz;
 if event is null or event !~ '^(0x)?[0-9a-f]{64}:[0-9]+$' or regexp_replace(split_part(event,':',1),'^0x','') is distinct from c.tx_hash or regexp_replace(p_evidence->>'txHash','^0x','') is distinct from c.tx_hash or p_evidence->>'network' is distinct from i.network or p_evidence->>'amountMicros' is distinct from c.claimed_amount_micros::text or t is null or t<i.created_at or t>now() then raise exception 'evidence mismatch';end if;
 if i.network in ('ETH','POL','BSC','Base') then
  if p_evidence->>'receiver' is distinct from lower(i.receiver) or p_evidence->>'token' is distinct from lower(i.token_identifier) then raise exception 'route mismatch';end if;
 elsif p_evidence->>'receiver' is distinct from i.receiver or p_evidence->>'token' is distinct from i.token_identifier then raise exception 'route mismatch';end if;
 if exists(select 1 from public.v4_premium_stablecoin_receipts where network=i.network and event_id=event) then raise exception 'already allocated';end if;
 if exists(select 1 from public.v4_premium_refund_evidence where network=i.network and tx_hash=c.tx_hash) then raise exception 'already used as refund';end if;
 -- Do not quarantine a transfer that may belong to another valid invoice.
 if exists(select 1 from public.v4_premium_stablecoin_invoices x where x.id<>i.id and x.network=i.network and x.currency=i.currency and x.receiver=i.receiver and x.token_identifier=i.token_identifier and x.amount_micros=c.claimed_amount_micros and t between x.created_at and x.expires_at) then raise exception 'possible other invoice';end if;
 if exists(select 1 from public.v4_premium_stablecoin_receipts where invoice_id=i.id) then kind:='duplicate_payment';
 elsif c.claimed_amount_micros<>i.amount_micros then kind:='amount_mismatch';
 elsif t>i.expires_at then kind:='late';
 else raise exception 'normal payment: use regular verifier';end if;
 insert into public.v4_premium_unmatched_transfers(network,event_id,claim_id,amount_micros,evidence,classification) values(i.network,event,c.id,c.claimed_amount_micros,p_evidence,kind);
 update public.v4_premium_unmatched_claims set state='verified_transfer' where id=c.id;
 return kind;
end $$;
revoke all on function public.v4_report_premium_unmatched(uuid,uuid,text,text,bigint),public.v4_record_premium_unmatched(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.v4_report_premium_unmatched(uuid,uuid,text,text,bigint),public.v4_record_premium_unmatched(uuid,uuid,jsonb) to service_role;
commit;
