"""Synthetic only: never supply Staging data or credentials to this test."""
from copy import deepcopy
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("gate", Path(__file__).with_name("w03-root-identity-recovery-gate.py"))
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)

def uid(n):
    return f"10000000-0000-4000-8000-{n:012d}"

target, candidate, attempt, cipher = "a"*64, "b"*40, "c"*64, "d"*64
ordinary, new, source = uid(1), uid(2), uid(3)
old = "2026-01-01T00:00:00Z"
capture, restore, start, created, post, end = [f"2026-01-02T00:{i:02d}:00Z" for i in (0, 2, 3, 4, 5, 30)]

def u(sid, t):
    return dict(id=sid, role="authenticated", is_sso_user=False, is_anonymous=False,
                created_at=t, updated_at=t, last_sign_in_at=None)

def identity(sid, userid, t):
    return dict(id=sid, user_id=userid, provider="email", created_at=t, updated_at=t, last_sign_in_at=t)

def session(sid, userid, t):
    return dict(id=sid, user_id=userid, created_at=t, updated_at=t, not_after=None)

before = dict(scope=g.SCOPE, target=target, candidate=candidate, attempt=attempt,
    captured_at=capture, users=[u(ordinary, old)], identities=[identity(uid(10), ordinary, old)],
    sessions=[session(uid(20), ordinary, old)])
after = deepcopy(before)
after["captured_at"] = post
after["users"].append(u(new, created))
after["identities"].append(identity(uid(11), new, created))
digest = g.snapshot_digest(before, target, candidate, attempt)
receipt = dict(scope=g.SCOPE, target=target, candidate=candidate, attempt=attempt,
    snapshot_digest=digest, restored_digest=digest, capture_ciphertext=cipher, restore_ciphertext=cipher,
    restored_at=restore, reviews=dict.fromkeys(g.REVIEW_FLAGS, True))
kw = dict(target=target, candidate=candidate, attempt=attempt, ordinary=ordinary, not_before=old)
pkw = dict(**kw, new_subject=new, excluded_source_subject=source, start=start, deadline=end,
           now=post, reviews=dict.fromkeys(g.POST_FLAGS, True))
cases = 0

def pre(b=before, r=receipt, expected=g.HOLD, **overrides):
    global cases
    assert g.precreation(b, r, **{**kw, "now":start, **overrides}) == expected
    cases += 1

def aftercheck(b=before, a=after, r=receipt, expected=g.HOLD, **overrides):
    global cases
    assert g.postcreation(b, a, r, **{**pkw, **overrides}) == expected
    cases += 1

pre(expected=g.PRE_REVIEW)
aftercheck(expected=g.POST_REVIEW)
# Reordering does not affect artifact digest or exact comparison.
permuted=deepcopy(after); permuted["users"].reverse(); permuted["identities"].reverse()
aftercheck(a=permuted, expected=g.POST_REVIEW)
for flag in g.REVIEW_FLAGS:
    bad=deepcopy(receipt); bad["reviews"][flag]=False; pre(r=bad); aftercheck(r=bad)
for flag in g.POST_FLAGS:
    bad=dict.fromkeys(g.POST_FLAGS, True); bad[flag]=False; aftercheck(reviews=bad)
for k, v in (("scope", "old-scoped-receipt"), ("target", "e"*64), ("candidate", "e"*40),
             ("attempt", "e"*64), ("restored_digest", "e"*64), ("restore_ciphertext", "e"*64),
             ("restored_at", "2026-01-03T00:00:00Z")):
    pre(r={**receipt,k:v})
pre(r={**receipt,"full_disaster_recovery":True})
pre(r={"status":"passed"})
pre(not_before=capture)
pre(now="2026-01-03T00:00:00Z")
pre(ordinary=uid(99))
aftercheck(new_subject=ordinary)
aftercheck(excluded_source_subject=new)
aftercheck(deadline="2026-01-02T01:00:00Z")
aftercheck(now="2026-01-02T00:31:00Z")
aftercheck(start="2026-01-02T00:05:01Z")
aftercheck(a=before)
for kind in g.FIELDS:
    bad=deepcopy(after); bad[kind].pop(0); aftercheck(a=bad)
    bad=deepcopy(after); bad[kind].append(deepcopy(bad[kind][0])); aftercheck(a=bad)
    bad=deepcopy(after); bad[kind][0]["updated_at"]=created; aftercheck(a=bad)
for k,v in (("role","service_role"),("is_anonymous",True),("is_sso_user",True),
            ("last_sign_in_at",created),("email","synthetic@example.invalid"),
            ("encrypted_password","not-a-real-secret"),("raw_app_meta_data",{})):
    bad=deepcopy(after); bad["users"][1][k]=v; aftercheck(a=bad)
bad=deepcopy(after); bad["users"].append(u(uid(4),created)); aftercheck(a=bad)
bad=deepcopy(after); bad["identities"][1]["provider"]="github"; aftercheck(a=bad)
bad=deepcopy(after); bad["identities"][1]["user_id"]=ordinary; aftercheck(a=bad)
bad=deepcopy(after); bad["identities"][1]["user_id"]=uid(99); aftercheck(a=bad)
bad=deepcopy(after); bad["identities"][1]["provider_id"]="fixture"; aftercheck(a=bad)
bad=deepcopy(after); bad["identities"].append(identity(uid(12),new,created)); aftercheck(a=bad)
bad=deepcopy(after); bad["sessions"].append(session(uid(21),new,created)); aftercheck(a=bad)
bad=deepcopy(after); bad["sessions"][0]["refresh_token"]="synthetic"; aftercheck(a=bad)
bad=deepcopy(after); bad["identities"][1]["last_sign_in_at"]=None; aftercheck(a=bad,expected=g.POST_REVIEW)
bad=deepcopy(after); bad["users"][1]["created_at"]=old; aftercheck(a=bad)
bad=deepcopy(after); bad["captured_at"]="2026-01-02T00:05:00+01:00"; aftercheck(a=bad)
bad=deepcopy(after); bad["target"]="e"*64; aftercheck(a=bad)
bad=deepcopy(before); bad["users"][0]["last_sign_in_at"]=old; pre(b=bad)
print(f"PASS {cases} synthetic root identity recovery and append-only gate cases; no real data or authority")
