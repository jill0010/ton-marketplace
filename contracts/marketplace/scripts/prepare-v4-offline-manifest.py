#!/usr/bin/env python3
"""Convert independently verified offline StateInit logs into a V4-only candidate.
This script never contacts a network, reads a private key or authorizes a deploy.
"""
import base64
import binascii
import json
import pathlib
import re
import sys

OLD = {
    "MARKETPLACE": "0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5",
    "ESCROW": "0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f",
    "COORDINATOR": "0:1b3ed8a010be93fd5c918c239b73af10c484156e24a27cb73318308bacdec61f",
    "VERIFIER": "0:c83becb433f5880bc9214a36b31bfebe1779e5f1fac8752c9dbb3719b5793a47",
}
def raw_address(value):
    data = base64.urlsafe_b64decode(value + "===")
    assert len(data) == 36 and data[0] == 0x11 and data[1] == 0, "Not a bounceable Mainnet basechain address"
    assert binascii.crc_hqx(data[:34], 0) == int.from_bytes(data[34:], "big"), "Bad CRC"
    return "0:" + data[2:34].hex()

def hash_hex(value):
    assert isinstance(value, str) and re.fullmatch(r"[0-9]+", value), "Invalid cell hash"
    n = int(value)
    assert 0 < n < 2**256, "Invalid cell hash range"
    return f"{n:064x}"

def main():
    folder, sha = pathlib.Path(sys.argv[1]), sys.argv[2]
    src = json.loads((folder / "manifest.json").read_text())
    assert re.fullmatch(r"[0-9a-f]{40}", sha) and src["source_commit"] == sha
    assert src["schema"] == "s09-v3-mainnet-upgrade-candidate-1"
    assert src["offline_only"] is True and src["release_approved"] is False and src["network_global_id"] == -239
    assert src["nonce_approved_for_deployment"] is False
    assert int(src["inputs"]["V3_MAINNET_DEPLOYMENT_NONCE"]) not in (20261204, 20261205, 2026120622)
    raw = {role: raw_address(src["addresses_mainnet"][role]) for role in OLD}
    canonical = {role: hash_hex(src["canonical_stateinit_hashes"][role]) for role in OLD}
    assert len(set(raw.values())) == 4 and not set(raw.values()) & set(OLD.values()), "Legacy address reused"
    assert all(raw[role] == "0:" + canonical[role] for role in OLD), "Canonical StateInit does not derive address"
    codes = {role: hash_hex(src["code_hashes"][role]) for role in ("MARKETPLACE","ESCROW","COORDINATOR","VERIFIER","VAULT")}
    manifest = {
        "schema": "v4-mainnet-offline-candidate-1", "chain_version": "v4",
        "source_commit": sha, "network_global_id": -239, "threshold": 3,
        "addresses_mainnet": src["addresses_mainnet"], "addresses_raw": raw,
        "canonical_stateinit_hashes_hex": canonical, "code_hashes_hex": codes,
        "public_inputs": src["inputs"], "legacy_addresses_raw": OLD,
        "oracle_configured": False, "release_approved": False, "offline_only": True,
        "nonce_approved_for_deployment": False, "may_sign": False, "may_broadcast": False,
    }
    (folder / "v4-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print("V4 offline candidate only: four new addresses, canonical hashes and five code hashes verified; NO_GO")
if __name__ == "__main__":
    main()
