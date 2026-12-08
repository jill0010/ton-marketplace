begin;
-- Exceptions are diagnostic records only; never mark a payment as received.
create table if not exists public.v4_premium_payment_exceptions(
 invoice_id uuid primary key references public.v4_premium_stablecoin_invoices(id),
 reason text not null check(reason in ('multiple_candidates','scan_unresolved','reconciliation_failed','expired_unresolved')),
 occurrences bigint not null default 1,
 candidate_hashes jsonb not null default '[]'::jsonb,
 first_seen_at timestamptz not null default now(),
 last_seen_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id),
 review_note text
);
alter table public.v4_premium_payment_exceptions enable row level security;
revoke all on public.v4_premium_payment_exceptions from public,anon,authenticated;
grant select,insert,update on public.v4_premium_payment_exceptions to service_role;
create or replace function public.v4_record_premium_payment_exception(p_invoice_id uuid,p_lease_id uuid,p_reason text,p_hashes jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if p_reason not in ('multiple_candidates','scan_unresolved','reconciliation_failed','expired_unresolved') or jsonb_typeof(p_hashes) is distinct from 'array' or jsonb_array_length(p_hashes)>20 or exists(select 1 from jsonb_array_elements_text(p_hashes) h where h !~ '^(0x)?[0-9a-f]{64}$') then raise exception 'invalid diagnostic'; end if;
 if not exists(select 1 from public.v4_premium_evm_scan_state where invoice_id=p_invoice_id and lease_id=p_lease_id and leased_until>now()) then return false; end if;
 if exists(select 1 from public.v4_premium_stablecoin_receipts where invoice_id=p_invoice_id) then return false; end if;
 insert into public.v4_premium_payment_exceptions(invoice_id,reason,candidate_hashes) values(p_invoice_id,p_reason,p_hashes)
 on conflict(invoice_id) do update set reason=excluded.reason,candidate_hashes=excluded.candidate_hashes,occurrences=v4_premium_payment_exceptions.occurrences+1,last_seen_at=now(),reviewed_at=null,reviewed_by=null,review_note=null;
 return true;
end $$;
create or replace function public.v4_review_premium_payment_exception(p_invoice_id uuid,p_actor_id uuid,p_note text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid or p_note is null or length(btrim(p_note)) not between 1 and 1000 then raise exception 'invalid review'; end if;
 update public.v4_premium_payment_exceptions set reviewed_at=now(),reviewed_by=p_actor_id,review_note=btrim(p_note) where invoice_id=p_invoice_id;
 return found;
end $$;
revoke all on function public.v4_record_premium_payment_exception(uuid,uuid,text,jsonb),public.v4_review_premium_payment_exception(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.v4_record_premium_payment_exception(uuid,uuid,text,jsonb),public.v4_review_premium_payment_exception(uuid,uuid,text) to service_role;
commit;
