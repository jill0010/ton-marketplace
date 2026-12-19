"""R5 exact-source review functions; disposable PostgreSQL only."""
import os, re, subprocess
from pathlib import Path
if (os.environ.get("PGHOST"),os.environ.get("PGDATABASE"),os.environ.get("PGUSER"))!=("127.0.0.1","r5_lab","r5_lab") or any(os.environ.get(k) for k in ("PGSERVICE","PGSERVICEFILE","PGHOSTADDR")):
    raise SystemExit("Refusing non-lab database")
root=Path(__file__).resolve().parents[2]
def source(file):
    return (root/"supabase/operations"/file).read_text()
def exact(file,name,first_arg):
    pattern=r"(create or replace function "+re.escape(name)+r"\("+re.escape(first_arg)+r".*?\$fn\$;)"
    hits=re.findall(pattern,source(file),re.S|re.I)
    if len(hits)!=1: raise AssertionError("source function mismatch "+name)
    return hits[0]
def table(file,name):
    hits=re.findall(r"(create table if not exists "+re.escape(name)+r"\(.*?\n\);)",source(file),re.S|re.I)
    if len(hits)!=1: raise AssertionError("source table mismatch "+name)
    return hits[0]
A="v4-offchain-admin-appeals.sql"
G="v4-offchain-admin-agreements.sql"
U="v4-offchain-admin-unified-root.sql"
V="v4-offchain-admin-v2-payment.sql"
P="v4_channel_admin_private."
sql=["begin;",
"create table public.v4_offchain_orders(id uuid primary key,price_nano bigint not null);",
"create table public.v4_offchain_delivery(order_id uuid primary key references public.v4_offchain_orders(id));",
"create table "+P+"v2_enrollment(order_id uuid primary key);",
# The MFA and policy predicates are synthetic ports: only order binding and
# preserved review-function behavior are under test here.
"create function "+P+"require_aal2() returns uuid language plpgsql set search_path='' as $$begin if current_setting('ci.review_allowed',true) is distinct from 'yes' then raise exception 'Denied' using errcode='42501';end if;return '00000000-0000-0000-0000-000000000001'::uuid;end$$;",
"create function "+P+"require_operator_step() returns uuid language sql set search_path='' as $$select "+P+"require_aal2()$$;",
"create function "+P+"agreement_open(uuid,text) returns boolean language sql as $$select true$$;",
"create function "+P+"delivery_deadline(uuid) returns timestamptz language sql as $$select '2030-01-01'::timestamptz$$;",
"create function "+P+"v2_review_eligible(uuid) returns boolean language sql as $$select false$$;"]
for file,names in [(A,["appeals","appeal_decisions"]),(G,["agreements","agreement_votes","agreement_decisions"])]:
    for name in names: sql.append(table(file,P+name))
for file,kind,legacy in [(A,"appeal","p_appeal uuid"),(G,"agreement","p_agreement uuid")]:
    oldsig="uuid,uuid,text,text" if kind=="appeal" else "uuid,boolean,text,uuid"
    for name in (P+"decide_"+kind,"public.v4_channel_admin_decide_"+kind):
        sql.extend([exact(file,name,"p_order uuid"),exact(file,name,legacy)])
        sql.append("revoke all on function "+name+"("+oldsig+"),"+name+"(uuid,"+oldsig+") from public,anon,authenticated,service_role;")
        sql.append("grant execute on function "+name+"(uuid,"+oldsig+") to authenticated;")
        for role in ("anon","service_role","authenticated"):
            sql.append("do $$begin if has_function_privilege('"+role+"','"+name+"("+oldsig+")','EXECUTE') then raise exception 'legacy grant leaked';end if;end$$;")
sql.append("grant usage on schema "+P[:-1]+" to authenticated;")
o1="10000000-0000-4000-8000-000000000001";o2="10000000-0000-4000-8000-000000000002"
def q(s):return "'"+s+"'"
sql.extend(["insert into public.v4_offchain_orders values ("+q(o1)+",100),("+q(o2)+",100);","insert into public.v4_offchain_delivery values ("+q(o1)+"),("+q(o2)+");"])
def cases(label,num):
    aid="10000000-0000-4000-8000-"+str(num+10).zfill(12);gid="10000000-0000-4000-8000-"+str(num+20).zfill(12)
    ar="10000000-0000-4000-8000-"+str(num+30).zfill(12);gr="10000000-0000-4000-8000-"+str(num+40).zfill(12)
    ap="public.v4_channel_admin_decide_appeal";ag="public.v4_channel_admin_decide_agreement"
    sql.extend(["insert into "+P+"appeals(id,order_id,telegram_id,side,message) values("+q(aid)+","+q(o1)+",'123','buyer','synthetic evidence');",
    "insert into "+P+"agreements(id,order_id,proposer,kind,extension_days,reason) values("+q(gid)+","+q(o1)+",'buyer','extend',2,'synthetic agreement');",
    "set local role authenticated;","select set_config('ci.review_allowed','yes',true);"])
    for fn,child,tail in [(ap,aid,q(ar)+",'accepted','synthetic review'"),(ag,gid,"false,'synthetic review',"+q(gr))]:
        wrong=fn+"("+q(o2)+","+q(child)+","+tail+")";valid=fn+"("+q(o1)+","+q(child)+","+tail+")"
        sql.append("do $$begin begin perform "+wrong+";raise exception 'cross order accepted';exception when insufficient_privilege then null;end;end$$;")
        sql.append("select set_config('ci.review_allowed','no',true);")
        sql.append("do $$begin begin perform "+valid+";raise exception 'MFA bypass';exception when insufficient_privilege then null;end;end$$;")
        sql.append("select set_config('ci.review_allowed','yes',true);")
        sql.append("do $$begin if not "+valid+" or not "+valid+" then raise exception 'valid or idempotent review failed';end if; begin perform "+wrong+";raise exception 'cross order replay accepted';exception when insufficient_privilege then null;end;end$$;")
    sql.append("reset role;")
    sql.append("do $$begin if (select count(*) from "+P+"appeal_decisions where appeal_id="+q(aid)+")<>1 or (select count(*) from "+P+"agreement_decisions where agreement_id="+q(gid)+")<>1 then raise exception 'unexpected write count';end if;end$$;")
    sql.append("select 'PASS "+label+" exact parent binding, MFA denial and idempotency';")
cases("base",100)
sql.extend([exact(U,P+"decide_appeal","p_order uuid"),exact(V,P+"decide_agreement","p_order uuid")])
cases("unified/V2 overrides",200)
sql.append("rollback;")
subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1"],input="\n".join(sql),text=True,check=True,timeout=60)
print("PASS four actual review variants; cross-order, authorization and replay denial",flush=True)
