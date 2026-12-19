"""Offline negative regression cases for source and ledger classification."""
import copy
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest

P=Path(__file__).with_name("w03-staging-foundation.py")
spec=importlib.util.spec_from_file_location("foundation",P)
f=importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)

class TestFoundation(unittest.TestCase):
    def setUp(self):
        self.plan=json.loads(f.PLAN.read_text())
    def rejects(self, mutate, expected):
        plan=copy.deepcopy(self.plan)
        mutate(plan)
        with self.assertRaisesRegex(ValueError,expected):
            f.verify(plan)
    def test_exact(self):
        self.assertEqual(len(f.verify(self.plan)),18)
    def test_order(self):
        self.rejects(lambda p:p["records"].reverse(),"order drift")
    def test_id_collision(self):
        self.rejects(lambda p:p["records"][1].update(version=p["records"][0]["version"]),"collision")
    def test_drop_or_add(self):
        self.rejects(lambda p:p["records"].pop(),"count")
    def test_held_dependency(self):
        self.rejects(lambda p:p["records"][3]["depends_on"].append(p["records"][0]["version"]),"held/alternative")
    def test_alt_original_disjoint(self):
        self.rejects(lambda p:p["records"][-1].update(disposition="local"),"held/alternative|allowlist")
    def test_unverified_base(self):
        self.rejects(lambda p:p["external_prerequisites"]["legacy-products"].update(status="local_native_verified"),"Unverified")
    def test_changed_bytes_and_extra_file(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            dest=root/f.MIGRATION_DIR
            dest.parent.mkdir()
            shutil.copytree(f.ROOT/f.MIGRATION_DIR,dest)
            extra=dest/"20260101000000_unreviewed.sql"
            extra.touch()
            with self.assertRaisesRegex(ValueError,"inventory drift"): f.verify(self.plan,root)
            extra.unlink()
            p=root/self.plan["records"][0]["path"]
            p.write_bytes(p.read_bytes()+b"\n-- changed")
            with self.assertRaisesRegex(ValueError,"byte drift"): f.verify(self.plan,root)
    def test_matching_ledger_still_blocked(self):
        result=f.compare_ledger(self.plan,[{"version":r["version"],"name":Path(r["path"]).stem[15:]} for r in self.plan["records"]])
        self.assertEqual(result["matching_version_and_name"],47)
        self.assertTrue(result["decision"].startswith("BLOCKED"))
    def test_mismatch_and_unknown(self):
        v=self.plan["records"][0]["version"]
        result=f.compare_ledger(self.plan,[{"version":v,"name":"different"},{"version":"20260101000000","name":"local_only"}])
        self.assertEqual((result["same_version_different_name"],result["external_versions"],result["source_versions_absent"]),(1,1,46))
        self.assertTrue(result["decision"].startswith("BLOCKED"))
    def test_duplicate_observed(self):
        row={"version":"20260101000000","name":"x"}
        with self.assertRaisesRegex(ValueError,"Duplicate"): f.compare_ledger(self.plan,[row,row])

if __name__=="__main__": unittest.main()
