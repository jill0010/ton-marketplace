begin;
alter table public.premium_orders drop constraint if exists premium_orders_status_check;
alter table public.premium_orders add constraint premium_orders_status_check check(status in ('pending','payment_submitted','payment_detected','paid','processing','completed','expired','cancelled','exception','refund_requested','refund_pending','refunded'));
create table if not exists public.v4_premium_refunds(
 order_id uuid primary key references public.premium_orders(id),
 user_id uuid not null references auth.users(id),
 previous_status text not null check(previous_status in ('payment_detected','paid','processing')),
 network text not null, original_sender text not null, amount numeric not null check(amount>0),
 state text not null check(state in ('requested','approved','rejected','manually_recorded')),
 reason text not null check(length(reason) between 1 and 1000),
 requested_at timestamptz not null default now(),
 operator_id uuid references auth.users(id), reviewed_at timestamptz,
 refund_tx text, recorded_at timestamptz,
 unique(network,refund_tx)
);
alter table public.v4_premium_refunds enable row level security;
revoke all on public.v4_premium_refunds from public,anon,authenticated;
grant select,insert,update on public.v4_premium_refunds to service_role;
create table if not exists public.v4_premium_refund_evidence(
 order_id uuid primary key references public.v4_premium_refunds(order_id),
 network text not null, tx_hash text not null check(tx_hash ~ '^[0-9a-f]{64}(p_order_id uuid,p_user_id uuid,p_wallet text,p_reason text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.premium_orders%rowtype; p public.premium_payments%rowtype;
begin
 select * into o from public.premium_orders where id=p_order_id and user_id=p_user_id and buyer_wallet=p_wallet for update;
 if not found or o.status not in ('payment_detected','paid','processing') or p_reason is null or length(btrim(p_reason)) not between 1 and 1000 then raise exception 'refund unavailable'; end if;
 select * into p from public.premium_payments where order_id=o.id and chain_status='confirmed' for update;
 if not found or nullif(btrim(p.sender_wallet),'') is null then raise exception 'original payment not verified'; end if;
 insert into public.v4_premium_refunds(order_id,user_id,previous_status,network,original_sender,amount,state,reason)
 values(o.id,p_user_id,o.status,p.network,p.sender_wallet,p.amount,'requested',btrim(p_reason));
 update public.premium_orders set status='refund_requested',updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_user_id,'refund_requested',o.status,'refund_requested',btrim(p_reason));
 return jsonb_build_object('status','refund_requested');
end $$;
create or replace function public.v4_admin_premium_refund(p_order_id uuid,p_actor_id uuid,p_action text,p_tx text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.premium_orders%rowtype; r public.v4_premium_refunds%rowtype; next_status text; next_state text;
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required'; end if;
 select * into o from public.premium_orders where id=p_order_id for update;
 if not found then raise exception 'order missing'; end if;
 select * into r from public.v4_premium_refunds where order_id=o.id for update;
 if not found then raise exception 'request missing'; end if;
 if p_action='approve_refund' and o.status='refund_requested' and r.state='requested' then next_status:='refund_pending';next_state:='approved';
 elsif p_action='reject_refund' and o.status='refund_requested' and r.state='requested' then next_status:=r.previous_status;next_state:='rejected';
 elsif p_action='record_manual_refund' and o.status='refund_pending' and r.state='approved' then
  if p_tx is null or p_tx !~ '^(0x)?[0-9a-f]{64}
  if exists(select 1 from public.premium_payments p where p.order_id=o.id and (lower(p.tx_hash)=lower(p_tx) or lower(p.tx_hash) like '%:'||lower(p_tx)||':%')) then raise exception 'refund reference equals incoming payment'; end if;
  next_status:='refunded';next_state:='manually_recorded';
 else raise exception 'invalid refund transition'; end if;
 update public.v4_premium_refunds set state=next_state,operator_id=p_actor_id,reviewed_at=coalesce(reviewed_at,now()),refund_tx=case when next_state='manually_recorded' then regexp_replace(lower(p_tx),'^0x','') else refund_tx end,recorded_at=case when next_state='manually_recorded' then now() else recorded_at end where order_id=o.id;
 update public.premium_orders set status=next_status,updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_actor_id,p_action,o.status,next_status,case when next_state='manually_recorded' then case when exists(select 1 from public.v4_premium_refund_evidence where order_id=o.id) then 'Independent chain verification of manual refund: '||p_tx else 'Administrator manually recorded refund transaction; not independently verified: '||p_tx end else 'Administrator reviewed refund' end);
 return jsonb_build_object('status',next_status);
end $$;
revoke all on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) to service_role;
create or replace function public.v4_record_verified_premium_refund(p_order_id uuid,p_actor_id uuid,p_tx text,p_evidence jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $
declare o public.premium_orders%rowtype; i public.v4_premium_stablecoin_invoices%rowtype; r public.v4_premium_refunds%rowtype; h text; t timestamptz;
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required'; end if;
 select * into o from public.premium_orders where id=p_order_id for update;
 if not found or o.status<>'refund_pending' then raise exception 'order unavailable'; end if;
 select * into r from public.v4_premium_refunds where order_id=o.id for update;
 if not found or r.state<>'approved' then raise exception 'refund unavailable'; end if;
 select * into i from public.v4_premium_stablecoin_invoices where id=o.id;
 if not found then raise exception 'invoice unavailable'; end if;
 h:=regexp_replace(lower(p_tx),'^0x','');
 t:=(p_evidence->>'chainTimestamp')::timestamptz;
 if h is null or h !~ '^[0-9a-f]{64}
 then raise exception 'invalid refund reference'; end if;
  if exists(select 1 from public.v4_premium_stablecoin_invoices where id=o.id) and not exists(select 1 from public.v4_premium_refund_evidence where order_id=o.id and tx_hash=regexp_replace(lower(p_tx),'^0x','')) then raise exception 'independent refund evidence required'; end if;
  if exists(select 1 from public.premium_payments p where p.order_id=o.id and (lower(p.tx_hash)=lower(p_tx) or lower(p.tx_hash) like '%:'||lower(p_tx)||':%')) then raise exception 'refund reference equals incoming payment'; end if;
  next_status:='refunded';next_state:='manually_recorded';
 else raise exception 'invalid refund transition'; end if;
 update public.v4_premium_refunds set state=next_state,operator_id=p_actor_id,reviewed_at=coalesce(reviewed_at,now()),refund_tx=case when next_state='manually_recorded' then regexp_replace(lower(p_tx),'^0x','') else refund_tx end,recorded_at=case when next_state='manually_recorded' then now() else recorded_at end where order_id=o.id;
 update public.premium_orders set status=next_status,updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_actor_id,p_action,o.status,next_status,case when next_state='manually_recorded' then 'Administrator manually recorded refund transaction; not independently verified: '||p_tx else 'Administrator reviewed refund' end);
 return jsonb_build_object('status',next_status);
end $$;
revoke all on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) to service_role;
commit;
),
 evidence jsonb not null, verified_at timestamptz not null default now(),
 unique(network,tx_hash)
);
alter table public.v4_premium_refund_evidence enable row level security;
revoke all on public.v4_premium_refund_evidence from public,anon,authenticated;
grant select,insert on public.v4_premium_refund_evidence to service_role;
create or replace function public.v4_request_premium_refund(p_order_id uuid,p_user_id uuid,p_wallet text,p_reason text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.premium_orders%rowtype; p public.premium_payments%rowtype;
begin
 select * into o from public.premium_orders where id=p_order_id and user_id=p_user_id and buyer_wallet=p_wallet for update;
 if not found or o.status not in ('payment_detected','paid','processing') or p_reason is null or length(btrim(p_reason)) not between 1 and 1000 then raise exception 'refund unavailable'; end if;
 select * into p from public.premium_payments where order_id=o.id and chain_status='confirmed' for update;
 if not found or nullif(btrim(p.sender_wallet),'') is null then raise exception 'original payment not verified'; end if;
 insert into public.v4_premium_refunds(order_id,user_id,previous_status,network,original_sender,amount,state,reason)
 values(o.id,p_user_id,o.status,p.network,p.sender_wallet,p.amount,'requested',btrim(p_reason));
 update public.premium_orders set status='refund_requested',updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_user_id,'refund_requested',o.status,'refund_requested',btrim(p_reason));
 return jsonb_build_object('status','refund_requested');
end $$;
create or replace function public.v4_admin_premium_refund(p_order_id uuid,p_actor_id uuid,p_action text,p_tx text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.premium_orders%rowtype; r public.v4_premium_refunds%rowtype; next_status text; next_state text;
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required'; end if;
 select * into o from public.premium_orders where id=p_order_id for update;
 if not found then raise exception 'order missing'; end if;
 select * into r from public.v4_premium_refunds where order_id=o.id for update;
 if not found then raise exception 'request missing'; end if;
 if p_action='approve_refund' and o.status='refund_requested' and r.state='requested' then next_status:='refund_pending';next_state:='approved';
 elsif p_action='reject_refund' and o.status='refund_requested' and r.state='requested' then next_status:=r.previous_status;next_state:='rejected';
 elsif p_action='record_manual_refund' and o.status='refund_pending' and r.state='approved' then
  if p_tx is null or p_tx !~ '^(0x)?[0-9a-f]{64}
  if exists(select 1 from public.premium_payments p where p.order_id=o.id and (lower(p.tx_hash)=lower(p_tx) or lower(p.tx_hash) like '%:'||lower(p_tx)||':%')) then raise exception 'refund reference equals incoming payment'; end if;
  next_status:='refunded';next_state:='manually_recorded';
 else raise exception 'invalid refund transition'; end if;
 update public.v4_premium_refunds set state=next_state,operator_id=p_actor_id,reviewed_at=coalesce(reviewed_at,now()),refund_tx=case when next_state='manually_recorded' then regexp_replace(lower(p_tx),'^0x','') else refund_tx end,recorded_at=case when next_state='manually_recorded' then now() else recorded_at end where order_id=o.id;
 update public.premium_orders set status=next_status,updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_actor_id,p_action,o.status,next_status,case when next_state='manually_recorded' then 'Administrator manually recorded refund transaction; not independently verified: '||p_tx else 'Administrator reviewed refund' end);
 return jsonb_build_object('status',next_status);
end $$;
revoke all on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) to service_role;
commit;
 then raise exception 'invalid refund reference'; end if;
  if exists(select 1 from public.v4_premium_stablecoin_invoices where id=o.id) and not exists(select 1 from public.v4_premium_refund_evidence where order_id=o.id and tx_hash=regexp_replace(lower(p_tx),'^0x','')) then raise exception 'independent refund evidence required'; end if;
  if exists(select 1 from public.premium_payments p where p.order_id=o.id and (lower(p.tx_hash)=lower(p_tx) or lower(p.tx_hash) like '%:'||lower(p_tx)||':%')) then raise exception 'refund reference equals incoming payment'; end if;
  next_status:='refunded';next_state:='manually_recorded';
 else raise exception 'invalid refund transition'; end if;
 update public.v4_premium_refunds set state=next_state,operator_id=p_actor_id,reviewed_at=coalesce(reviewed_at,now()),refund_tx=case when next_state='manually_recorded' then regexp_replace(lower(p_tx),'^0x','') else refund_tx end,recorded_at=case when next_state='manually_recorded' then now() else recorded_at end where order_id=o.id;
 update public.premium_orders set status=next_status,updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_actor_id,p_action,o.status,next_status,case when next_state='manually_recorded' then 'Administrator manually recorded refund transaction; not independently verified: '||p_tx else 'Administrator reviewed refund' end);
 return jsonb_build_object('status',next_status);
end $$;
revoke all on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) to service_role;
commit;
 or regexp_replace(lower(p_evidence->>'txHash'),'^0x','') is distinct from h or p_evidence->>'network' is distinct from i.network or p_evidence->>'amountMicros' is distinct from i.amount_micros::text or t is null or t<r.reviewed_at or t>now() then raise exception 'refund evidence mismatch'; end if;
 if i.network in ('ETH','POL','BSC','Base') and (p_evidence->>'sender' is distinct from lower(i.receiver) or p_evidence->>'receiver' is distinct from lower(r.original_sender) or p_evidence->>'token' is distinct from lower(i.token_identifier)) then raise exception 'refund address mismatch'; end if;
 if i.network='TON' and (p_evidence->>'receiver' is distinct from r.original_sender or p_evidence->>'token' is distinct from i.token_identifier) then raise exception 'refund address mismatch'; end if;
 if i.network='TRX' and p_evidence->>'token' is distinct from i.token_identifier then raise exception 'refund token mismatch'; end if;
 if exists(select 1 from public.v4_premium_stablecoin_receipts where network=i.network and regexp_replace(split_part(event_id,':',1),'^0x','')=h) then raise exception 'incoming payment cannot be refund'; end if;
 insert into public.v4_premium_refund_evidence(order_id,network,tx_hash,evidence) values(o.id,i.network,h,p_evidence);
 return public.v4_admin_premium_refund(o.id,p_actor_id,'record_manual_refund',p_tx);
end $;
revoke all on function public.v4_record_verified_premium_refund(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.v4_record_verified_premium_refund(uuid,uuid,text,jsonb) to service_role;
commit;
 then raise exception 'invalid refund reference'; end if;
  if exists(select 1 from public.v4_premium_stablecoin_invoices where id=o.id) and not exists(select 1 from public.v4_premium_refund_evidence where order_id=o.id and tx_hash=regexp_replace(lower(p_tx),'^0x','')) then raise exception 'independent refund evidence required'; end if;
  if exists(select 1 from public.premium_payments p where p.order_id=o.id and (lower(p.tx_hash)=lower(p_tx) or lower(p.tx_hash) like '%:'||lower(p_tx)||':%')) then raise exception 'refund reference equals incoming payment'; end if;
  next_status:='refunded';next_state:='manually_recorded';
 else raise exception 'invalid refund transition'; end if;
 update public.v4_premium_refunds set state=next_state,operator_id=p_actor_id,reviewed_at=coalesce(reviewed_at,now()),refund_tx=case when next_state='manually_recorded' then regexp_replace(lower(p_tx),'^0x','') else refund_tx end,recorded_at=case when next_state='manually_recorded' then now() else recorded_at end where order_id=o.id;
 update public.premium_orders set status=next_status,updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_actor_id,p_action,o.status,next_status,case when next_state='manually_recorded' then 'Administrator manually recorded refund transaction; not independently verified: '||p_tx else 'Administrator reviewed refund' end);
 return jsonb_build_object('status',next_status);
end $$;
revoke all on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) to service_role;
commit;
),
 evidence jsonb not null, verified_at timestamptz not null default now(),
 unique(network,tx_hash)
);
alter table public.v4_premium_refund_evidence enable row level security;
revoke all on public.v4_premium_refund_evidence from public,anon,authenticated;
grant select,insert on public.v4_premium_refund_evidence to service_role;
create or replace function public.v4_request_premium_refund(p_order_id uuid,p_user_id uuid,p_wallet text,p_reason text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.premium_orders%rowtype; p public.premium_payments%rowtype;
begin
 select * into o from public.premium_orders where id=p_order_id and user_id=p_user_id and buyer_wallet=p_wallet for update;
 if not found or o.status not in ('payment_detected','paid','processing') or p_reason is null or length(btrim(p_reason)) not between 1 and 1000 then raise exception 'refund unavailable'; end if;
 select * into p from public.premium_payments where order_id=o.id and chain_status='confirmed' for update;
 if not found or nullif(btrim(p.sender_wallet),'') is null then raise exception 'original payment not verified'; end if;
 insert into public.v4_premium_refunds(order_id,user_id,previous_status,network,original_sender,amount,state,reason)
 values(o.id,p_user_id,o.status,p.network,p.sender_wallet,p.amount,'requested',btrim(p_reason));
 update public.premium_orders set status='refund_requested',updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_user_id,'refund_requested',o.status,'refund_requested',btrim(p_reason));
 return jsonb_build_object('status','refund_requested');
end $$;
create or replace function public.v4_admin_premium_refund(p_order_id uuid,p_actor_id uuid,p_action text,p_tx text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.premium_orders%rowtype; r public.v4_premium_refunds%rowtype; next_status text; next_state text;
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required'; end if;
 select * into o from public.premium_orders where id=p_order_id for update;
 if not found then raise exception 'order missing'; end if;
 select * into r from public.v4_premium_refunds where order_id=o.id for update;
 if not found then raise exception 'request missing'; end if;
 if p_action='approve_refund' and o.status='refund_requested' and r.state='requested' then next_status:='refund_pending';next_state:='approved';
 elsif p_action='reject_refund' and o.status='refund_requested' and r.state='requested' then next_status:=r.previous_status;next_state:='rejected';
 elsif p_action='record_manual_refund' and o.status='refund_pending' and r.state='approved' then
  if p_tx is null or p_tx !~ '^(0x)?[0-9a-f]{64}
  if exists(select 1 from public.premium_payments p where p.order_id=o.id and (lower(p.tx_hash)=lower(p_tx) or lower(p.tx_hash) like '%:'||lower(p_tx)||':%')) then raise exception 'refund reference equals incoming payment'; end if;
  next_status:='refunded';next_state:='manually_recorded';
 else raise exception 'invalid refund transition'; end if;
 update public.v4_premium_refunds set state=next_state,operator_id=p_actor_id,reviewed_at=coalesce(reviewed_at,now()),refund_tx=case when next_state='manually_recorded' then regexp_replace(lower(p_tx),'^0x','') else refund_tx end,recorded_at=case when next_state='manually_recorded' then now() else recorded_at end where order_id=o.id;
 update public.premium_orders set status=next_status,updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_actor_id,p_action,o.status,next_status,case when next_state='manually_recorded' then 'Administrator manually recorded refund transaction; not independently verified: '||p_tx else 'Administrator reviewed refund' end);
 return jsonb_build_object('status',next_status);
end $$;
revoke all on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) to service_role;
commit;
 then raise exception 'invalid refund reference'; end if;
  if exists(select 1 from public.v4_premium_stablecoin_invoices where id=o.id) and not exists(select 1 from public.v4_premium_refund_evidence where order_id=o.id and tx_hash=regexp_replace(lower(p_tx),'^0x','')) then raise exception 'independent refund evidence required'; end if;
  if exists(select 1 from public.premium_payments p where p.order_id=o.id and (lower(p.tx_hash)=lower(p_tx) or lower(p.tx_hash) like '%:'||lower(p_tx)||':%')) then raise exception 'refund reference equals incoming payment'; end if;
  next_status:='refunded';next_state:='manually_recorded';
 else raise exception 'invalid refund transition'; end if;
 update public.v4_premium_refunds set state=next_state,operator_id=p_actor_id,reviewed_at=coalesce(reviewed_at,now()),refund_tx=case when next_state='manually_recorded' then regexp_replace(lower(p_tx),'^0x','') else refund_tx end,recorded_at=case when next_state='manually_recorded' then now() else recorded_at end where order_id=o.id;
 update public.premium_orders set status=next_status,updated_at=now() where id=o.id;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(o.id,p_actor_id,p_action,o.status,next_status,case when next_state='manually_recorded' then 'Administrator manually recorded refund transaction; not independently verified: '||p_tx else 'Administrator reviewed refund' end);
 return jsonb_build_object('status',next_status);
end $$;
revoke all on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.v4_request_premium_refund(uuid,uuid,text,text),public.v4_admin_premium_refund(uuid,uuid,text,text) to service_role;
commit;
