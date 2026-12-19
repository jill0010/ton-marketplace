"""R6.2-D real native and alert contention; disposable clone, no sender."""
import subprocess
import time

CLONE="r6_d_native_alert_lab"
NA="fb000000-0000-4000-8000-000000000021"
NS="fb000000-0000-4000-8000-000000000011"
NI="999011101"
A="fc000000-0000-4000-8000-000000000021"
B="fc000000-0000-4000-8000-000000000022"
SA="fc000000-0000-4000-8000-000000000011"
SB="fc000000-0000-4000-8000-000000000012"
IA="999012101"
IB="999012102"
WA="0:"+"e"*64
WB="0:"+"f"*64
AU1="fc000000-0000-4000-8000-000000000101"
AU2="fc000000-0000-4000-8000-000000000102"
def run(psql,lab,base,env,root):
    def ensure(ok,msg):
        if not ok: raise AssertionError(msg)
    ensure(lab=="r5_channel_workspace_lab" and psql(lab,"select current_database()||':'||current_user;")==lab+":r5_lab","wrong D race source")
    ensure(psql("r5_lab","select count(*) from pg_database where datname='"+CLONE+"';")=="0","refusing existing D race clone")
    psql("r5_lab","create database "+CLONE+" template "+lab+";")
    children=[]
    def q(sql):return psql(CLONE,sql)
    def scoped(sql):return "begin;set local role service_role;"+sql+"commit;"
    def args(a,s,i):
        return "'"+a+"','"+s+"','"+i+"',(select verified_at from public.r5_lookup_live_identity('"+a+"','"+s+"'))"
    aa=args(A,SA,IA);bb=args(B,SB,IB)
    na=args(NA,NS,NI)
    def native(n):
        return "select public.v4_offchain_native_import('"+NI+"','-100999013"+str(n).zfill(3)+"','channel','r6quota"+str(n)+"','Synthetic import');"
    def pref(w,scope,enabled):
        return "select public.v4_auction_alert_preference('"+w+"',"+scope+","+enabled+");"
    def claim():
        return "public.v4_auction_claim_customer_alert()"
    def retry(key,lease):
        return "select public.v4_auction_finish_customer_alert('"+key+"','"+lease+"','retry',null,60);"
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
        a="r6-d-"+label+"-a";b="r6-d-"+label+"-b"
        x=start(a,first)
        until("select exists(select 1 from pg_stat_activity where datname='"+CLONE+"' and application_name='"+a+"' and wait_event='PgSleep');","C holder never reached controlled wait")
        y=start(b,second)
        until("select exists(select 1 from pg_stat_activity w join pg_stat_activity h on h.pid=any(pg_blocking_pids(w.pid)) where w.datname='"+CLONE+"' and w.application_name='"+b+"' and h.application_name='"+a+"');","no real PostgreSQL blocking observed "+label)
        xo,yo=finish(x),finish(y)
        ensure(xo==expected_a and yo==expected_b,"C unexpected race results "+label+": "+repr((xo,yo)))
        print("PASS R6 D "+label+" (actual PostgreSQL blocking observed)",flush=True)
    def hold(sql):return scoped(sql+"select pg_sleep(8);")
    try:
        print(psql(CLONE,file=root/"tests/r6-baseline-inventory/native-alert-race.setup.sql"),flush=True)
        race("native-quota",hold(native(200)),scoped(native(201)),["imported"],["limit"])
        ensure(q(scoped(native(200)))=="already_saved","quota replay not idempotent")
        ensure(q("select count(*)=200 and bool_and(state='draft' and price_nano is null and payout_wallet is null) from public.v4_offchain_channels where seller_telegram_id='"+NI+"';")=="t","native quota or draft invariant failed")
        # Owner inserts a second synthetic wallet, then changes the current
        # wallet session while import is racing. The durable link stays old.
        q("insert into private.wallet_identities(id,network,raw_address) values('fb000000-0000-4000-8000-000000000099','-239','0:'||repeat('8',64));")
        replace_wallet="update private.wallet_identity_sessions set wallet_identity_id='fb000000-0000-4000-8000-000000000099' where auth_user_id='"+NA+"';"
        race("native-wallet-rebind","begin;"+replace_wallet+"select pg_sleep(8);commit;",scoped(native(200)),[],["not_linked"])
        ensure(q(scoped("select public.v4_offchain_link_account("+na+",'0:"+("8"*64)+"');"))=="f","durable link overwritten by replacement wallet")
        ensure(q("select exists(select 1 from private.v4_offchain_wallet_accounts l join private.wallet_identities w on w.id=l.wallet_identity_id where l.telegram_id='"+NI+"' and w.raw_address='0:'||repeat('c',64));")=="t","original linked wallet lost")
        q("update private.wallet_identity_sessions set wallet_identity_id=(select wallet_identity_id from private.v4_offchain_wallet_accounts where telegram_id='"+NI+"') where auth_user_id='"+NA+"';")
        ensure(q(scoped(native(200)))=="already_saved","restored linked wallet rejected")
        race("native-logout",hold("select public.r5_oauth_logout("+na+");"),scoped(native(200)),["t"],["not_linked"])
        ensure(q("select count(*)=200 from public.v4_offchain_channels where seller_telegram_id='"+NI+"';")=="t","logout changed native drafts")
        # Opt-out commits first under the actual shared worker lock. The
        # claimant may only get B's still-authorized event, never A's.
        race("alert-opt-out",hold(pref(WA,aa,"false")),scoped("select "+claim()+"->>'telegram_id';"),["f"],[IB])
        ensure(q("select count(*)=2 and bool_and(status='suppressed' and lease is null) from public.v4_auction_alert_outbox where wallet='"+WA+"';")=="t","opted-out events remained live")
        row=q("select event_key||'|'||lease::text from public.v4_auction_alert_outbox where wallet='"+WB+"' and status='uncertain';")
        key,lease=row.split("|")
        # Retry wins its transaction, then unsubscribe waits on the exact
        # wallet lock. No retry may be claimed once unsubscribe commits.
        unsub="select public.v4_auction_set_subscription('"+WB+"','"+AU2+"',false);"
        race("alert-unsubscribe",hold(retry(key,lease)),scoped(unsub),["t"],["f"])
        ensure(q(scoped("select "+claim()+" is null;"))=="t","unsubscribed pending retry claimed")
        ensure(q("select count(*)=2 and bool_and(status='suppressed' and lease is null) from public.v4_auction_alert_outbox where wallet='"+WB+"';")=="t","unsubscribe did not suppress old tasks")
        # Fresh, synthetic observation for a NEW highest-bid event. B has
        # to opt in again and subscribe; old event keys cannot be revived.
        ensure(q(scoped("select public.v4_auction_set_subscription('"+WB+"','"+AU2+"',true);"))=="t","fresh B subscription failed")
        time.sleep(1.1)
        q("begin;update public.v4_nft_auction_bids set state='outbid' where auction_ref='"+AU2+"';update public.v4_nft_auctions set highest_nano='1100000000',observed_at=floor(extract(epoch from clock_timestamp()))::bigint where id='"+AU2+"';insert into public.v4_nft_auction_bids(auction_ref,bid_id,payer_wallet,principal_nano,state,accepted_at,evidence_hash) values('"+AU2+"','2','0:'||repeat('5',64),'1100000000','leading',floor(extract(epoch from clock_timestamp()))::bigint,repeat('c',64));commit;")
        ensure(q(scoped("select public.v4_auction_queue_customer_alerts();"))=="1","fresh event queue mismatch")
        # Per-recipient 60-second rate limit is retained. Age only the
        # historical attempted_at fixture, as owner, before the next race.
        q("update public.v4_auction_alert_outbox set attempted_at=clock_timestamp()-interval '61 seconds' where wallet='"+WB+"' and status='suppressed' and attempted_at is not null;")
        race("alert-logout",hold("select "+claim()+"->>'telegram_id';"),scoped("select public.r5_oauth_logout("+bb+");"),[IB],["t"])
        row=q("select event_key||'|'||lease::text from public.v4_auction_alert_outbox where wallet='"+WB+"' and status='uncertain';")
        key,lease=row.split("|")
        # Test dispatch denial and actual suppression in a rollback-only
        # transaction, then keep the accepted separate retry assertion.
        denied="begin;set local role service_role;select public.v4_auction_authorize_customer_alert('"+key+"','"+lease+"') is null;select count(*)=1 from public.v4_auction_alert_outbox where event_key='"+key+"' and status='suppressed' and lease is null and dispatch_authorized_at is null;rollback;"
        ensure(q(denied).splitlines()==["t","t"],"revoked claimed lease authorized dispatch or not suppressed")
        print("PASS R6 D revoked claimed lease dispatch denied and suppressed",flush=True)
        ensure(q(scoped(retry(key,lease)))=="t","revoked lease reconciliation failed")
        ensure(q(scoped("select "+claim()+" is null;"))=="t","logged-out event reclaimed")
        ensure(q("select count(*)=5 and bool_and(status='suppressed' and lease is null and message_id is null) from public.v4_auction_alert_outbox where auction_ref in ('"+AU1+"','"+AU2+"');")=="t","alert suppression/lease invariant failed")
        ensure(q("select not exists(select 1 from public.v4_offchain_orders) and not exists(select 1 from public.v4_offchain_delivery) and not public.v4_offchain_group_trade_enabled();")=="t","D race opened trade")
        print("PASS R6 D native quota/rebind/logout and alert opt-out/unsubscribe/logout actual races, exact draft and suppressed-task invariants",flush=True)
    finally:
        for p in children:
            if p.poll() is None:p.kill();p.communicate(timeout=5)
        psql("r5_lab","drop database "+CLONE+" with (force);")
        ensure(psql("r5_lab","select count(*) from pg_database where datname='"+CLONE+"';")=="0","D race clone cleanup failed")
        print("PASS R6 D independent native/alert race clone removed",flush=True)
