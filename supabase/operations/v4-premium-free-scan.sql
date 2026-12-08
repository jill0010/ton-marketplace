begin;
alter table public.v4_premium_evm_scan_state add column if not exists next_scan_block bigint check(next_scan_block>=0);
alter table public.v4_premium_evm_scan_state add column if not exists scan_complete boolean not null default false;
alter table public.v4_premium_evm_scan_state add column if not exists consecutive_failures integer not null default 0 check(consecutive_failures>=0);
create or replace function public.v4_claim_premium_evm_scan()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare i public.v4_premium_stablecoin_invoices%rowtype; k uuid;
begin
 select x.* into i from public.v4_premium_stablecoin_invoices x
 left join public.v4_premium_evm_scan_state s on s.invoice_id=x.id
 where x.network in ('ETH','POL','BSC','Base','TRX','TON') and x.expires_at>now()-interval '7 days'
 and not exists(select 1 from public.v4_premium_stablecoin_receipts r where r.invoice_id=x.id)
 and (s.invoice_id is null or (s.leased_until<=now() and s.next_scan_at<=now()))
 order by coalesce(s.next_scan_at,x.created_at),x.id
 limit 1 for update of x skip locked;
 if not found then return null; end if;
 k:=gen_random_uuid();
 insert into public.v4_premium_evm_scan_state(invoice_id,lease_id,leased_until,next_scan_at)
 values(i.id,k,now()+interval '5 minutes',now())
 on conflict(invoice_id) do update set lease_id=excluded.lease_id,leased_until=excluded.leased_until;
 return to_jsonb(i)||jsonb_build_object('lease_id',k,'amount_micros',i.amount_micros::text,'next_scan_block',(select s.next_scan_block::text from public.v4_premium_evm_scan_state s where s.invoice_id=i.id),'scan_complete',(select s.scan_complete from public.v4_premium_evm_scan_state s where s.invoice_id=i.id));
end $$;
create or replace function public.v4_finish_premium_free_scan(p_invoice_id uuid,p_lease_id uuid,p_failed boolean,p_next_block bigint,p_complete boolean)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare s public.v4_premium_evm_scan_state%rowtype;i public.v4_premium_stablecoin_invoices%rowtype;
begin
 select * into s from public.v4_premium_evm_scan_state where invoice_id=p_invoice_id and lease_id=p_lease_id for update;
 if not found or s.leased_until<=now() then return false;end if;
 select * into i from public.v4_premium_stablecoin_invoices where id=p_invoice_id;
 if not found then return false;end if;
 if p_failed is null or p_complete is null or (p_failed and (p_next_block is not null or p_complete)) or (p_next_block is not null and (i.network not in ('ETH','POL','BSC','Base') or p_next_block<0 or p_next_block<coalesce(s.next_scan_block,0))) or (p_complete and (p_next_block is null or i.network not in ('ETH','POL','BSC','Base'))) then raise exception 'invalid cursor progress';end if;
 update public.v4_premium_evm_scan_state set leased_until=now(),
 next_scan_at=now()+case when p_failed then make_interval(mins=>least(60,5*(1<<least(s.consecutive_failures,4)))) when p_complete or i.expires_at<now()-interval '1 day' then interval '6 hours' when i.expires_at<now() then interval '15 minutes' else interval '1 minute' end,
 attempts=attempts+1,last_failed=p_failed,consecutive_failures=case when p_failed then least(s.consecutive_failures+1,16) else 0 end,
 next_scan_block=coalesce(p_next_block,s.next_scan_block),scan_complete=s.scan_complete or p_complete
 where invoice_id=p_invoice_id and lease_id=p_lease_id;
 return found;
end $$;
revoke all on function public.v4_claim_premium_evm_scan(),public.v4_finish_premium_free_scan(uuid,uuid,boolean,bigint,boolean) from public,anon,authenticated;
grant execute on function public.v4_claim_premium_evm_scan(),public.v4_finish_premium_free_scan(uuid,uuid,boolean,bigint,boolean) to service_role;
commit;
