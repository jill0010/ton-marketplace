"""Disposable CI only. Reuse synthetic W04/W05 rows and installed W06 schema."""
import os, subprocess, uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

if [os.getenv(k) for k in ("PGHOST","PGDATABASE","PGUSER","PGPORT")] != ["127.0.0.1","w04_draft_test","postgres","5432"] or any(os.getenv(k) for k in ("PGHOSTADDR","PGSERVICE","PGSERVICEFILE")):
    raise SystemExit("Refusing non-fixture DB")
def sql(query,err=None):
    p=subprocess.run(["psql","-XqAt","-v","ON_ERROR_STOP=1","-c",query],text=True,capture_output=True,
        env={**os.environ,"PGOPTIONS":"-c statement_timeout=10000 -c lock_timeout=5000"},timeout=15)
    if err and p.returncode and err in p.stderr: return "rejected"
    if p.returncode: raise AssertionError(p.stderr[:700])
    return p.stdout.strip()
def check(ok):
    if not ok: raise AssertionError("W07 mismatch")
def uid():return str(uuid.uuid4())
def addr(c):return "0:"+c*64
def product(i):return sql("SELECT product_id FROM w04_official_private.official_catalog WHERE asset_key='ton:nft:0:"+format(i,"064x")+"'")
before=sql("SELECT snapshot FROM public.paid_order WHERE id=1")
sql((Path(__file__).resolve().parents[2]/"supabase/operations/w07-official-orders.sql").read_text())
fixed,anchor=product(1901),product(1902)
payer=addr("1")
buyer=uid()
config,dest=sql("SELECT version,wallet_raw FROM w05_private.receipt_config ORDER BY version DESC LIMIT 1").split("|")
check(sql(f"SELECT w07_private.route('{fixed}'),w07_private.route('{uid()}')")=="official|hold")
for role in ["anon","authenticated","service_role","w04_official_draft_caller","w04_official_proof_caller","w04_official_review_caller"]:
    check(sql(f"""SELECT NOT has_schema_privilege('{role}','w07_private','USAGE')
    AND NOT has_table_privilege('{role}','w07_private.orders','SELECT,UPDATE,INSERT')
    AND NOT EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='w07_private'::regnamespace AND has_function_privilege('{role}',oid,'EXECUTE'))""")=="t")
def create(order,pid=fixed,wallet=payer,ttl=120):
    t=int(sql("SELECT floor(extract(epoch FROM clock_timestamp()))"))
    terms=f"4,{config},'fixed_gram',2000000001,2000000001,{t},{t+ttl},NULL,NULL,NULL,NULL" if pid==fixed else f"3,{config},'anchored_usdt',12345678,6172839000,{t},{t+ttl},'synthetic',2000000,{t-1},{t+ttl}"
    return f"SELECT * FROM w07_private.create_order('{order}','{pid}',{terms},'{buyer}','{wallet}')"
bad=uid()
check(sql(create(bad,wallet=dest),"W07_PAYMENT_HOLD")=="rejected")
for name in ["w07_private.orders","w06_private.order_quote","w05_private.receipt_snapshot"]:
    check(sql(f"SELECT count(*) FROM {name} WHERE order_id='{bad}'")=="0")
print("PASS W07 private ACL and rollback across W04-W06",flush=True)
orders=[uid(),uid()]
def compete(oid):return sql(create(oid),"W07_RESERVED")
with ThreadPoolExecutor(2) as pool:results=list(pool.map(compete,orders))
check(results.count("rejected")==1)
i=1-results.index("rejected")
oid=orders[i]
check(results[i].startswith(f"W07:{oid}|{dest}|2000000001|"))
check(sql("SELECT count(*) FROM w07_private.orders")=="1")
started=int(sql(f"SELECT started FROM w07_private.orders WHERE order_id='{oid}'"))
def transfer(n,order=oid,value=2000000001,sender=payer,receiver=dest,ts=started,ok="true"):
    return sql(f"SELECT w07_private.record_transfer('{order}','{n:064x}','{'f'*64}',42,{ts},'{sender}','{receiver}',{value},{ok})")
check(transfer(1,value=1)=="wrong_amount" and transfer(2,value=2000000002)=="wrong_amount")
check(transfer(3,sender=addr("2"))=="wrong_sender" and transfer(4,receiver=addr("3"))=="wrong_receiver")
check(transfer(5,ok="false")=="failed" and transfer(6,ts=started-1)=="early")
check(transfer(7,order=uid())=="unmatched_review")
check(sql("SELECT state FROM w07_private.orders")=="awaiting")
print("PASS W07 one order under contention; incorrect and failed transfers cannot settle",flush=True)
with ThreadPoolExecutor(2) as pool:out=list(pool.map(transfer,[8,9]))
check(sorted(out)==["duplicate","paid"])
winner=8+out.index("paid")
check(transfer(winner)=="replay_paid" and transfer(winner,value=42)=="conflict_review")
check(sql("SELECT count(*) FROM w07_private.transfers WHERE result='paid'")=="1")
check(sql(f"""SELECT o.state,e.inventory_state FROM w07_private.orders o JOIN w04_official_private.official_catalog c
 USING(product_id) JOIN w04_official_private.evidence e USING(asset_key) WHERE o.order_id='{oid}'""")=="paid|sold")
print("PASS W07 exclusive sale, tx replay and immutable evidence",flush=True)
late=uid()
deadline=int(sql(create(late,anchor,ttl=3)).split("|")[-1])
check(transfer(winner,order=late)=="conflict_review")
sql(f"SELECT pg_sleep(greatest(0,{deadline}-extract(epoch FROM clock_timestamp())+0.05))")
check(transfer(10,order=late,ts=deadline,value=6172839000)=="late")
check(sql(f"SELECT state FROM w07_private.orders WHERE order_id='{late}'")=="awaiting")
check(sql(create(uid(),anchor),"W07_RESERVED")=="rejected")
check(sql(f"SELECT count(*) FROM w07_private.review_queue WHERE order_id='{late}' AND reason IN ('late','expired_review','conflict_review')")=="3")
check(sql("DELETE FROM w07_private.transfers","W05_APPEND_ONLY")=="rejected")
check(sql("SELECT snapshot FROM public.paid_order WHERE id=1")==before)
print("PASS W07 late funds held, no automatic resale and customer order unchanged",flush=True)
