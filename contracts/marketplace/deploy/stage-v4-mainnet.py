#!/usr/bin/env python3
"""Stage only isolated V4 service accounts, units and private configuration.
No seed read, no production DB write, no systemd start/enable, no V3 mutation.
"""
import argparse,json,os,re,secrets,stat,subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
PREFIX="ton-v4-mainnet-"
MARKET="0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f"
OWNER="0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503"
ROLES=["relay","settlement","observer","signer-0","signer-1","signer-2"]
UNITS=["signer-relay","settlement","observer","signer@"]
def run(*args):
    return subprocess.run(args,check=True,text=True,capture_output=True).stdout.strip()
def safe_source(path):
    st=path.lstat()
    if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o007:
        raise RuntimeError("Unsafe public-key source")
    return path.read_text()
def put(path,value,owner,group,mode):
    if path.exists() or path.is_symlink():
        raise RuntimeError("Refusing to overwrite existing V4 file: "+str(path))
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,mode)
    with os.fdopen(fd,"w") as f:
        f.write(value)
        os.fchown(f.fileno(),owner,group)
        os.fchmod(f.fileno(),mode)
def env(d): return "".join(k+"="+v+"\n" for k,v in d.items())
def js(d): return json.dumps(d,indent=2)+"\n"
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--check-only",action="store_true")
    p.add_argument("--stage",action="store_true")
    args=p.parse_args()
    if args.check_only==args.stage: p.error("Select exactly one mode")
    for unit in UNITS:
        source=ROOT/"deploy/systemd"/(PREFIX+unit+".service")
        content=source.read_text()
        assert "ConditionPathExists=/etc/"+PREFIX in content
        assert "User="+PREFIX in content and "ton-v3-mainnet" not in content
        assert "MAINNET_" in content and "ProtectSystem=strict" in content
    if args.check_only:
        print("V4 unit isolation checks passed; no system changes.")
        return
    assert os.geteuid()==0, "Root required for staging only"
    assert ROOT==Path("/opt/ton-marketplace/contracts/marketplace"), "Pinned VPS checkout required"
    keys=json.loads(safe_source(Path("/etc/ton-v3-mainnet-relay/public-keys.json")))
    assert len(keys)==3 and len(set(keys))==3 and all(re.fullmatch(r"[0-9a-f]{64}",k) for k in keys)
    # Fail before making changes if any existing V4 staging is present.
    for role in ROLES:
        for base in ("/etc","/var/lib"):
            path=Path(base)/(PREFIX+role)
            assert not path.exists() and not path.is_symlink(), str(path)+" already exists; preserve it"
    for unit in UNITS:
        path=Path("/etc/systemd/system")/(PREFIX+unit+".service")
        assert not path.exists() and not path.is_symlink(), str(path)+" already exists"
    identities={}
    for role in ROLES:
        user=PREFIX+role
        result=subprocess.run(["getent","passwd",user],capture_output=True)
        assert result.returncode==2, "Existing account requires explicit review: "+user
        result=subprocess.run(["getent","group",user],capture_output=True)
        assert result.returncode==2, "Existing group requires explicit review: "+user
    for role in ROLES:
        user=PREFIX+role
        run("useradd","--system","--user-group","--no-create-home","--shell","/usr/sbin/nologin",user)
        uid=int(run("id","-u",user));gid=int(run("id","-g",user))
        identities[role]=(uid,gid)
        run("install","-d","-o","root","-g",user,"-m","0750","/etc/"+user)
        run("install","-d","-o",user,"-g",user,"-m","0750" if role=="settlement" else "0700","/var/lib/"+user)
    tokens=[secrets.token_hex(32) for _ in range(4)]
    def config(role,name,value,private=False):
        uid,gid=identities[role]
        put(Path("/etc")/(PREFIX+role)/name,value,uid if private else 0,gid,0o600 if private else 0o640)
    config("relay","public-keys.json",js(keys),True)
    config("relay","runtime.env",env({"V3_MAINNET_RELAY_ADMIN_TOKEN":tokens[0],**{"V3_MAINNET_RELAY_SIGNER_"+str(i)+"_TOKEN":tokens[i+1] for i in range(3)}}))
    config("settlement","config.json",js({"networkGlobalId":-239,"mode":"assemble-only","marketplace":MARKET,"owner":OWNER,"epoch":1,"trustedKeys":keys}))
    config("settlement","runtime.env",env({"V3_MAINNET_RELAY_ADMIN_TOKEN":tokens[0],"V3_MAINNET_SETTLEMENT_SUBMIT_APPROVED":"false","V3_MAINNET_RELEASE_APPROVED":"false","V3_MAINNET_INDEXED_PRODUCER_ENABLED":"false"}))
    config("observer","runtime.env",env({"V4_MAINNET_PAYMENT_FINALITY_ENABLED":"false"}))
    settle=PREFIX+"settlement"
    run("install","-d","-o",settle,"-g",settle,"-m","0750","/var/lib/"+settle+"/evidence")
    for i in range(3):
        role="signer-"+str(i)
        run("usermod","-aG",settle,PREFIX+role)
        run("install","-d","-o",settle,"-g",settle,"-m","0750","/var/lib/"+settle+"/evidence/"+role)
        config(role,"worker.json",js({"networkGlobalId":-239,"mode":"mainnet-review-only","marketplace":MARKET,"epoch":1,"signerIndex":i,"trustedKeys":keys}),True)
        config(role,"orders.json",js({"networkGlobalId":-239,"mode":"mainnet-order-review-only","marketplace":MARKET,"epoch":1,"signerIndex":i,"orders":{}}),True)
        config(role,"runtime.env",env({"V3_MAINNET_SIGNER_RELAY_TOKEN":tokens[i+1],"V3_MAINNET_SIGNER_SIGNING_APPROVED":"false"}))
    for unit in UNITS:
        name=PREFIX+unit+".service"
        run("install","-m","0644",str(ROOT/"deploy/systemd"/name),"/etc/systemd/system/"+name)
    run("systemctl","daemon-reload")
    print("V4 staged; no ready files, seed copies, start, enable or V3 changes. Separate operator credentials and verified live bindings still required.")
if __name__=="__main__": main()
