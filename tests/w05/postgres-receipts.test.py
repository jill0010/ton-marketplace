"""Only disposable CI with the existing W04 synthetic P3 session. No real target."""
import json, os, subprocess, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

if [os.getenv(k) for k in ("PGHOST","PGDATABASE","PGUSER","PGPORT")] != ["127.0.0.1","w04_draft_test","postgres","5432"] or any(os.getenv(k) for k in ("PGHOSTADDR","PGSERVICE","PGSERVICEFILE")):
    raise SystemExit("Refusing non-fixture DB")
def sql(query, error=None):
    p=subprocess.run(["psql","-XqAt","-v","ON_ERROR_STOP=1","-c",query],text=True,capture_output=True,
        env={**os.environ,"PGOPTIONS":"-c statement_timeout=10000 -c lock_timeout=5000"},timeout=15)
    if (error is None and p.returncode) or (error and (not p.returncode or error not in p.stderr)):
        raise AssertionError(p.stderr[:600] or "unexpected success")
    return p.stdout.strip()
def check(ok):
    if not ok: raise AssertionError("W05 mismatch")
def auth(**override):
    claims=dict(sub="11111111-1111-4111-8111-111111111111",session_id="22222222-2222-4222-8222-222222222222",
                aal="aal2",role="authenticated",is_anonymous=False,exp=int(time.time())+180)
    return "SET request.jwt.claims='"+json.dumps({**claims,**override})+"';"
def configure(v,w,bps="NULL"):
    return f"SELECT w05_private.configure({v},'0:{w*64}',{bps});"
def receipt(i,v,amount):
    return f"""SELECT config_version,wallet_raw,fee_bps,gross_nano,fee_nano,net_nano
       FROM w05_private.freeze_receipt('aaaaaaaa-aaaa-4aaa-8aaa-{i:012d}',{v},'{amount}')"""
before=sql("SELECT snapshot FROM public.paid_order WHERE id=1")
sql((Path(__file__).resolve().parents[2]/"supabase/operations/w05-official-receipts.sql").read_text())
for role in ["anon","authenticated","service_role","w04_official_draft_caller","w04_official_review_caller","w04_official_proof_caller"]:
    check(sql(f"""SELECT NOT has_schema_privilege('{role}','w05_private','USAGE')
      AND NOT has_table_privilege('{role}','w05_private.receipt_config','INSERT,UPDATE,DELETE,SELECT')
      AND NOT has_function_privilege('{role}','w05_private.configure(bigint,text,integer)','EXECUTE')
      AND NOT has_function_privilege('{role}','w05_private.freeze_receipt(uuid,bigint,text)','EXECUTE')""")=="t")
sql(auth(aal="aal1")+configure(0,"a"),"W05_AAL2_REQUIRED")
for bad in [dict(sub="33333333-3333-4333-8333-333333333333"),dict(exp=1),dict(is_anonymous=True)]:
    sql(auth(**bad)+configure(0,"a"),"W04_DRAFT_FORBIDDEN")
sql(receipt(1,1,100),"W05_STALE_CONFIG")
for b in [-1,501]: sql(auth()+configure(0,"a",b),"check constraint")
for w in ["0","z","A",""]: sql(auth()+configure(0,w),"check constraint")
check(sql(auth()+configure(0,"a"))=="1")
check(sql(receipt(1,1,100))==f"1|0:{'a'*64}|0|100|0|100")
print("PASS W05 native root gate, private ACL, canonical wallet and default zero",flush=True)
sql(auth()+configure(1,"a",0),"W05_NO_CHANGE")
check(sql(auth()+configure(1,"a",300))=="2")
old=sql(receipt(2,2,100000000000))
check(old==f"2|0:{'a'*64}|300|100000000000|3000000000|97000000000")
check(sql(auth()+configure(2,"b"))=="3")
check(sql(receipt(3,3,1))==f"3|0:{'b'*64}|300|1|0|1")
check(sql(auth()+configure(3,"b",500))=="4")
for i,n in enumerate([1,19,20,21,10**78-1],10):
    fee=n*500//10000
    check(sql(receipt(i,4,n))==f"4|0:{'b'*64}|500|{n}|{fee}|{n-fee}")
for bad in ["-1","0","01","1.2","1e3","NaN","1"*79]: sql(receipt(20,4,bad),"W05_INVALID_NANO")
print("PASS W05 100/3/97 exact, 5 percent boundary, atomic remainder and 78 digits",flush=True)
check(sql(receipt(2,2,100000000000))==old)
sql(receipt(2,4,100000000000),"W05_ORDER_CONFLICT")
sql(receipt(2,2,1),"W05_ORDER_CONFLICT")
sql(receipt(99,2,1),"W05_STALE_CONFIG")
# PostgreSQL rejects truncating the referenced parent before firing statement triggers.
sql("TRUNCATE w05_private.receipt_config","cannot truncate a table referenced in a foreign key constraint")
sql("TRUNCATE w05_private.receipt_config,w05_private.receipt_snapshot","W05_APPEND_ONLY")
sql("TRUNCATE w05_private.receipt_snapshot","W05_APPEND_ONLY")
for table in ["receipt_config","receipt_snapshot"]:
    for q in ["DELETE FROM","UPDATE"]:
        sql(f"{q} w05_private.{table}"+(" SET fee_bps=1" if q=="UPDATE" else ""),"W05_APPEND_ONLY")
check(sql("SELECT snapshot FROM public.paid_order WHERE id=1")==before)
print("PASS W05 rotation, immutable historical order and customer paid record",flush=True)
def race(wallet):
    try: return sql(auth()+configure(4,wallet))
    except AssertionError as e:
        if "W05_STALE_CONFIG" not in str(e): raise
        return "stale"
with ThreadPoolExecutor(2) as pool:
    check(sorted(pool.map(race,["c","d"]))==["5","stale"])
check(sql("SELECT count(*) FROM w05_private.receipt_config")=="5")
print("PASS W05 concurrent rotation has one winner",flush=True)
