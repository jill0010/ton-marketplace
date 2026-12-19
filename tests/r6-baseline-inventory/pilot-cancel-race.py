"""R6.2-B isolated real PostgreSQL lock contention; no production access."""
import subprocess
import time

CLONE="r6_b_pilot_race_lab"
ACTOR="f8000000-0000-4000-8000-000000000021"
ID="999008101"
def session(n):
    return "f8000000-0000-4000-8000-"+str(n).zfill(12)
def order(n):
    return "f8000000-0000-4000-8000-"+str(100+n).zfill(12)
def run(psql,lab,base,env,root):
    if lab!="r5_channel_workspace_lab" or psql(lab,"select current_database()||':'||current_user;")!=lab+":r5_lab":
        raise AssertionError("wrong pilot race source")
    def ensure(ok,msg):
        if not ok: raise AssertionError(msg)
    ensure(psql("r5_lab","select count(*) from pg_database where datname='"+CLONE+"';")=="0","refusing existing race clone")
    psql("r5_lab","create database "+CLONE+" template "+lab+";")
    children=[]
    def q(sql):
        return psql(CLONE,sql)
    def call(n,k,stale=False):
        s=session(k)
        rev="(select verified_at from public.r5_lookup_live_identity('"+ACTOR+"','"+s+"'))"
        if stale: rev+=" - interval '1 microsecond'"
        return "select public.v4_offchain_request_pilot_cancel('"+ACTOR+"','"+s+"','"+ID+"',"+rev+",'"+order(n)+"');"
    def scoped(sql):
        return "begin;set local role service_role;"+sql+"commit;"
    def start(name,sql):
        p=subprocess.Popen(base+["-d",CLONE],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env={**env,"PGAPPNAME":name})
        children.append(p)
        p.stdin.write(sql+"\n");p.stdin.close();p.stdin=None
        return p
    def finish(p):
        out,err=p.communicate(timeout=25)
        ensure(p.returncode==0,"pilot race SQL failed: "+err)
        return out.strip().splitlines()
    def until(sql,msg,seconds=5):
        end=time.monotonic()+seconds
        while time.monotonic()<end:
            if q(sql)=="t":return
            time.sleep(.05)
        raise AssertionError(msg)
    def race(label,first,second,expected_first):
        a="r6-b-"+label+"-a";b="r6-b-"+label+"-b"
        x=start(a,first)
        until("select exists(select 1 from pg_stat_activity where datname='"+CLONE+"' and application_name='"+a+"' and wait_event='PgSleep');","holder never reached controlled transaction wait")
        y=start(b,second)
        until("select exists(select 1 from pg_stat_activity w join pg_stat_activity h on h.pid=any(pg_blocking_pids(w.pid)) where w.datname='"+CLONE+"' and w.application_name='"+b+"' and h.application_name='"+a+"');","no real PostgreSQL blocking observed: "+label)
        print("PASS R6 B "+label+" (actual PostgreSQL blocking observed)",flush=True)
        xo=finish(x);yo=finish(y)
        ensure(xo==expected_first and yo==["f"],"unexpected competing results "+label+": "+repr((xo,yo)))
    try:
        print(psql(CLONE,file=root/"tests/r6-baseline-inventory/pilot-cancel-race.setup.sql"),flush=True)
        ensure(q(scoped(call(11,11,True)+call(14,11)))=="f\nf","stale or unenrolled pilot accepted")
        # Owner observation wins while actual wrapper waits on delivery lock.
        race("recipient-observation","begin;update public.v4_offchain_delivery set recipient_seen_at=clock_timestamp(),state='delivery_review' where order_id='"+order(13)+"';select pg_sleep(8);commit;",scoped(call(13,11)),[])
        ensure(q("select state='delivery_review' and recipient_seen_at is not null and not exists(select 1 from public.v4_offchain_delivery_notices where order_id='"+order(13)+"') from public.v4_offchain_delivery where order_id='"+order(13)+"';")=="t","observation race changed protected delivery")
        # Different native sessions for the same Telegram buyer compete for
        # the tenth buyer request. Timeout row must not count toward quota.
        race("buyer-daily-quota","begin;set local role service_role;"+call(11,11)+"select pg_sleep(8);commit;",scoped(call(12,12)),["t"])
        ensure(q(scoped(call(11,12)+call(12,11)))=="t\nf","quota retry or eleventh request mismatch")
        ensure(q("select (select count(*) from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id where o.buyer_telegram_id='"+ID+"' and d.cancellation_source='buyer' and (d.cancellation_requested_at at time zone 'Asia/Shanghai')::date=(clock_timestamp() at time zone 'Asia/Shanghai')::date)=10 and (select count(*) from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id where o.buyer_telegram_id='"+ID+"' and d.cancellation_source='timeout')=1 and (select count(*) from public.v4_offchain_delivery_notices where order_id::text like 'f8000000-%')=1 and exists(select 1 from public.v4_offchain_delivery where order_id='"+order(12)+"' and state='awaiting_delivery' and cancellation_requested_at is null) and (select count(*) from public.v4_offchain_orders where buyer_telegram_id='"+ID+"')=14;")=="t","daily quota or notice/ledger invariant failed")
        print("PASS R6 B pilot wrapper: exact stale/unenrolled denial, irreversible observation, 10 buyer/day excluding timeout, idempotent retry, eleventh denied, one notice",flush=True)
    finally:
        for p in children:
            if p.poll() is None:
                p.kill();p.communicate(timeout=5)
        psql("r5_lab","drop database "+CLONE+" with (force);")
        ensure(psql("r5_lab","select count(*) from pg_database where datname='"+CLONE+"';")=="0","pilot race clone cleanup failed")
        print("PASS R6 B independent pilot race clone removed",flush=True)
