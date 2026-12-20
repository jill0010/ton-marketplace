"""Offline source/decision regressions; run from the repository."""
import copy
import importlib.util
from pathlib import Path
import shutil
import tempfile
import unittest

P = Path(__file__).with_name("w03-p2-application-foundation.py")
spec = importlib.util.spec_from_file_location("p2", P)
p2 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p2)

class P2(unittest.TestCase):
    def setUp(self):
        self.a = dict.fromkeys(p2.FIELDS, "independently-reviewed-fixture")
        self.e = [{"object": n, "catalog": dict(self.a)} for n in ("fixture_one", "fixture_two")]
        self.o = copy.deepcopy(self.e)
        self.o[1]["catalog"] = None
        self.g = dict.fromkeys(p2.GATES, True)
        self.l = [{"version": "synthetic-ledger", "review": "INDEPENDENTLY_RECONCILED"}]

    def runplan(self):
        return p2.local_review(self.e, self.o, self.g, self.l)

    def test_all_47(self):
        rows = p2.source_matrix()
        self.assertEqual(len(rows),47)
        self.assertEqual(sum(r["decision"] == "RECONCILE_FORWARD" for r in rows),18)
        self.assertEqual(sum(r["decision"] == "EXCLUSIVE_MANAGED_HOLD" for r in rows),2)
        self.assertTrue(all(r["hosted"] == "HOLD" for r in rows))

    def test_frozen_source_tamper(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            manifest = root / p2.MANIFEST
            manifest.parent.mkdir(parents=True)
            shutil.copyfile(p2.ROOT / p2.MANIFEST, manifest)
            migrations = root / "supabase/migrations"
            migrations.parent.mkdir()
            shutil.copytree(p2.ROOT / "supabase/migrations", migrations)
            f = next(migrations.glob("*.sql"))
            f.write_bytes(f.read_bytes() + b"\n-- changed")
            with self.assertRaisesRegex(ValueError, "byte drift"):
                p2.source_matrix(root)
            f.unlink()
            with self.assertRaisesRegex(ValueError, "inventory drift"):
                p2.source_matrix(root)
            manifest.write_bytes(manifest.read_bytes() + b"\n")
            with self.assertRaisesRegex(ValueError, "manifest drift"):
                p2.source_matrix(root)

    def test_mixed(self):
        self.assertEqual(self.runplan()["actions"],
                         {"fixture_one": "PRESERVE", "fixture_two": "CREATE_CANDIDATE"})
        self.assertEqual(self.runplan()["hosted"], "HOLD")

    def test_all_current(self):
        self.o = copy.deepcopy(self.e)
        self.assertEqual(set(self.runplan()["actions"].values()), {"PRESERVE"})

    def test_all_missing(self):
        self.o = [{"object": r["object"], "catalog": None} for r in self.e]
        self.assertEqual(set(self.runplan()["actions"].values()), {"CREATE_CANDIDATE"})

    def test_every_gate(self):
        for g in self.g:
            with self.subTest(g=g):
                self.g[g] = False
                self.assertEqual(self.runplan()["decision"], "HOLD")
                self.g[g] = True

    def test_unknown_gate(self):
        self.g["unreviewed_extra"] = True
        self.assertEqual(self.runplan()["decision"], "HOLD")

    def test_each_catalog_conflict(self):
        for field in p2.FIELDS:
            with self.subTest(field=field):
                self.o[0]["catalog"][field] = "drift"
                self.assertEqual(self.runplan()["actions"], {})
                self.o[0]["catalog"][field] = self.a[field]

    def test_missing_scope(self):
        self.o.pop()
        with self.assertRaisesRegex(ValueError, "inventory"):
            self.runplan()

    def test_duplicate_scope(self):
        self.o.append(self.o[0])
        with self.assertRaisesRegex(ValueError, "duplicate"):
            self.runplan()

    def test_extra_scope(self):
        self.o.append({"object": "unknown", "catalog": None})
        with self.assertRaisesRegex(ValueError, "inventory"):
            self.runplan()

    def test_missing_field(self):
        self.o[0]["catalog"].pop("acl")
        with self.assertRaisesRegex(ValueError, "incomplete"):
            self.runplan()

    def test_unreviewed_ledger(self):
        for v in ("MATCHING_VERSION_AND_NAME", "UNKNOWN", "MISMATCH", "MISSING_PROVENANCE"):
            self.l[0]["review"] = v
            self.assertEqual(self.runplan()["decision"], "HOLD")

    def test_empty_ledger(self):
        self.l.clear()
        self.assertEqual(self.runplan()["decision"], "HOLD")

    def test_duplicate_ledger(self):
        self.l.append(self.l[0])
        with self.assertRaisesRegex(ValueError, "duplicate ledger"):
            self.runplan()

if __name__ == "__main__":
    unittest.main()
