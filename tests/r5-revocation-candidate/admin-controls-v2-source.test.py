"""Actual order/channel/notes DDL and both note RPC bodies. Disposable SQL only."""
import os,re,subprocess
from pathlib import Path
if (os.environ.get("PGHOST"),os.environ.get("PGDATABASE"),os.environ.get("PGUSER"),os.environ.get("PGPORT"))!=("127.0.0.1","r5_lab","r5_lab","5432") or any(os.environ.get(k) for k in ("PGSERVICE","PGSERVICEFILE","PGHOSTADDR")):
    raise SystemExit("Refusing non-lab database")
root=Path(__file__).resolve().parents[2]/"supabase/operations"
def extract(file,pattern):
    hits=re.findall(pattern,(root/file).read_text(),re.S|re.I)
    if len(hits)!=1:raise AssertionError("exact source extraction "+file)
    return hits[0]
P="v4_channel_admin_private."
A="v4-offchain-admin.sql";U="v4-offchain-admin-unified-root.sql"
def note(file):
    return extract(file,r"(create or replace function v4_channel_admin_private\.add_note\(p_order uuid,.*?end \$\$;)")
sql=["begin;",
 extract("v4-offchain-channels.sql",r"(create table public\.v4_offchain_channels\(.*?\n\);)"),
 extract("v4-offchain-orders.sql",r"(create table public\.v4_offchain_orders\(.*?\n\);)"),
 extract(A,r"(create table if not exists v4_channel_admin_private\.notes\(.*?\n\);)"),
 "create function "+P+"require_admin() returns uuid language plpgsql set search_path='' as $$begin if current_setting('ci.note_allowed',true) is distinct from 'yes' then raise exception 'Denied' using errcode='42501';end if;return '10000000-0000-4000-8000-000000000001'::uuid;end$$;",
 "create function "+P+"require_operator_step() returns uuid language sql set search_path='' as $$select "+P+"require_admin()$$;",
 note(A),
 extract(A,r"(create or replace function public\.v4_channel_admin_add_note\(.*?\$\$;)"),
 "grant usage on schema v4_channel_admin_private to authenticated;",
 "revoke all on function "+P+"add_note(uuid,uuid,text),public.v4_channel_admin_add_note(uuid,uuid,text) from public,anon,authenticated,service_role;",
 "grant execute on function "+P+"add_note(uuid,uuid,text),public.v4_channel_admin_add_note(uuid,uuid,text) to authenticated;",
 "insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values('-1001','11','fixture1','Synthetic 1'),('-1002','22','fixture2','Synthetic 2');",
 "insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano) values('10000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000021','-1001','fixture1','11','12','0:'||repeat('a',64),'0:'||repeat('b',64),'fixture_recipient',100),('10000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000022','-1002','fixture2','22','23','0:'||repeat('c',64),'0:'||repeat('d',64),'fixture_recipient',100);"]

C="v4-offchain-admin-controls.sql";V="v4-offchain-admin-v2-resolution.sql";D="v4-offchain-delivery.sql";E="v4-offchain-admin-execution.sql";M="v4-offchain-admin-v2-payment.sql";B="v4-offchain-admin-arbitration.sql"
def fn(file,name):
    return extract(file,r"(create or replace function "+re.escape(name)+r"\(.*?\$fn\$;)")
def table(file,name):
    return extract(file,r"(create table (?:if not exists )?"+re.escape(name)+r"\(.*?\n\);)")
sql.extend([
 table(D,"public.v4_offchain_delivery"),table(D,"public.v4_offchain_delivery_notices"),
 "alter table public.v4_offchain_delivery add column recipient_seen_at timestamptz;",
 "create function "+P+"require_aal2() returns uuid language sql set search_path='' as $$select "+P+"require_admin()$$;",
 table(C,P+"restrictions"),table(C,P+"control_audit"),table(C,P+"review_requests"),
 fn(C,P+"blocked"),fn(C,P+"guard_listing"),fn(C,P+"guard_reservation"),
 "create trigger fixture_listing before insert or update on public.v4_offchain_channels for each row execute function "+P+"guard_listing();",
 "create trigger fixture_reservation before insert on public.v4_offchain_orders for each row execute function "+P+"guard_reservation();",
 fn(C,P+"set_restriction"),fn(C,P+"request_review"),
 fn(C,"public.v4_channel_admin_set_restriction"),fn(C,"public.v4_channel_admin_request_review"),
 "revoke all on function "+P+"set_restriction(text,text,integer,text,uuid),"+P+"request_review(uuid,text,text,uuid),public.v4_channel_admin_set_restriction(text,text,integer,text,uuid),public.v4_channel_admin_request_review(uuid,text,text,uuid) from public,anon,authenticated,service_role;",
 "grant execute on function "+P+"set_restriction(text,text,integer,text,uuid),"+P+"request_review(uuid,text,text,uuid),public.v4_channel_admin_set_restriction(text,text,integer,text,uuid),public.v4_channel_admin_request_review(uuid,text,text,uuid) to authenticated;"])
def control_cases(label,rid):
    req="'10000000-0000-4000-8000-"+str(rid).zfill(12)+"'"
    req2="'10000000-0000-4000-8000-"+str(rid+1).zfill(12)+"'"
    req3="'10000000-0000-4000-8000-"+str(rid+2).zfill(12)+"'"
    order="'10000000-0000-4000-8000-000000000011'"
    restrict="public.v4_channel_admin_set_restriction('seller:11','restrict',24,'synthetic restriction',"+req+")"
    review="public.v4_channel_admin_request_review("+order+",'recheck','synthetic review request',"+req2+")"
    wrong="public.v4_channel_admin_request_review('10000000-0000-4000-8000-000000000012','recheck','synthetic review request',"+req2+")"
    sql.extend(["set local role authenticated;",
      "select set_config('ci.note_allowed','no',true);",
      "do $$begin begin perform "+restrict+";raise exception 'MFA bypass';exception when insufficient_privilege then null;end;begin perform "+review+";raise exception 'review MFA bypass';exception when insufficient_privilege then null;end;end$$;",
      "select set_config('ci.note_allowed','yes',true);",
      "do $$begin if not "+restrict+" or not "+restrict+" or not "+review+" or not "+review+" then raise exception 'exact request failed';end if;begin perform "+wrong+";raise exception 'cross parent accepted';exception when raise_exception then if sqlerrm<>'Request conflict' then raise;end if;end;end$$;",
      "reset role;",
      "do $$begin if (select count(*) from "+P+"control_audit where request_id="+req+")<>1 or (select count(*) from "+P+"review_requests where request_id="+req2+")<>1 or not "+P+"blocked('checkout','-1001','11') then raise exception 'missing seller gate';end if;begin update public.v4_offchain_channels set state='listed',price_nano=100,payout_wallet='0:'||repeat('b',64) where chat_id='-1001';raise exception 'listing bypass';exception when raise_exception then if sqlerrm<>'Channel listing restricted' then raise;end if;end;end$$;",
      "set local role authenticated;select public.v4_channel_admin_set_restriction('seller:11','release',0,'synthetic release',"+req3+");reset role;",
      "select 'PASS "+label+" seller gate, exact parent review, replay and authority denial';"])
control_cases("base controls",41)
sql.extend([fn(U,P+"set_restriction"),fn(U,P+"request_review")])
control_cases("unified controls",51)
# Actual source V2 context and admission, exact tables; no payout, receipt closure,
# or real signature assertion. Split review is a deliberately denied fixture port.
sql.extend([
 "alter table public.v4_offchain_orders drop constraint v4_offchain_orders_state_check;",
 "alter table public.v4_offchain_orders add constraint v4_offchain_orders_state_check check(state in ('reserved','cancelled','expired','invalidated','pilot_locked'));",
 table(M,P+"v2_enrollment"),table(M,P+"v2_intents"),
 table(E,P+"execution_holds"),table(E,P+"dispatch_admissions"),table(B,P+"arbitration"),table(V,P+"v2_dispatch"),table(V,P+"v2_receipts"),
 "create function public.v4_channel_v2_approved_split(uuid) returns jsonb language sql as $$select null::jsonb$$;",
 fn(V,"public.v4_channel_v2_resolution_context"),fn(V,"public.v4_channel_v2_admit_reviewed_dispatch"),fn(V,"public.v4_channel_v2_close_resolution"),
 extract(V,r"(revoke all on function public\.v4_channel_v2_resolution_context\(uuid,integer\),public\.v4_channel_v2_admit_reviewed_dispatch\(uuid,jsonb,text,text,text,bigint,bigint\),public\.v4_channel_v2_close_resolution\(uuid,jsonb\) from public,anon,authenticated,service_role;)"),
 "update public.v4_offchain_orders set state='pilot_locked',ended_at=clock_timestamp() where id='10000000-0000-4000-8000-000000000011';",
 "insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at,state,observed_at,observation) values('10000000-0000-4000-8000-000000000011','-1001',-3,'0:'||repeat('c',64),repeat('1',64),repeat('2',64),clock_timestamp()-interval '1 hour','delivery_review',clock_timestamp(),'recipient_owner');",
 "insert into "+P+"v2_enrollment(order_id,code_hash) values('10000000-0000-4000-8000-000000000011',repeat('8',64));",
 "insert into "+P+"v2_intents(order_id,vault,code_hash,data_hash,body_hash,recipient_commitment,quote_created_at,pay_until,amount_nano,state,evidence) values('10000000-0000-4000-8000-000000000011','0:'||repeat('c',64),repeat('8',64),repeat('d',64),repeat('e',64),repeat('f',64),100,200,200000100,'funded',jsonb_build_object('orderId','10000000-0000-4000-8000-000000000011','vault','0:'||repeat('c',64),'evidenceHash',repeat('2',64),'vaultTransactionHash',repeat('1',64)));",
 """do $test$
 declare o uuid:='10000000-0000-4000-8000-000000000011'; c jsonb;t bigint;
 begin
  c:=public.v4_channel_v2_resolution_context(o,1);
  if c is null then raise exception 'valid synthetic context missing';end if;
  t:=floor(extract(epoch from clock_timestamp()));
  if public.v4_channel_v2_admit_reviewed_dispatch(o,c||jsonb_build_object('outcome','wrong'),repeat('3',64),repeat('4',64),repeat('0',64),t,t+300) then raise exception 'invalid outcome';end if;
  update public.v4_offchain_delivery set revision=gen_random_uuid() where order_id=o;
  if public.v4_channel_v2_admit_reviewed_dispatch(o,c,repeat('3',64),repeat('4',64),repeat('0',64),t,t+300) then raise exception 'stale revision admitted';end if;
  update public.v4_offchain_delivery set observed_at=transaction_timestamp()-interval '2 minutes' where order_id=o;
  perform pg_sleep(0.1);
  if public.v4_channel_v2_resolution_context(o,1) is not null then raise exception 'transaction clock freshness bypass';end if;
  update public.v4_offchain_delivery set observed_at=clock_timestamp() where order_id=o;
  update public.v4_offchain_delivery set chat_id='-1002' where order_id=o;
  if public.v4_channel_v2_resolution_context(o,1) is not null then raise exception 'wrong chat admitted';end if;
  update public.v4_offchain_delivery set chat_id='-1001' where order_id=o;
  update v4_channel_admin_private.v2_intents set evidence=evidence||jsonb_build_object('orderId','10000000-0000-4000-8000-000000000012') where order_id=o;
  if public.v4_channel_v2_resolution_context(o,1) is not null then raise exception 'wrong payment parent admitted';end if;
  update v4_channel_admin_private.v2_intents set evidence=evidence||jsonb_build_object('orderId',o) where order_id=o;
  c:=public.v4_channel_v2_resolution_context(o,1);
  if c is null then raise exception 'restored context missing';end if;
  insert into v4_channel_admin_private.execution_holds(scope,actor,reason) values('order:'||o::text,gen_random_uuid(),'synthetic hold');
  if public.v4_channel_v2_admit_reviewed_dispatch(o,c,repeat('3',64),repeat('4',64),repeat('0',64),t,t+300) then raise exception 'held admission';end if;
  delete from v4_channel_admin_private.execution_holds where scope='order:'||o::text;
  if not public.v4_channel_v2_admit_reviewed_dispatch(o,c,repeat('3',64),repeat('4',64),repeat('0',64),t,t+300) then raise exception 'exact admission denied';end if;
  if public.v4_channel_v2_admit_reviewed_dispatch(o,c,repeat('3',64),repeat('4',64),repeat('0',64),t,t+300) then raise exception 'duplicate admission';end if;
  if (select count(*) from v4_channel_admin_private.v2_dispatch where order_id=o)<>1 then raise exception 'wrong admission count';end if;
  if exists(select 1 from public.v4_offchain_orders where id=o and state<>'pilot_locked') then raise exception 'unexpected settlement';end if;
  if has_function_privilege('service_role','public.v4_channel_v2_admit_reviewed_dispatch(uuid,jsonb,text,text,text,bigint,bigint)','EXECUTE') or has_function_privilege('authenticated','public.v4_channel_v2_admit_reviewed_dispatch(uuid,jsonb,text,text,text,bigint,bigint)','EXECUTE') then raise exception 'money-path ACL widened';end if;
 end $test$;""",
 "select 'PASS actual V2 context and owner-only admission: parent, revision, wall clock, hold, replay, no payout';",
 "alter table public.v4_offchain_orders drop constraint v4_offchain_orders_state_check;",
 "alter table public.v4_offchain_orders add constraint v4_offchain_orders_state_check check(state in ('reserved','cancelled','expired','invalidated','pilot_locked','settled','refunded','split_settled'));",
 "alter table public.v4_offchain_delivery drop constraint v4_offchain_delivery_state_check;",
 "alter table public.v4_offchain_delivery add constraint v4_offchain_delivery_state_check check(state in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed','settled','refunded','split_settled'));",
 """do $receipt$
 declare o uuid:='10000000-0000-4000-8000-000000000011'; other uuid:='10000000-0000-4000-8000-000000000012';j jsonb;k jsonb;bad jsonb; t bigint;c jsonb;
 begin
  select issued_at into t from v4_channel_admin_private.v2_dispatch where order_id=o;
  j:=jsonb_build_object('orderId',o,'escrowVersion',2,'networkGlobalId',-3,'vault','0:'||repeat('c',64),'outcome',1,'statementHash',repeat('3',64),'decisionEvidenceHash',repeat('4',64),'agreementHash',repeat('0',64),'paymentEvidenceHash',repeat('2',64),'dispatchAt',t,'dispatchTransactionHash',repeat('5',64),'evidenceHash',repeat('6',64),'historicalReceiptsAuthenticated',true,'mayBroadcast',false,'mayCloseOrder',false,
   'receipts',jsonb_build_array(jsonb_build_object('kind',1,'destination','0:'||repeat('b',64),'amountNano','100','creditedNano','100','transactionHash',repeat('7',64),'messageHash',repeat('8',64)),jsonb_build_object('kind',3,'destination','0:'||repeat('a',64),'amountNano','200000000','creditedNano','200000000','transactionHash',repeat('9',64),'messageHash',repeat('a',64))));
  foreach bad in array array[j||jsonb_build_object('orderId',other),j||jsonb_build_object('dispatchAt','wrong'),j||jsonb_build_object('dispatchTransactionHash',repeat('0',64)),j||jsonb_build_object('evidenceHash',repeat('0',64)),jsonb_set(j,'{receipts,0,amountNano}','"101"'),jsonb_set(j,'{receipts,0,transactionHash}',to_jsonb(repeat('1',64)))] loop
   begin perform public.v4_channel_v2_close_resolution(o,bad);raise exception 'unexpected success';exception when raise_exception then if sqlerrm='unexpected success' then raise;end if;end;
  end loop;
  update public.v4_offchain_delivery set chat_id='-1002' where order_id=o;
  begin perform public.v4_channel_v2_close_resolution(o,j);raise exception 'wrong chat accepted';exception when raise_exception then if sqlerrm<>'V2 receipt binding mismatch' then raise;end if;end;
  update public.v4_offchain_delivery set chat_id='-1001',payment_tx_hash=repeat('b',64) where order_id=o;
  begin perform public.v4_channel_v2_close_resolution(o,j);raise exception 'wrong payment accepted';exception when raise_exception then if sqlerrm<>'V2 receipt binding mismatch' then raise;end if;end;
  update public.v4_offchain_delivery set payment_tx_hash=repeat('1',64) where order_id=o;
  if exists(select 1 from v4_channel_admin_private.v2_receipts) then raise exception 'denial left receipt';end if;
  if not public.v4_channel_v2_close_resolution(o,j) or not public.v4_channel_v2_close_resolution(o,j) then raise exception 'synthetic receipt rejected';end if;
  update public.v4_offchain_orders set state='pilot_locked',ended_at=clock_timestamp() where id=other;
  insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at,state,observed_at,observation) values(other,'-1002',-3,'0:'||repeat('d',64),repeat('b',64),repeat('c',64),clock_timestamp()-interval '1 hour','delivery_review',clock_timestamp(),'recipient_owner');
  insert into v4_channel_admin_private.v2_enrollment(order_id,code_hash) values(other,repeat('8',64));
  insert into v4_channel_admin_private.v2_intents(order_id,vault,code_hash,data_hash,body_hash,recipient_commitment,quote_created_at,pay_until,amount_nano,state,evidence) values(other,'0:'||repeat('d',64),repeat('8',64),repeat('d',64),repeat('e',64),repeat('f',64),100,200,200000100,'funded',jsonb_build_object('orderId',other,'vault','0:'||repeat('d',64),'evidenceHash',repeat('c',64),'vaultTransactionHash',repeat('b',64)));
  c:=public.v4_channel_v2_resolution_context(other,1);
  t:=floor(extract(epoch from clock_timestamp()));
  if not public.v4_channel_v2_admit_reviewed_dispatch(other,c,repeat('d',64),repeat('e',64),repeat('0',64),t,t+300) then raise exception 'second synthetic admission failed';end if;
  k:=j||jsonb_build_object('orderId',other,'vault','0:'||repeat('d',64),'statementHash',repeat('d',64),'decisionEvidenceHash',repeat('e',64),'paymentEvidenceHash',repeat('c',64),'dispatchAt',t,'dispatchTransactionHash',repeat('f',64),'evidenceHash',repeat('1',64),
   'receipts',jsonb_build_array(jsonb_build_object('kind',1,'destination','0:'||repeat('d',64),'amountNano','100','creditedNano','100','transactionHash',repeat('7',64),'messageHash',repeat('2',64)),jsonb_build_object('kind',3,'destination','0:'||repeat('c',64),'amountNano','200000000','creditedNano','200000000','transactionHash',repeat('2',64),'messageHash',repeat('3',64))));
  begin perform public.v4_channel_v2_close_resolution(other,k);raise exception 'cross-order payout accepted';exception when raise_exception then if sqlerrm<>'V2 payout evidence already consumed' then raise;end if;end;
  if (select count(*) from v4_channel_admin_private.v2_receipts)<>1 or (select state from public.v4_offchain_orders where id=other)<>'pilot_locked' then raise exception 'cross-order denial changed state';end if;
  k:=jsonb_set(k,'{receipts,0,transactionHash}',to_jsonb(repeat('c',64)));
  if not public.v4_channel_v2_close_resolution(other,k) then raise exception 'independent synthetic receipt failed';end if;
  if (select count(*) from v4_channel_admin_private.v2_receipts)<>2 then raise exception 'wrong receipt count';end if;
  if has_function_privilege('service_role','public.v4_channel_v2_close_resolution(uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.v4_channel_v2_close_resolution(uuid,jsonb)','EXECUTE') then raise exception 'receipt closure ACL widened';end if;
 end $receipt$;""",
 "select 'PASS actual V2 synthetic final receipts: exact parent, amount and hash, cross-order payout replay, owner-only, rollback';",
 "rollback;"])
subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1"],input="\n".join(sql),text=True,check=True,timeout=60)
