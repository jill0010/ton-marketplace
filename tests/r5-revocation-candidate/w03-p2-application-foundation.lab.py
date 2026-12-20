"""Run only against a new temporary isolated PostgreSQL 17 single-user cluster."""
import argparse
import os
from pathlib import Path
import re
import subprocess
import tempfile

MARKERS = ("W03_P2_ATOMIC_PASS", "W03_P2_CONFLICT_3_PASS",
           "W03_P2_MIXED_IDEMPOTENT_PASS", "W03_P2_EMPTY_IDEMPOTENT_PASS",
           "W03_P2_ROLE_12_PASS", "W03_P2_UNRELATED_LEDGER_PASS",
           'w03_p2_removed = "t"')

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--native-bin", required=True, type=Path,
                   help="trusted local PG17 bin directory; initdb and postgres")
    p.add_argument("--native-lib", type=Path, help="local trusted PG runtime libraries if needed")
    args = p.parse_args()
    bin_dir = args.native_bin.resolve()
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="w03-p2-local-") as tmp:
        env = {"PATH":"/usr/bin:/bin", "LANG":"C", "LC_ALL":"C", "HOME":tmp}
        if args.native_lib:
            env["LD_LIBRARY_PATH"] = str(args.native_lib.resolve())
        version = subprocess.check_output([str(bin_dir/"postgres"), "--version"], env=env, text=True)
        if not re.search(r"PostgreSQL\) 17\.", version):
            raise SystemExit("HOLD: PostgreSQL 17 required")
        data = str(Path(tmp)/"data")
        subprocess.run([str(bin_dir/"initdb"), "-D",data,"-U","w03_p2_bootstrap",
                        "--auth=trust","--no-locale","--encoding=UTF8"],
                       env=env,capture_output=True,check=True,timeout=60)
        sql = Path(__file__).with_suffix(".sql").read_text()
        # Single-user -j treats a blank line as an input terminator. Keep the
        # entire lab in one input chunk except the separate post-rollback query.
        sql = re.sub(r"\n[ \t]*\n+", "\n", sql)
        sql = "SET w03.p2_lab='disposable-single-user-fixture';\n\n" + sql.replace("ROLLBACK;\n", "ROLLBACK;\n\n") + "\n\n"
        res = subprocess.run([str(bin_dir/"postgres"),"--single","-D",data,"-j",
                              "-c","listen_addresses=","-c","log_statement=none",
                              "-c","log_min_error_statement=panic","postgres"],
                             env=env,input=sql,text=True,capture_output=True,timeout=120)
        output=res.stdout+"\n"+res.stderr
        if res.returncode or any(x in output for x in ("ERROR:","FATAL:","PANIC:")) or not all(m in output for m in MARKERS):
            # All input is synthetic; print errors only, never an environment or DSN.
            print(output)
            raise SystemExit("HOLD: local proof failed")
        print(version.strip())
        for m in MARKERS:
            print(m)
        print("P2_LOCAL_SYNTHETIC_PASS; temporary cluster removed; hosted HOLD")

if __name__ == "__main__":
    main()
