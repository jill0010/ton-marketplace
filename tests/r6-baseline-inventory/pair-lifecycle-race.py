"""R6.2-C real separate-connection synthetic contention, disposable clone only."""
import subprocess
import time

CLONE="r6_c_pair_race_lab"
A="fa000000-0000-4000-8000-000000000021"
B="fa000000-0000-4000-8000-000000000022"
SA="fa000000-0000-4000-8000-000000000011"
SB="fa000000-0000-4000-8000-000000000012"
SB2="fa000000-0000-4000-8000-000000000013"
IA="999010101"
IB="999010102"
CHAT="-100999010101"
def run(psql,lab,base,env,root):
    def ensure(ok,msg):
        if not ok: raise AssertionError(msg)
    ensure(lab=="r5_channel_workspace_lab" and psql(lab,"select current_database()||':'||current_user;")==lab+":r5_lab","wrong C race source")
    ensure(psql("r5_lab","select count(*) from pg_database where datname='"+CLONE+"';")=="0","refusing existing C race clone")
    psql("r5_lab","create database "+CLONE+" template "+lab+";")
    children=[]
    def q(sql):return psql(CLONE,sql)
    def scoped(sql):return "begin;set local role service_role;"+sql+"commit;"
    def args(a,s,i):
        return "'"+a+"','"+s+"','"+i+"',(select verified_at from public.r5_lookup_live_identity('"+a+"','"+s+"'))"
    aa=args(A,SA,IA);bb=args(B,SB,IB)
    def snap(a,scope):
        return "public.v4_offchain_eligibility_snapshot("+scope+",(select id from public.v4_offchain_purchase_intents where buyer_actor='"+a+"' and chat_id='"+CHAT+"'),(select purchase_epoch from public.v4_offchain_channels where chat_id='"+CHAT+"'),'20000000000')"
    sa=snap(A,aa);sb=snap(B,bb)
    def start(name,sql):
        p=subprocess.Popen(base+["-d",CLONE],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env={**env,"PGAPPNAME":name})
        children.append(p)
        p.stdin.write(sql+"\n");p.stdin.close();p.stdin=None
        return p
    def finish(p):
        out,err=p.communicate(timeout=25)
        ensure(p.returncode==0,"C race SQL failed: "+err)
        return out.strip().splitlines()
    def until(sql,msg,seconds=5):
        end=time.monotonic()+seconds
        while time.monotonic()<end:
            if q(sql)=="t":return
            time.sleep(.05)
        raise AssertionError(msg)
    def race(label,first,second,expected_a,expected_b):
        a="r6-c-"+label+"-a";b="r6-c-"+label+"-b"
        x=start(a,first)
        until("select exists(select 1 from pg_stat_activity where datname='"+CLONE+"' and application_name='"+a+"' and wait_event='PgSleep');","C holder never reached controlled wait")
        y=start(b,second)
        until("select exists(select 1 from pg_stat_activity w join pg_stat_activity h on h.pid=any(pg_blocking_pids(w.pid)) where w.datname='"+CLONE+"' and w.application_name='"+b+"' and h.application_name='"+a+"');","no real PostgreSQL blocking observed "+label)
        print("PASS R6 C "+label+" (actual PostgreSQL blocking observed)",flush=True)
        xo,yo=finish(x),finish(y)
        ensure(xo==expected_a and yo==expected_b,"C unexpected race results "+label+": "+repr((xo,yo)))
    def hold(sql):return scoped(sql+"select pg_sleep(8);")
    try:
        print(psql(CLONE,file=root/"tests/r6-baseline-inventory/pair-lifecycle-race.setup.sql"),flush=True)
        pilot="public.v4_offchain_lock_testnet_pilot("+aa+",'-100999010201',(select revision from public.v4_offchain_channels where chat_id='-100999010201'),'r6pairrecipient')"
        ensure(q(scoped("select "+pilot+"='fa000000-0000-4000-8000-000000000201'::uuid;"))=="t","existing pilot replay failed")
        # Distinct transaction; stale version and new unpaid request must fail.
        q(scoped("""do $d$ begin
        begin perform public.v4_offchain_lock_testnet_pilot('"""+A+"','"+SA+"','"+IA+"',(select verified_at from public.r5_lookup_live_identity('"+A+"','"+SA+"'))-interval '1 microsecond','-100999010201',(select revision from public.v4_offchain_channels where chat_id='-100999010201'),'r6pairrecipient');raise exception 'stale pilot accepted';exception when insufficient_privilege then null;end;"+"""
        begin perform public.v4_offchain_lock_testnet_pilot('"""+A+"','"+SA+"','"+IA+"',(select verified_at from public.r5_lookup_live_identity('"+A+"','"+SA+"')),'-100999010202',(select revision from public.v4_offchain_channels where chat_id='-100999010202'),'r6pairrecipient');raise exception 'new pilot accepted';exception when insufficient_privilege then if sqlerrm<>'OFFCHAIN_RESERVATIONS_DISABLED' then raise;end if;end;end $d$;"))
        race("reciprocal-pair",hold("select "+sa+" is not null;"),scoped("select "+sb+" is not null;"),["t"],["t"])
        # Create a new review immediately before the race, not an expired historical receipt.
        rid=q(scoped("select public.v4_offchain_issue_eligibility_review("+aa+",(select id from public.v4_offchain_purchase_intents where buyer_actor='"+A+"' and chat_id='"+CHAT+"'),(select purchase_epoch from public.v4_offchain_channels where chat_id='"+CHAT+"'),'20000000000',"+sa+",clock_timestamp())->>'review_id';"))
        ensure(len(rid)==36,"fresh review missing")
        consume="select public.v4_offchain_consume_eligibility_review("+aa+",'"+rid+"');"
        race("review-once",hold(consume),scoped(consume),["t"],["f"])
        # Fresh result for the real synthetic attempt created by setup.
        aid="(select attempt_id from public.v4_offchain_payment_attempts where buyer_actor='"+A+"')"
        rec="select public.v4_offchain_record_payment_attempt("+aa+","+aid+",'wallet_response','AAAA');"
        conflict="select public.v4_offchain_record_payment_attempt("+aa+","+aid+",'wallet_rejected',null);"
        race("immutable-outcome",hold(rec),scoped(conflict),["t"],["f"])
        ensure(q(scoped(rec))=="t","exact result retry failed")
        ensure(q("select count(*)=1 and bool_and(outcome='wallet_response' and wallet_boc='AAAA') from public.v4_offchain_payment_attempt_results where attempt_id="+aid+";")=="t","fresh outcome overwritten")
        # Lock order: common pair holds native locks; direct wallet lifecycle
        # issue must wait on the same lock, then safely finish.
        issue="select public.r5_issue_test_wallet_attempt("+aa+",'offchain-test-v1:"+("5"*64)+"');"
        race("lifecycle-native",hold("select "+sa+" is not null;"),scoped(issue),["t"],["t"])
        # Hold the existing recipient publication gate and let a different
        # native session publish the same numeric ID only after the wait.
        old=q(scoped("select "+sa+";"))
        import json
        old_obj=json.loads(old)
        ensure(old_obj["recipient_session"]==SB,"wrong original recipient")
        login="select public.r5_oauth_start('"+B+"','"+SB2+"',repeat('T',43),repeat('B',43),repeat('C',43));select count(*)=1 from public.r5_oauth_claim('"+B+"','"+SB2+"',repeat('T',43));select public.r5_oauth_finish_profile('"+B+"','"+SB2+"',repeat('T',43),'"+IB+"','r6-pair-recipient','r6pairrecipient',null,null);"
        race("new-recipient-session",hold("select "+sa+" is not null;"),scoped(login),["t"],["t","t","t"])
        expected=old.replace("'","''")
        ensure(q(scoped("select v4_channel_admin_private.r6_eligibility_snapshot_expected("+aa+",(select id from public.v4_offchain_purchase_intents where buyer_actor='"+A+"' and chat_id='"+CHAT+"'),(select purchase_epoch from public.v4_offchain_channels where chat_id='"+CHAT+"'),'20000000000','"+expected+"'::jsonb) is null;"))=="t","old recipient binding substituted")
        ensure(q(scoped("select "+sa+"->>'recipient_session'='"+SB2+"';"))=="t","new standalone observation missing")
        # A same-ID publication already in progress must cause fail-closed,
        # not wait for an identity gate while holding native locks.
        start_new="begin;set local role service_role;select public.r5_oauth_start('"+B+"','"+SB+"',repeat('U',43),repeat('B',43),repeat('C',43));select count(*)=1 from public.r5_oauth_claim('"+B+"','"+SB+"',repeat('U',43));select public.r5_oauth_finish_profile('"+B+"','"+SB+"',repeat('U',43),'"+IB+"','r6-pair-recipient','r6pairrecipient',null,null);select pg_sleep(8);commit;"
        x=start("r6-c-publish-a",start_new)
        until("select exists(select 1 from pg_stat_activity where datname='"+CLONE+"' and application_name='r6-c-publish-a' and wait_event='PgSleep');","publisher did not hold gate")
        ensure(q(scoped("select "+sa+" is null;"))=="t","busy publication gate not fail-closed")
        ensure(finish(x)==["t","t","t"],"same-session publication failed")
        ensure(q("select (select count(*) from public.v4_offchain_orders where chat_id in ('-100999010201','-100999010202'))=1 and not exists(select 1 from public.v4_offchain_orders where chat_id='"+CHAT+"') and not exists(select 1 from public.v4_offchain_delivery where chat_id in ('"+CHAT+"','-100999010201','-100999010202'));")=="t","C race created trade or new reservation")
        print("PASS R6 C reciprocal pair, review once, fresh immutable outcome, native lifecycle, new recipient session gate, old version rejection, legacy pilot only",flush=True)
    finally:
        for p in children:
            if p.poll() is None:p.kill();p.communicate(timeout=5)
        psql("r5_lab","drop database "+CLONE+" with (force);")
        ensure(psql("r5_lab","select count(*) from pg_database where datname='"+CLONE+"';")=="0","C race clone cleanup failed")
        print("PASS R6 C independent pair race clone removed",flush=True)
