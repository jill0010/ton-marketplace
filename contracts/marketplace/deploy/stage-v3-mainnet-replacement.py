#!/usr/bin/env python3
"""S09: prepare an isolated, inert replacement-Mainnet identity manifest.

Never alter the running legacy observer, settlement, relay, signers or Supabase.
This deliberately cannot authorize signing, broadcast, listing or checkout.
"""
import argparse
import base64
import binascii
import json
import os
from pathlib import Path
import stat
import sys
import tempfile

STAGE_DIRECTORY = Path('/etc/ton-v3-mainnet-s09-replacement')
SOURCE_COMMIT = '4327e1a8228c17cf5da55743b48122a8158e442b'
ADDRESSES = {
    'marketplace': 'EQCHjJeq3pV4awBXTx7eo7NxZktxybT4Gz3UkDI37Ta-QL-v',
    'escrow': 'EQCH1C23MbPRF4rWq5UG2ZoJsIBVF_fs4ULil_SxRcLPUgJx',
    'verifier': 'EQAU97H2T41G3ArAk2riKfTr_JkLEaj0WIjyjpOgowmaI3IK',
    'coordinator': 'EQDgXxyXS4Rlr4NEaRWAT-RjSEq0ltXreXtEreR7Z7s4oSGs',
    'owner': 'EQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVA0C7',
    'treasury': 'EQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD1-YH',
}
EXPECTED_MARKETPLACE = '0:878c97aade95786b00574f1edea3b371664b71c9b4f81b3dd4903237ed36be40'
EXPECTED_OWNER = '0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503'


def parse_mainnet_address(address):
    if not isinstance(address, str) or len(address) != 48:
        raise ValueError('Invalid friendly address length')
    try:
        decoded = base64.b64decode(address.translate(str.maketrans('-_', '+/')), validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError('Invalid friendly address alphabet') from exc
    if len(decoded) != 36 or decoded[0] not in (0x11, 0x51) or decoded[1] != 0:
        raise ValueError('A non-test-only workchain-0 Mainnet address is required')
    if binascii.crc_hqx(decoded[:34], 0) != int.from_bytes(decoded[34:], 'big'):
        raise ValueError('Mainnet address CRC16 mismatch')
    return '0:' + decoded[2:34].hex()


def candidate():
    identities = {role: parse_mainnet_address(addr) for role, addr in ADDRESSES.items()}
    if len(set(identities.values())) != len(identities):
        raise ValueError('Duplicate Mainnet contract/wallet identity')
    if identities['marketplace'] != EXPECTED_MARKETPLACE or identities['owner'] != EXPECTED_OWNER:
        raise ValueError('S09 deployed candidate does not match pinned identities')
    return {
        'schema': 's09-isolated-replacement-stage-1',
        'networkGlobalId': -239,
        'sourceCommit': SOURCE_COMMIT,
        'identities': identities,
        'friendlyAddresses': ADDRESSES,
        # Stage only; NEVER import or reinterpret old order policies or seeds.
        'mode': 'assemble-only',
        'epoch': 0,
        'trustedKeys': [],
        'orderPolicies': {},
        'collectionAllowlistReady': False,
        'postflightAccepted': False,
        'mainnetSigningEnabled': False,
        'mainnetBroadcastEnabled': False,
        'customerPurchaseEnabled': False,
    }


def stage(document):
    if os.geteuid() != 0:
        raise PermissionError('Root required for isolated S09 staging')
    try:
        STAGE_DIRECTORY.mkdir(mode=0o700)
    except FileExistsError:
        pass
    directory = STAGE_DIRECTORY.lstat()
    if not stat.S_ISDIR(directory.st_mode) or directory.st_uid != 0 or directory.st_mode & 0o077:
        raise PermissionError('Unsafe S09 staging directory; refuse to follow symlinks')
    destination = STAGE_DIRECTORY / 'candidate.json'
    payload = (json.dumps(document, indent=2, sort_keys=True) + '\n').encode('utf-8')
    if destination.exists() or destination.is_symlink():
        metadata = destination.lstat()
        if (not stat.S_ISREG(metadata.st_mode) or metadata.st_uid != 0
                or metadata.st_mode & 0o077):
            raise PermissionError('Unsafe existing S09 candidate file')
        if destination.read_bytes() != payload:
            raise RuntimeError('Existing isolated S09 candidate differs; refusing overwrite')
        print('S09 replacement candidate already staged, identical; unchanged')
        return
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=STAGE_DIRECTORY, prefix='.candidate-',
                                         delete=False) as f:
            temporary = Path(f.name)
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        # Hard-link creation is atomic and fails rather than overwriting any
        # existing candidate file, even if a concurrent process created it.
        os.link(temporary, destination, follow_symlinks=False)
        print('S09 replacement identity staged (no services changed):', destination)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--check-only', action='store_true', help='validate pinned identities, no writes')
    action.add_argument('--stage', action='store_true', help='write isolated inactive config, requires root')
    args = parser.parse_args()
    document = candidate()
    print('S09 pinned Mainnet Marketplace:', document['identities']['marketplace'])
    print('S09 candidate signing and checkout flags: all disabled')
    if args.stage:
        stage(document)
    else:
        print('Read-only stage validation passed; no files or services changed')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, RuntimeError) as exc:
        print('BLOCKED:', str(exc), file=sys.stderr)
        sys.exit(1)
