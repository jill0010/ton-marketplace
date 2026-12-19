"""Only fabricated expected/observed inputs; never load an operator snapshot."""
import copy
import importlib.util
import unittest
from pathlib import Path


def load(name):
    p=Path(__file__).with_name(name)
    spec=importlib.util.spec_from_file_location(p.stem,p)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m


m=load("w03-private-rehearsal.py")
fixtures=load("w03-forward-baseline.test.py")
auth=load("w03-auth-dependency-rehearsal.py")


class Compare(unittest.TestCase):
    def setUp(self):
        self.expected=fixtures.fixture()
        self.actual=copy.deepcopy(self.expected)
        self.actual["predicate"]=[]
        self.actual["definitions"]=[r for r in self.actual["definitions"] if r["kind"] in m.KINDS]
        for v in self.actual["relations"].values(): v["force_rls"]=True
        for r in self.actual["definitions"]:
            if r["kind"]=="index":
                r["definition"]=r["definition"].replace(" ON public."," ON w03_forward_baseline.")
                r["digest"]=m.base.md5(r["definition"])

    def compare(self):
        return m.compare(self.expected,self.actual)

    def test_match(self):
        self.assertEqual(self.compare()["decision"],m.DECISION)

    def test_missing(self):
        self.actual["definitions"].pop()
        with self.assertRaises(ValueError): self.compare()

    def test_duplicate(self):
        self.actual["definitions"].append(self.actual["definitions"][0])
        with self.assertRaises(ValueError): self.compare()

    def test_wrong_index(self):
        r=next(r for r in self.actual["definitions"] if r["kind"]=="index")
        r["definition"]=r["definition"].replace("btree","hash")
        r["digest"]=m.base.md5(r["definition"])
        with self.assertRaises(ValueError): self.compare()

    def test_digest(self):
        r=next(r for r in self.actual["definitions"] if r["kind"]=="index")
        r["digest"]="0"*32
        with self.assertRaises(ValueError): self.compare()

    def test_column_type(self):
        self.actual["definitions"][0]["meta"]["type"]="text"
        with self.assertRaises(ValueError): self.compare()

    def test_force_rls(self):
        self.actual["relations"]["products"]["force_rls"]=False
        with self.assertRaises(ValueError): self.compare()

    def test_policy_copied(self):
        self.actual["definitions"].append(next(r for r in self.expected["definitions"] if r["kind"]=="policy_using"))
        with self.assertRaises(ValueError): self.compare()

    def test_function_copied(self):
        self.actual["predicate"]=self.expected["predicate"]
        with self.assertRaises(ValueError): self.compare()

    def test_attnum_gaps(self):
        for r in self.expected["definitions"]:
            if r["kind"]=="default": r["meta"]["ordinal"]*=2
        self.assertEqual(self.compare()["decision"],m.DECISION)

    def test_order_changed(self):
        cols=[r for r in self.actual["definitions"] if r["kind"]=="default" and r["relation"]=="products"]
        cols[0]["meta"]["ordinal"],cols[1]["meta"]["ordinal"]=cols[1]["meta"]["ordinal"],cols[0]["meta"]["ordinal"]
        with self.assertRaises(ValueError): self.compare()

    def test_reader_scope(self):
        s=m.observed_reader()
        self.assertEqual(s.count("n.nspname='w03_forward_baseline'"),2)
        self.assertNotIn("n.nspname='public'",s)


class AuthRender(unittest.TestCase):
    def test_complete_render(self):
        defs=auth.definitions()
        self.assertEqual(len(defs),12)
        s=auth.render()
        self.assertTrue(s.endswith("ROLLBACK;\n"))
        self.assertEqual(s.count("CREATE OR REPLACE FUNCTION w03_authlab_"),12)
        self.assertNotRegex(s,r"\b(public|auth|v4_ops_private)\.")
        self.assertIn(auth.ROOT_FIXTURE,s)
        source_root=auth.UUID.findall(defs["public.v4_ops_legacy_root_access"]["body"])[0]
        self.assertNotIn(source_root,s)

    def test_unknown_identity_rejected(self):
        d=dict(auth.definitions()["v4_ops_private.auth_session"])
        d["body"]+=" -- 90000000-0000-4000-8000-000000000009"
        with self.assertRaises(ValueError):auth.emit(d)

    def test_ambiguous_source_rejected(self):
        source="CREATE FUNCTION public.is_premium_admin() RETURNS boolean LANGUAGE sql AS $$SELECT false$$;"
        with self.assertRaises(ValueError):auth.extract(source+source,"public.is_premium_admin")


if __name__=="__main__":
    unittest.main()
