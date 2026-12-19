"""Completely synthetic seven-relation compiler and privacy regressions."""
import copy,importlib.util,json,sys,unittest
from pathlib import Path
p=Path(__file__).with_name("w03-forward-baseline.py")
spec=importlib.util.spec_from_file_location("baseline",p)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def row(t,k,n,d,meta):
    return {"relation":t,"kind":k,"name":n,"definition":d,
            "status":"absent" if d is None else "safe","digest":None if d is None else m.md5(d),"meta":meta}

def fixture():
    # Tiny source-derived shapes, not actual operational schema/metadata.
    s={"format":1,"relations":{t:{"kind":"r","rls":True,"force_rls":False} for t in m.TABLES},"definitions":[],
       "predicate":[{"name":"is_premium_admin","args":"","returns":"boolean","security_definer":False,"volatility":"s","language":"sql","empty_search_path":True,"source_class":"withheld","source_digest":"a"*32,"access":{"anon":False,"authenticated":True,"service_role":True}}]}
    cols={
        "products":[("id","uuid",True,"gen_random_uuid()"),("status","text",True,"'draft'::text"),("price","numeric(20,2)",True,None)],
        "ton_proof_challenges":[("payload","text",True,None),("expires_at","bigint",True,None)],
        "premium_orders":[("id","uuid",True,"gen_random_uuid()"),("user_id","uuid",False,None),("status","text",True,"'pending'::text")],
        "premium_payments":[("id","uuid",True,"gen_random_uuid()"),("order_id","uuid",True,None),("tx_hash","text",True,None)],
        "premium_pricing":[("id","text",True,None),("price","numeric",True,None)],
        "premium_order_logs":[("id","uuid",True,"gen_random_uuid()"),("order_id","uuid",True,None)],
        "premium_delivery_logs":[("id","uuid",True,"gen_random_uuid()"),("order_id","uuid",True,None)]}
    for t,c in cols.items():
        pk=c[0][0]
        for i,(n,typ,nn,d) in enumerate(c,1):
            s["definitions"].append(row(t,"default",n,d,{"ordinal":i,"type":typ,"not_null":nn,"identity":"","generated":""}))
        s["definitions"].append(row(t,"constraint",t+"_pkey",f"PRIMARY KEY ({pk})",{"type":"p","validated":True,"deferrable":False,"deferred":False}))
        s["definitions"].append(row(t,"index",t+"_pkey",f"CREATE UNIQUE INDEX {t}_pkey ON public.{t} USING btree ({pk})",{"valid":True,"ready":True,"unique":True,"primary":True,"constraint_owned":True}))
    def constraint(t,n,d,typ):
        s["definitions"].append(row(t,"constraint",n,d,{"type":typ,"validated":True,"deferrable":False,"deferred":False}))
    constraint("products","positive_price","CHECK ((price >= (0)::numeric))","c")
    constraint("products","known_status","CHECK ((status = ANY (ARRAY['draft'::text, 'listed'::text, 'sold'::text, 'delisted'::text])))","c")
    constraint("premium_orders","user_fk","FOREIGN KEY (user_id) REFERENCES auth.users(id)","f")
    for t in ("premium_payments","premium_order_logs","premium_delivery_logs"):
        constraint(t,t+"_order_fk","FOREIGN KEY (order_id) REFERENCES premium_orders(id)","f")
    constraint("premium_payments","tx_hash_key","UNIQUE (tx_hash)","u")
    s["definitions"].append(row("premium_payments","index","tx_hash_key","CREATE UNIQUE INDEX tx_hash_key ON public.premium_payments USING btree (tx_hash)",{"valid":True,"ready":True,"unique":True,"primary":False,"constraint_owned":True}))
    s["definitions"].append(row("products","index","product_active","CREATE UNIQUE INDEX product_active ON public.products USING btree (id) WHERE (status <> ALL (ARRAY['sold'::text, 'delisted'::text]))",{"valid":True,"ready":True,"unique":True,"primary":False,"constraint_owned":False}))
    s["definitions"].append(row("products","policy_using","synthetic policy","true",{"command":"r","permissive":True,"known_roles":["anon"],"unknown_role_count":0}))
    return s

class Test(unittest.TestCase):
    def setUp(self): self.s=fixture()
    def find(self,name,kind): return next(r for r in self.s["definitions"] if r["name"]==name and r["kind"]==kind)
    def mutate(self,x,d): x["definition"]=d;x["digest"]=m.md5(d)
    def test_complete_quarantine(self):
        out=m.render(self.s);self.assertEqual(out.count("CREATE TABLE "),7)
        self.assertEqual(out.count("FORCE ROW LEVEL SECURITY"),7)
        self.assertIn("REFERENCES auth.users",out)
        self.assertIn('REFERENCES "w03_forward_baseline"."premium_orders"',out)
        self.assertNotIn("CREATE POLICY",out);self.assertNotIn("CREATE FUNCTION",out)
        self.assertTrue(out.endswith("ROLLBACK;\n"));self.assertEqual(m.review(self.s)["decision"],m.BLOCKED)
    def test_missing_table(self):
        del self.s["relations"]["products"]
        with self.assertRaisesRegex(ValueError,"scope"):m.render(self.s)
    def test_rls_disabled(self):
        self.s["relations"]["products"]["rls"]=False
        with self.assertRaisesRegex(ValueError,"RLS"):m.render(self.s)
    def test_digest_drift(self):
        self.find("positive_price","constraint")["definition"]="CHECK (false)"
        with self.assertRaisesRegex(ValueError,"digest"):m.render(self.s)
    def test_duplicate_record(self):
        self.s["definitions"].append(copy.deepcopy(self.s["definitions"][0]))
        with self.assertRaisesRegex(ValueError,"duplicate"):m.render(self.s)
    def test_unknown_function(self):
        self.mutate(self.find("positive_price","constraint"),"CHECK (pg_sleep(1) IS NULL)")
        with self.assertRaisesRegex(ValueError,"identifier"):m.render(self.s)
    def test_subquery_rejected(self):
        self.mutate(self.find("positive_price","constraint"),"CHECK ((SELECT 1)=1)")
        with self.assertRaisesRegex(ValueError,"identifier"):m.render(self.s)
    def test_injection_rejected(self):
        self.mutate(self.find("positive_price","constraint"),"CHECK (price>0); DROP TABLE public.products")
        with self.assertRaises(ValueError):m.render(self.s)
    def test_unknown_literal(self):
        self.mutate(self.find("known_status","constraint"),"CHECK (status = 'unknown-private')")
        with self.assertRaisesRegex(ValueError,"literal"):m.render(self.s)
    def test_foreign_dependency(self):
        self.mutate(self.find("user_fk","constraint"),"FOREIGN KEY (user_id) REFERENCES auth.sessions(id)")
        with self.assertRaisesRegex(ValueError,"Auth dependency"):m.render(self.s)
    def test_withheld_constraint(self):
        r=self.find("positive_price","constraint");r["status"]="withheld";r["definition"]=None
        with self.assertRaisesRegex(ValueError,"unreviewed"):m.render(self.s)
    def test_owned_index_drift(self):
        self.mutate(self.find("products_pkey","index"),"CREATE UNIQUE INDEX products_pkey ON public.products USING btree (status)")
        with self.assertRaisesRegex(ValueError,"owned index"):m.render(self.s)
    def test_wrong_index_target(self):
        self.mutate(self.find("product_active","index"),"CREATE UNIQUE INDEX product_active ON public.premium_orders USING btree (id)")
        with self.assertRaisesRegex(ValueError,"index grammar"):m.render(self.s)
    def test_unknown_default(self):
        d=next(r for r in self.s["definitions"] if r["relation"]=="products" and r["name"]=="status")
        self.mutate(d,"current_setting('sensitive')")
        with self.assertRaisesRegex(ValueError,"default"):m.render(self.s)
    def test_no_privilege_equivalence(self):
        self.s["predicate"][0]["source_class"]="delegates_legacy_root_access_review_required"
        self.assertEqual(m.review(self.s)["decision"],m.BLOCKED)
        self.assertNotIn("is_premium_admin",m.render(self.s))

if __name__=="__main__":
    if sys.argv[1:]==["fixture"]: print(json.dumps(fixture(),sort_keys=True))
    else: unittest.main()
