#!/usr/bin/env python3
"""Source-derived authorization dependency rehearsal; no hosted input/output.

Extract selected existing repository function definitions, transplant only into
transaction-local lab schemas and replace the repository root literal with a
fabricated fixture subject. Never install original operational files in full.
"""
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OPS = ROOT / "supabase/operations"
HERE = Path(__file__).resolve().parent
SOURCE = (
    ("v4-admin-center-wallet-only.sql", "v4_ops_private.auth_session"),
    ("v4-admin-center-formal-mfa.sql", "v4_ops_private.formal_session"),
    ("v4-admin-center-formal-mfa.sql", "v4_ops_private.proved_wallet"),
    ("v4-admin-center-fast-session.sql", "v4_ops_private.recent_native_totp"),
    ("v4-admin-center-fast-session.sql", "v4_ops_private.member_for_basic_session"),
    ("v4-admin-center-wallet-step.sql", "v4_ops_private.member_for_session"),
    ("v4-admin-center-wallet-only.sql", "public.v4_ops_legacy_wallet_admission"),
    ("v4-admin-center-legacy-root-access.sql", "public.v4_ops_legacy_root_access"),
    ("v4-admin-center-legacy-root-rls.sql", "public.is_premium_admin"),
    ("v4-admin-controls.sql", "public.v4_catalog_item_visible"),
    ("v4-premium-fast-payment.sql", "public.v4_guard_premium_fast_order"),
    ("v4-premium-ton-only-new-business.sql", "public.v4_premium_ton_only_order_guard"),
)
SOURCE_BLOBS = {'v4-admin-center-legacy-root-access.sql': '0091191e0c3c49ed961fd75992ce1137c6122b18', 'v4-admin-center-legacy-root-rls.sql': 'e77625b667b9242c44d415f8798cc86b1587350e', 'v4-admin-center-fast-session.sql': '69f516b3daa66e85b329ca31d043932569d0f535', 'v4-admin-controls.sql': '0b16567e66b751afe835fc7377185638ba0c5085', 'v4-premium-fast-payment.sql': '1165b077efd66e2bc0dd8e02724349cf6b99bc88', 'v4-premium-ton-only-new-business.sql': 'f4ec40dd3a80d74192361e870371ae6c5d3af750', 'v4-admin-center-formal-mfa.sql': 'f274a449ac379effc78ccec1681df7d4be44d482', 'v4-admin-center-wallet-only.sql': '65181aaba5c99bf8e1119534e14b54d3723ad94c', 'v4-admin-center-wallet-step.sql': '76fb7b4b38a059d02c4ae5131cf3a584cad61694'}
ROOT_FIXTURE = "10000000-0000-4000-8000-000000000001"
SCHEMAS = {"public":"w03_authlab_public","auth":"w03_authlab_auth","v4_ops_private":"w03_authlab_private"}
FN = re.compile(r"\bcreate\s+(?:or replace\s+)?function\s+([a-z_][a-z_0-9]*\.[a-z_][a-z_0-9]*)\s*\(([^)]*)\)([\s\S]*?)\bas\s+(\$[A-Za-z_0-9]*\$)([\s\S]*?)\4\s*;",re.I)
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}",re.I)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def extract(text, name):
    matches=[m for m in FN.finditer(text) if m[1].lower()==name]
    require(len(matches)==1,"missing or ambiguous source function")
    m=matches[0]
    return {"name":m[1],"args":m[2],"header":m[3],"body":m[5]}


def emit(definition):
    name=definition["name"]
    require(name in {n for _,n in SOURCE},"function outside fixed source scope")
    body=definition["body"]
    if name=="public.v4_ops_legacy_root_access":
        require(len(UUID.findall(body))==1,"root literal shape changed")
        body=UUID.sub(ROOT_FIXTURE,body)
    else:
        require(not UUID.search(body),"unreviewed source identifier")
    require("$w03_source$" not in body,"unexpected source delimiter")
    # SQL source is fixed repository code, not an operator-provided snapshot.
    # All application schema references and the one nonempty search path are
    # redirected to isolated laboratory schemas. Builtin pg_catalog stays native.
    result="CREATE OR REPLACE FUNCTION "+name+"("+definition["args"]+")"+definition["header"]+" AS $w03_source$"+body+"$w03_source$;"
    result=re.sub(r"\b(public|auth|v4_ops_private)\.",lambda m:SCHEMAS[m[1]]+".",result)
    result=re.sub(r"(?i)(search_path\s*=\s*)public\s*,\s*pg_temp",r"\g<1>w03_authlab_public,pg_temp",result)
    require(not re.search(r"\b(public|auth|v4_ops_private)\.",result),"unqualified external application schema")
    return result


def definitions():
    inputs={}
    for file, expected in SOURCE_BLOBS.items():
        data=(OPS/file).read_bytes()
        digest=hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()
        require(digest==expected,"source blob changed; independent review required")
        inputs[file]=data.decode()
    return {name:extract(inputs[file],name) for file,name in SOURCE}


def render():
    ds=definitions()
    # Lab setup and tests are source-derived fixtures, no real hosted metadata.
    return ((HERE/"w03-auth-dependency-fixture.sql").read_text()+"\n"+
            "\n".join(emit(ds[n]) for _,n in SOURCE)+"\n"+
            (HERE/"w03-auth-dependency-check.sql").read_text())


if __name__=="__main__":
    require(sys.argv[1:]==[],"no external arguments, source-only rehearsal")
    print(render(),end="")
