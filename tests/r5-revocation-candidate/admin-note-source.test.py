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
def cases(label,rid):
    request="'10000000-0000-4000-8000-"+str(rid).zfill(12)+"'"
    valid="public.v4_channel_admin_add_note('10000000-0000-4000-8000-000000000011',"+request+",'synthetic audit note')"
    wrong="public.v4_channel_admin_add_note('10000000-0000-4000-8000-000000000012',"+request+",'synthetic audit note')"
    missing="public.v4_channel_admin_add_note('10000000-0000-4000-8000-000000000099',"+request+",'synthetic audit note')"
    sql.extend(["set local role authenticated;","select set_config('ci.note_allowed','no',true);",
      "do $$begin begin perform "+valid+";raise exception 'unauthorized note accepted';exception when insufficient_privilege then null;end;end$$;",
      "select set_config('ci.note_allowed','yes',true);",
      "do $$begin begin perform "+missing+";raise exception 'missing parent accepted';exception when insufficient_privilege then null;end;if not "+valid+" or not "+valid+" then raise exception 'exact note failed';end if;begin perform "+wrong+";raise exception 'unexpected success';exception when raise_exception then if sqlerrm<>'Request conflict' then raise;end if;end;end$$;",
      "reset role;",
      "do $$begin if (select count(*) from "+P+"notes where request_id="+request+")<>1 then raise exception 'wrong note count';end if;end$$;",
      "select 'PASS "+label+" actual parent DDL, exact note, absent parent, replay and authority denial';"])
cases("base note",31)
sql.append(note(U));cases("unified note",32)
sql.append("rollback;")
subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1"],input="\n".join(sql),text=True,check=True,timeout=60)
