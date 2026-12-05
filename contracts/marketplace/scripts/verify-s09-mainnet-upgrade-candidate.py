#!/usr/bin/env python3
"""Verify a fresh four-contract S09 Mainnet replacement manifest; no network or signing.

Usage: python3 verify-s09-mainnet-upgrade-candidate.py MANIFEST STATE_LOG CODE_LOG GIT_SHA
Emits validated NAME=VALUE environment assignments for the interactive launcher.
"""
import base64
import binascii
import json
import pathlib
import re
import sys

ROLES = ("MARKETPLACE", "ESCROW", "VERIFIER", "COORDINATOR")
CODE_ROLES = ("MARKETPLACE", "ESCROW", "COORDINATOR", "VAULT", "VERIFIER")
LEGACY_ADDRESSES = {
    "MARKETPLACE": "kQC9chsygXr4YaiUPxBns3uvdBY1lP4eB0Zmp-IYHSaM-KSN",
    "ESCROW": "kQBct_bRwO4FW5ZDLuDoxvWMqjG95fxG-LAzkPI_tDqZvDIm",
    "VERIFIER": "kQBvoIfWSPGFbISEmxNjjm6qANKi__DyQLsleSfYnnTwiHxC",
    "COORDINATOR": "kQA9cJDiE1zSJUt25RAYPpzXALxtnHFSzwKN3kwtwJBRLhxg",
}
LEGACY_ESCROW_CODE_HASH = "81598614757632845067695927561143533301816638303328283688424659201933137039160"
DEPLOYER_ADDRESS = "UQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVAx1-"
TREASURY_ADDRESS = "UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC"


def mainnet_address(encoded: str) -> str:
    assert re.fullmatch(r"kQ[A-Za-z0-9_-]{46}", encoded), "Invalid test-only candidate address"
    raw = base64.urlsafe_b64decode(encoded + "===")
    assert len(raw) == 36 and raw[0] == 0x91 and raw[1] == 0, "Invalid basechain candidate"
    assert binascii.crc_hqx(raw[:34], 0) == int.from_bytes(raw[34:], "big"), "Invalid candidate CRC"
    payload = bytes([0x11]) + raw[1:34]
    checksum = binascii.crc_hqx(payload, 0).to_bytes(2, "big")
    return base64.urlsafe_b64encode(payload + checksum).decode().rstrip("=")


def field(text: str, label: str) -> str:
    matches = re.findall(r"^" + re.escape(label) + r":\s*(\S+)\s*$", text, re.M)
    assert len(matches) == 1, "Missing or ambiguous field: " + label
    return matches[0]


def unsigned_decimal(value: object, label: str) -> int:
    assert isinstance(value, str) and re.fullmatch(r"[0-9]+", value), "Invalid " + label
    number = int(value)
    assert 0 <= number < (1 << 256), "Out of range " + label
    return number


def verify(manifest: dict, state: str, codes: str, sha: str) -> dict:
    assert re.fullmatch(r"[0-9a-f]{40}", sha), "Invalid source SHA"
    assert manifest["schema"] == "s09-v3-mainnet-upgrade-candidate-1", "Wrong schema"
    assert manifest["source_commit"] == sha, "Candidate belongs to a different Git commit"
    assert manifest["network_global_id"] == -239, "Wrong TON network"
    assert manifest["offline_only"] is True and manifest["release_approved"] is False, "Candidate is not a release authorization"
    assert manifest["nonce_approved_for_deployment"] is False and manifest["signer_independence_verified"] is False
    assert manifest["legacy_marketplace_must_remain_unchanged"] is True
    assert field(state, "F04_NETWORK_GLOBAL_ID") == "-239"
    assert field(state, "F04_THRESHOLD") == "3"
    assert field(state, "F04_RELEASE_GATE") == "NO_GO"

    values = manifest["inputs"]
    assert values["V3_MAINNET_DEPLOYER_ADDRESS"] == DEPLOYER_ADDRESS, "Deployer mismatch"
    assert values["PLATFORM_TREASURY_ADDRESS"] == TREASURY_ADDRESS, "Treasury mismatch"
    nonce = unsigned_decimal(values["V3_MAINNET_DEPLOYMENT_NONCE"], "nonce")
    assert 0 < nonce < (1 << 63) - 1 and nonce != 20261204, "Legacy or invalid nonce"
    keys = []
    for i in range(3):
        name = "V3_VALIDATOR_" + str(i) + "_PUBLIC_KEY"
        key = unsigned_decimal(values[name], name)
        assert 3 < key < (1 << 256), "Invalid validator public key"
        keys.append(key)
    assert len(set(keys)) == 3, "Duplicate validator keys"

    addresses = {}
    for role in ROLES:
        expected = mainnet_address(field(state, "F04_" + role + "_ADDRESS"))
        assert manifest["addresses_mainnet"][role] == expected, "Address mismatch: " + role
        assert expected != mainnet_address(LEGACY_ADDRESSES[role]), "Old address reused: " + role
        addresses[role] = expected
        for manifest_key, prefix in (
            ("stateinit_hashes", "F04_"),
            ("canonical_stateinit_hashes", "S09_"),
        ):
            suffix = "STATEINIT_HASH" if manifest_key == "stateinit_hashes" else "CANONICAL_STATEINIT_HASH"
            label = prefix + role + "_" + suffix
            value = field(state, label)
            assert manifest[manifest_key][role] == value and value.isdecimal(), "State hash mismatch: " + role
    assert len(set(addresses.values())) == 4, "Duplicate candidate addresses"

    for role in CODE_ROLES:
        value = field(codes, "F04_" + role + "_CODE_HASH")
        assert value.isdecimal() and manifest["code_hashes"][role] == value, "Code hash mismatch: " + role
    assert manifest["code_hashes"]["ESCROW"] != LEGACY_ESCROW_CODE_HASH, "Old escrow bytecode reused"
    exports = {key: values[key] for key in (
        "V3_MAINNET_DEPLOYER_ADDRESS", "PLATFORM_TREASURY_ADDRESS",
        "V3_MAINNET_DEPLOYMENT_NONCE", "V3_VALIDATOR_0_PUBLIC_KEY",
        "V3_VALIDATOR_1_PUBLIC_KEY", "V3_VALIDATOR_2_PUBLIC_KEY"
    )}
    for role in ROLES:
        exports["V3_EXPECTED_" + role + "_ADDRESS"] = addresses[role]
    return exports


def main() -> None:
    assert len(sys.argv) == 5, "Usage: verifier MANIFEST STATE_LOG CODE_LOG GIT_SHA"
    manifest = json.loads(pathlib.Path(sys.argv[1]).read_text())
    state = pathlib.Path(sys.argv[2]).read_text()
    codes = pathlib.Path(sys.argv[3]).read_text()
    exports = verify(manifest, state, codes, sys.argv[4])
    for key, value in exports.items():
        assert re.fullmatch(r"[A-Z0-9_]+", key)
        assert re.fullmatch(r"[A-Za-z0-9_-]+", value)
        print(key + "=" + value)


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, KeyError, ValueError, OSError) as exc:
        print("BLOCKED: S09 upgrade candidate verification failed: " + str(exc), file=sys.stderr)
        sys.exit(1)
