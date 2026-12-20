#!/usr/bin/env python3
import runpy
from pathlib import Path

m=runpy.run_path(str(Path(__file__).with_name("w03-staging-authorization-forward.py")))
classify=m["classify"]
base=dict.fromkeys(m["BASE"],True)
relations=dict.fromkeys(m["DEPENDENCIES"],True)
functions={**dict.fromkeys(m["APP"],"candidate"),**dict.fromkeys(m["NATIVE"],"native_verified")}
approval={"physical_review":True,"ledger_review":True,"target_binding":True}
assert classify(base,relations,functions)=="BLOCKED_REVIEW_AND_BINDING_REQUIRED"
assert classify(base,relations,functions,**approval)=="NO_REPLACEMENT_CANDIDATE_VERIFY_ONLY"
for name in base:
    assert classify({**base,name:False},relations,functions,**approval)=="BLOCKED_FOUNDATION_REQUIRED"
for name in relations:
    assert classify(base,{**relations,name:False},functions,**approval)=="BLOCKED_FOUNDATION_REQUIRED"
for name in functions:
    assert classify(base,relations,{**functions,name:"missing"},**approval)=="BLOCKED_FOUNDATION_REQUIRED"
    assert classify(base,relations,{**functions,name:"unknown"},**approval)=="BLOCKED_UNKNOWN_DRIFT"
mixed={**functions,m["TARGETS"][0]:"reviewed_predecessor"}
legacy={**functions,**dict.fromkeys(m["TARGETS"],"reviewed_predecessor")}
for state in (mixed,legacy):
    assert classify(base,relations,state,**approval)=="REVIEWED_FORWARD_CANDIDATE_APPROVAL_REQUIRED"
    for missing in approval:
        assert classify(base,relations,state,**{**approval,missing:False})=="BLOCKED_REVIEW_AND_BINDING_REQUIRED"
for name in m["APP"]-set(m["TARGETS"]):
    assert classify(base,relations,{**functions,name:"reviewed_predecessor"},**approval)=="BLOCKED_UNKNOWN_DRIFT"
for b,r,f in [({},relations,functions),(base,{},functions),(base,relations,{}),
    ({**base,"extra":True},relations,functions),(base,relations,{**functions,"extra":"candidate"}),
    ({**base,next(iter(base)):1},relations,functions)]:
    try:
        classify(b,r,f,**approval)
    except ValueError:
        pass
    else:
        raise AssertionError("invalid assessment accepted")
sql=m["render"]()
assert sql.rstrip().endswith("ROLLBACK;")
assert sql.count("$forward_ddl$")==8
assert "W03_FORWARD_INJECTED_FAILURE" in sql and "W03_FORWARD_SOURCE_UNKNOWN" in sql
assert "W03_FORWARD_METADATA_DRIFT" in sql and "W03_FORWARD_POSTCONDITION" in sql
assert "w03_authorization_forward_proved" in sql
# The same source-derived permission fixture must run after the forward
# replacement, not just in the independent initial dependency rehearsal.
assert sql.count("W03_P3_STAFF_AUTHORIZATION_MATRIX_PASS") == 1
assert sql.index("W03_P3_STAFF_AUTHORIZATION_MATRIX_PASS") < sql.rindex("ROLLBACK;")
print("PASS fixed-scope authorization plan classifier and source-only renderer")
