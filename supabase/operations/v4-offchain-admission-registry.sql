begin;
-- Dormant candidate registry. No payment, deployment or signing authority.
-- A stable Telegram chat ID is the permanent key, even if namespace/code/keys change.
create table public.v4_offchain_admission_registry(
 chat_id text primary key references public.v4_offchain_channels(chat_id) on delete restrict on update restrict
  check(chat_id ~ '^-[1-9][0-9]{0,18}$' and chat_id::numeric>=-9223372036854775808),
 network_global_id integer not null check(network_global_id=-3),
 asset_commitment text not null unique check(asset_commitment ~ '^[0-9a-f]{64}$' and asset_commitment<>repeat('0',64)),
 admission_address text not null unique check(admission_address ~ '^0:[0-9a-f]{64}$' and admission_address<>'0:'||repeat('0',64)),
 code_hash text not null check(code_hash ~ '^[0-9a-f]{64}$' and code_hash<>repeat('0',64)),
 data_hash text not null check(data_hash ~ '^[0-9a-f]{64}$' and data_hash<>repeat('0',64)),
 created_at timestamptz not null default now()
);
alter table public.v4_offchain_admission_registry enable row level security;
revoke all on public.v4_offchain_admission_registry from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_admission_registry to service_role;
-- Only the trusted service role may insert offline-reviewed candidates. The
-- registry does not independently prove a StateInit or authorize a payment.
create function public.v4_offchain_register_admission_candidate(
 p_chat text,p_network integer,p_commitment text,p_address text,p_code text,p_data text
) returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare r public.v4_offchain_admission_registry%rowtype; result text;
begin
 if p_chat is null or p_chat !~ '^-[1-9][0-9]{0,18}$' or p_chat::numeric < -9223372036854775808
 or p_network is distinct from -3
 or p_commitment is null or p_commitment !~ '^[0-9a-f]{64}$' or p_commitment=repeat('0',64)
 or p_address is null or p_address !~ '^0:[0-9a-f]{64}$' or p_address='0:'||repeat('0',64)
 or p_code is null or p_code !~ '^[0-9a-f]{64}$' or p_code=repeat('0',64)
 or p_data is null or p_data !~ '^[0-9a-f]{64}$' or p_data=repeat('0',64)
 then raise exception 'Invalid dormant candidate identity'; end if;
 -- This is a registration transaction, not a reservation or listing lock.
 -- Uniqueness constraints serialize races even across different chat IDs.
 if not exists(select 1 from public.v4_offchain_channels where chat_id=p_chat) then
  raise exception 'Unknown Telegram asset';
 end if;
 insert into public.v4_offchain_admission_registry(chat_id,network_global_id,asset_commitment,admission_address,code_hash,data_hash)
 values(p_chat,p_network,p_commitment,p_address,p_code,p_data)
 on conflict do nothing returning * into r;
 if found then result:='registered';
 else
  select * into r from public.v4_offchain_admission_registry where chat_id=p_chat;
  if found and r.network_global_id=p_network and r.asset_commitment=p_commitment and r.admission_address=p_address and r.code_hash=p_code and r.data_hash=p_data
  then result:='matched'; else result:='conflict'; end if;
 end if;
 return jsonb_build_object('status',result,'may_deploy',false,'may_sign',false,'may_broadcast',false,'payment_enabled',false);
end $fn$;
revoke all on function public.v4_offchain_register_admission_candidate(text,integer,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_register_admission_candidate(text,integer,text,text,text,text) to service_role;
commit;
