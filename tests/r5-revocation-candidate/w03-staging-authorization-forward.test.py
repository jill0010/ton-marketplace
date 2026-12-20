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
# All-absent app foundation is not a four-function replacement. No
# readiness claim based solely on normalized existence or a synthetic test.
initial=m["classify_initial"]
initial_functions={**dict.fromkeys(m["APP"],"missing"),**dict.fromkeys(m["NATIVE"],"native_verified")}
closed_review={**approval,"closed_acl_review":True}
assert classify(base,relations,initial_functions,**approval)=="BLOCKED_FOUNDATION_REQUIRED"
assert initial(base,relations,initial_functions)=="BLOCKED_REVIEW_AND_BINDING_REQUIRED"
assert initial(base,relations,initial_functions,**closed_review)=="CLOSED_INITIAL_CANDIDATE_APPROVAL_REQUIRED"
for field in closed_review:
    assert initial(base,relations,initial_functions,**{**closed_review,field:False})=="BLOCKED_REVIEW_AND_BINDING_REQUIRED"
for name in base:
    assert initial({**base,name:False},relations,initial_functions,**closed_review)=="BLOCKED_FOUNDATION_REQUIRED"
for name in relations:
    assert initial(base,{**relations,name:False},initial_functions,**closed_review)=="BLOCKED_FOUNDATION_REQUIRED"
for name in m["NATIVE"]:
    assert initial(base,relations,{**initial_functions,name:"missing"},**closed_review)=="BLOCKED_FOUNDATION_REQUIRED"
    assert initial(base,relations,{**initial_functions,name:"unknown"},**closed_review)=="BLOCKED_UNKNOWN_DRIFT"
    assert initial(base,relations,{**initial_functions,name:"candidate"},**closed_review)=="BLOCKED_UNKNOWN_DRIFT"
for name in m["APP"]:
    for state in ("candidate","reviewed_predecessor"):
        assert initial(base,relations,{**initial_functions,name:state},**closed_review)=="BLOCKED_PARTIAL_APPLICATION_FOUNDATION"
    assert initial(base,relations,{**initial_functions,name:"unknown"},**closed_review)=="BLOCKED_UNKNOWN_DRIFT"
    assert initial(base,relations,{**functions,name:"missing"},**closed_review)=="BLOCKED_PARTIAL_APPLICATION_FOUNDATION"
for state in (functions,mixed,legacy):
    assert initial(base,relations,state,**closed_review)=="USE_EXISTING_FORWARD_CLASSIFIER"
for kwargs in ({**closed_review,"closed_acl_review":1},{**closed_review,"physical_review":1}):
    try:
        initial(base,relations,initial_functions,**kwargs)
    except ValueError:
        pass
    else:
        raise AssertionError("invalid closed approval assessment accepted")
try:
    initial(base,relations,{**initial_functions,"public.unreviewed":"missing"},**closed_review)
except ValueError:
    pass
else:
    raise AssertionError("extra application function accepted")
ds=m["lab"].definitions()
order=m["closed_source_order"](ds)
assert len(order)==len(set(order))==12
assert all(order.index(dep)<order.index(name) for name in order for dep in m["APP_CALLS"][name])
n=order[0]
for changed in ({**ds[n],"args":"another boolean"},
                {**ds[n],"header":" RETURNS text LANGUAGE sql "},
                {**ds[n],"body":ds[n]["body"]+" public.unreviewed_fn()"},
                {**ds[n],"body":ds[n]["body"]+" v4_ops_private.formal_session()"}):
    try:
        m["closed_source_order"]({**ds,n:changed})
    except ValueError:
        pass
    else:
        raise AssertionError("changed closed source scope accepted")
sql=m["render"]()
assert sql.rstrip().endswith("ROLLBACK;")
assert sql.count("$forward_ddl$")==8
assert sql.count("$closed_ddl$")==24
start=sql.index("CREATE FUNCTION w03_authlab_private.fixture_install_closed")
end=sql.index("SELECT true AS w03_closed_initial_bootstrap_proved;")
closed=sql[start:end]
assert "CREATE OR REPLACE FUNCTION" not in closed
assert "GRANT EXECUTE" not in closed
for name in order:
    assert "REVOKE ALL ON FUNCTION "+m["signature"](name)+" FROM PUBLIC,anon,authenticated,service_role;" in closed
for guard in ("W03_CLOSED_INJECTED_FAILURE","W03_CLOSED_NAME_COLLISION",
              "W03_CLOSED_DEPENDENCY_MISSING","W03_CLOSED_EXECUTE_LEAK",
              "W03_CLOSED_UNRELATED_CATALOG_CHANGE","W03_CLOSED_FUNCTION_METADATA"):
    assert guard in closed
assert end<sql.index("GRANT EXECUTE ON FUNCTION w03_authlab_public.v4_ops_legacy_root_access")
assert end<sql.index("W03_P3_STAFF_AUTHORIZATION_MATRIX_PASS")
assert "W03_FORWARD_INJECTED_FAILURE" in sql and "W03_FORWARD_SOURCE_UNKNOWN" in sql
assert "W03_FORWARD_METADATA_DRIFT" in sql and "W03_FORWARD_POSTCONDITION" in sql
assert "w03_authorization_forward_proved" in sql
# The same source-derived permission fixture must run after the forward
# replacement, not just in the independent initial dependency rehearsal.
assert sql.count("W03_P3_STAFF_AUTHORIZATION_MATRIX_PASS") == 1
assert sql.index("W03_P3_STAFF_AUTHORIZATION_MATRIX_PASS") < sql.rindex("ROLLBACK;")
print("PASS fixed-scope authorization replacement/closed-initial classifiers, pinned call graph and source-only renderer")
