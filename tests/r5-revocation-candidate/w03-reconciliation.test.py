"""Offline classifier negative and source-inventory regression tests."""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

p=Path(__file__).with_name("w03-reconciliation.py")
spec=importlib.util.spec_from_file_location("reconciliation",p)
r=importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)

ORDER="public.manual_product_orders"
LOG="public.manual_product_order_logs"
RPC="public.confirm_manual_product_payment_verified(p_order_id uuid, p_buyer_user_id uuid, p_transaction_hash text, p_paid_at timestamp with time zone)"
def snapshot():
    return {"format":1,"relations":{},"functions":{},"unexpected_relation_kinds":{}}
def field(name="id"):
    return {"name":name,"type":"uuid","not_null":True,"identity":"","generated":"",
            "default_digest":None,"acl_digest":"a"*32}
def relation():
    v={"kind":"r","rls":True,"force_rls":False,"owner":"fixture_installer",
       "access":{role:{key:False for key in r.ACCESS} for role in r.ROLES}}
    v.update({key:[] for key in r.DETAIL})
    v["columns"]=[field()]
    return v
def function():
    return {"returns":"text","owner":"fixture_installer","security_definer":False,"volatility":"v",
            "execute":{"anon":False,"authenticated":False,"service_role":True}}

class Reconciliation(unittest.TestCase):
    def setUp(self):
        self.a=snapshot()
        self.a["relations"][ORDER]=relation()
        self.a["relations"][LOG]=relation()
        self.a["functions"][RPC]=function()
        self.b=copy.deepcopy(self.a)
    def test_equal_not_approved(self):
        o=r.compare(self.a,self.b)
        self.assertEqual(o["relations"]["equal_metadata"],[LOG,ORDER])
        self.assertEqual(o["decision"],r.BLOCKED)
    def test_missing_collision(self):
        del self.b["relations"][LOG]
        self.assertEqual(r.compare(self.a,self.b)["relations"]["missing"],[LOG])
    def test_extra_collision(self):
        self.b["relations"]["public.products"]=relation()
        self.assertEqual(r.compare(self.a,self.b)["relations"]["extra"],["public.products"])
    def test_column_missing_extra_changed(self):
        self.a["relations"][ORDER]["columns"] += [field("old"),field("changed")]
        self.b["relations"][ORDER]["columns"] += [field("extra"),dict(field("changed"),type="text")]
        v=r.compare(self.a,self.b)["relations"]["drift"][ORDER]["columns"]
        self.assertEqual(v,{"missing":["old"],"extra":["extra"],"changed":["changed"]})
    def test_column_reorder_detected(self):
        self.a["relations"][ORDER]["columns"].append(field("other"))
        self.b=copy.deepcopy(self.a)
        self.b["relations"][ORDER]["columns"].reverse()
        self.assertTrue(r.compare(self.a,self.b)["relations"]["drift"][ORDER]["columns"]["order_changed"])
    def test_rls_and_access(self):
        self.b["relations"][ORDER]["rls"]=False
        self.b["relations"][ORDER]["access"]["anon"]["column_select"]=True
        self.assertEqual(set(r.compare(self.a,self.b)["relations"]["drift"][ORDER]["fields"]),{"rls","access"})
    def test_function_grant(self):
        self.b["functions"][RPC]["execute"]["anon"]=True
        self.assertEqual(r.compare(self.a,self.b)["functions"]["drift"][RPC]["fields"],["execute"])
    def test_function_signature_change(self):
        self.b["functions"][RPC.replace("p_paid_at timestamp with time zone","p_paid_at text")]=self.b["functions"].pop(RPC)
        report=r.compare(self.a,self.b)["functions"]
        self.assertEqual(report["missing"],[RPC])
        self.assertEqual(len(report["extra"]),1)
    def test_wrong_relation_kind(self):
        del self.b["relations"][ORDER]
        self.b["unexpected_relation_kinds"][ORDER]="S"
        o=r.compare(self.a,self.b)
        self.assertIn(ORDER,o["unexpected_relation_kinds"])
        self.assertIn(ORDER,o["relations"]["missing"])
    def test_missing_role_or_field_denied(self):
        del self.b["relations"][ORDER]["access"]["anon"]
        with self.assertRaisesRegex(ValueError,"Incomplete effective access"): r.validate(self.b)
    def test_duplicate_column_rejected(self):
        self.b["relations"][ORDER]["columns"].append(field())
        with self.assertRaisesRegex(ValueError,"Duplicate"): r.validate(self.b)
    def test_invalid_digest_rejected(self):
        self.b["relations"][ORDER]["columns"][0]["acl_digest"]="raw policy text"
        with self.assertRaisesRegex(ValueError,"fingerprint"): r.validate(self.b)
    def test_out_of_scope_denied(self):
        self.b["relations"]["public.other"]=relation()
        with self.assertRaisesRegex(ValueError,"Out-of-scope"): r.validate(self.b)
    def test_json_member_duplicate_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/"probe.json"
            f.write_text('{"format":1,"format":1}')
            with self.assertRaisesRegex(ValueError,"Duplicate JSON key"): r.read_json(f)
    def test_unknown_detail_business_row_denied(self):
        self.b["relations"][ORDER]["rows"]=[]
        with self.assertRaisesRegex(ValueError,"Incomplete relation"): r.validate(self.b)
    def test_source_manual_rehearsal_remains_held(self):
        plan=r.read_json(r.foundation.PLAN)
        selected=r.manual_files(plan)
        self.assertEqual(len(selected),6)
        for record in plan["records"]:
            if record["path"] in selected: self.assertEqual(record["disposition"],"hold")
        self.assertEqual(len(r.foundation.verify(plan)),18)
    def test_exact_ledger_no_release(self):
        plan=r.read_json(r.foundation.PLAN)
        ledger=[{"version":x["version"],"name":Path(x["path"]).stem[15:]} for x in plan["records"]]
        self.assertEqual(r.foundation.compare_ledger(plan,ledger)["matching_version_and_name"],47)
        self.assertEqual(r.compare(self.a,self.b)["decision"],r.BLOCKED)

if __name__=="__main__":
    unittest.main()
