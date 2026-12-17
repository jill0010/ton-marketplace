"""Render a short-lived Tonkeeper connection link locally. No network calls.
Optional local dependency: python -m pip install qrcode (before device test).
Never put the link in a command argument, log, screenshot or online QR site.
"""
import getpass
import json
import re
from urllib.parse import urlsplit, parse_qs

def validate(link):
    u = urlsplit(link)
    if len(link) > 8192 or u.scheme != "https" or u.netloc != "app.tonkeeper.com" or u.path not in ("/ton-connect", "/ton-connect/") or u.fragment:
        raise ValueError("Unexpected wallet link")
    q = parse_qs(u.query, keep_blank_values=True)
    if "e" in q or any(len(q.get(k, [])) != 1 for k in ("v", "id", "r")) or q["v"] != ["2"] or not re.fullmatch(r"[a-f0-9]{64}", q["id"][0]):
        raise ValueError("Invalid connection parameters")
    r = json.loads(q["r"][0])
    items = r.get("items")
    if r.get("manifestUrl") != "https://freegment.com/freegment-tonconnect-manifest.json" or not isinstance(items, list) or len(items) != 2:
        raise ValueError("Unexpected connection request")
    by_name = {x.get("name"): x for x in items}
    if set(by_name) != {"ton_addr", "ton_proof"} or by_name["ton_addr"].get("network", "-3") != "-3" or not re.fullmatch(r"offchain-test-v1:[a-f0-9]{64}", by_name["ton_proof"].get("payload", "")):
        raise ValueError("Not an isolated proof connection")

def main():
    import qrcode
    import warnings
    # Refuse terminals that cannot hide input instead of echoing the link.
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        link = getpass.getpass("Paste current test-wallet connection link (hidden): ")
    validate(link)
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_L, border=4)
    qr.add_data(link)
    qr.make(fit=True)
    qr.print_ascii(tty=False)
    print("Scan locally with the test wallet. Close/clear this terminal after the attempt; never share the QR.")
if __name__ == "__main__":
    try:
        main()
    except Exception:
        raise SystemExit("QR unavailable or invalid isolated link; no link was logged.")
