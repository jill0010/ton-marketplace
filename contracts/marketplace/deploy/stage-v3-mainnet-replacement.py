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



# Direct in-place replacement for an unused previous Mainnet Marketplace.
# All six services must first be stopped by the operator; no process is
# restarted by this tool. Existing policies/evidence are never re-authorized.
LEGACY = '0:bd721b32817af861a8943f1067b37baf74163594fe1e074666a7e2181d268cf8'
CONFIG_FILES = [
    Path('/etc/ton-v3-mainnet-settlement/config.json'),
    Path('/etc/ton-v3-mainnet-settlement/order-policy.json'),
    *[Path(f'/etc/ton-v3-mainnet-signer-{i}/{name}')
      for i in range(3) for name in ('worker.json', 'orders.json')],
]
SERVICES = [
    'ton-v3-mainnet-observer.service',
    'ton-v3-mainnet-settlement.service',
    'ton-v3-mainnet-signer-relay.service',
    *[f'ton-v3-mainnet-signer@{i}.service' for i in range(3)],
]


def rebind_unused_legacy(preflight=False):
    import subprocess
    if os.geteuid() != 0:
        raise PermissionError('Root required to replace Mainnet configuration')
    if not preflight:
        for service in SERVICES:
            status = subprocess.run(['systemctl', 'is-active', '--quiet', service], check=False)
            if status.returncode == 0:
                raise RuntimeError('Mainnet service still active; stop first: ' + service)
        for service in SERVICES:
            status = subprocess.run(['systemctl', 'is-enabled', '--quiet', service], check=False)
            if status.returncode == 0:
                raise RuntimeError('Mainnet service is enabled; disable it before rebinding: ' + service)
    inspected = []
    for path in CONFIG_FILES:
        if not path.exists() or path.is_symlink():
            raise RuntimeError('Missing or symlinked prior Mainnet config: ' + str(path))
        st = path.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o007:
            raise PermissionError('Unsafe Mainnet configuration file: ' + str(path))
        if st.st_size > 1048576 or st.st_size < 2:
            raise RuntimeError('Invalid Mainnet config size: ' + str(path))
        obj = json.loads(path.read_text())
        if obj.get('networkGlobalId') != -239 or obj.get('marketplace') != LEGACY:
            raise RuntimeError('Legacy Mainnet identity mismatch: ' + str(path))
        if path.name in ('orders.json', 'order-policy.json'):
            if not isinstance(obj.get('orders'), dict) or obj['orders']:
                raise RuntimeError('Existing Mainnet order policy is not empty: ' + str(path))
            if obj.get('autoIndexedOrders') is True:
                raise RuntimeError('Automatic Mainnet order ingestion policy is enabled')
        if path.name == 'config.json':
            if obj.get('mode') != 'assemble-only' or obj.get('epoch') != 1 or len(obj.get('trustedKeys', [])) != 3:
                raise RuntimeError('Prior settlement mode, epoch or public keys differ from deployment')
        if path.name == 'worker.json':
            if obj.get('mode') != 'mainnet-review-only' or obj.get('epoch') != 1:
                raise RuntimeError('Mainnet signer is not in review-only epoch 1')
        inspected.append((path, st, obj))
    # The live observation state may contain pending purchases or signature
    # approvals even if the operator believes there are no customers.
    for root in (Path('/var/lib/ton-v3-mainnet-settlement'),
                 Path('/var/lib/ton-v3-mainnet-relay')):
        if not root.is_dir() or root.is_symlink():
            raise RuntimeError('Missing or unsafe Mainnet state directory: ' + str(root))
        for folder, dirs, files in os.walk(root, followlinks=False):
            for name in files:
                raise RuntimeError('Persisted Mainnet state exists; manual assessment required: ' +
                                   str(Path(folder) / name))
    if preflight:
        print('S09 unused-legacy preflight passed: empty policies and no persisted order evidence.')
        print('No files, services, keys or transactions were changed.')
        return
    # Only after every preflight passes do we create immutable backups.
    import shutil
    backup = Path('/root/ton-v3-mainnet-pre-replacement-backup')
    backup.mkdir(mode=0o700, exist_ok=False)
    for path, _, _ in inspected:
        target = backup / path.relative_to('/etc')
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        shutil.copy2(path, target, follow_symlinks=False)
    # Never clear trusted public keys or downgrade an already deployed epoch.
    # All changes are identity-only; policy orders remain empty.
    for path, st, obj in inspected:
        obj['marketplace'] = EXPECTED_MARKETPLACE
        payload = (json.dumps(obj, indent=2, sort_keys=True) + '\n').encode('utf8')
        fd, temp = tempfile.mkstemp(prefix='.s09-', dir=path.parent)
        try:
            with os.fdopen(fd, 'wb') as out:
                out.write(payload)
                out.flush()
                os.fsync(out.fileno())
            os.chown(temp, st.st_uid, st.st_gid)
            os.chmod(temp, stat.S_IMODE(st.st_mode))
            os.replace(temp, path)
        finally:
            if os.path.lexists(temp):
                os.unlink(temp)
    print('S09 Mainnet identities rebound to pinned new Marketplace.')
    print('Six services remain disabled; purchase/signing/broadcast still unapproved.')
    print('Backup:', backup)



def verify_rebound():
    """Read-only acceptance of the six existing review-only service identities."""
    import re
    checked = []
    for path in CONFIG_FILES:
        if not path.exists() or path.is_symlink():
            raise RuntimeError('Missing rebound Mainnet configuration: ' + str(path))
        st = path.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o007 or st.st_size < 2 or st.st_size > 1048576:
            raise PermissionError('Unsafe rebound Mainnet file: ' + str(path))
        cfg = json.loads(path.read_text())
        if cfg.get('networkGlobalId') != -239 or cfg.get('marketplace') != EXPECTED_MARKETPLACE:
            raise RuntimeError('Unrebound Mainnet Marketplace in: ' + str(path))
        if cfg.get('epoch') != 1:
            raise RuntimeError('Unexpected deployed verifier epoch in: ' + str(path))
        if path.name in ('orders.json', 'order-policy.json'):
            if cfg.get('orders') != {} or cfg.get('autoIndexedOrders') is True:
                raise RuntimeError('Prior order approvals cannot enter replacement Mainnet')
        if path.name == 'worker.json' and cfg.get('mode') != 'mainnet-review-only':
            raise RuntimeError('Mainnet signer is not review-only: ' + str(path))
        if path.name == 'orders.json' and cfg.get('mode') != 'mainnet-order-review-only':
            raise RuntimeError('Mainnet signer order policy is not review-only')
        checked.append((path, cfg))
    assembly = checked[0][1]
    if assembly.get('mode') != 'assemble-only' or assembly.get('owner') != EXPECTED_OWNER:
        raise RuntimeError('Mainnet settlement must remain assemble-only with pinned owner')
    trusted = assembly.get('trustedKeys')
    if (not isinstance(trusted, list) or len(trusted) != 3 or
            len(set(trusted)) != 3 or
            not all(isinstance(v, str) and re.fullmatch('[0-9a-f]{64}', v) for v in trusted)):
        raise RuntimeError('Mainnet 3/3 verifier public keys invalid')
    keyfile = Path('/etc/ton-v3-mainnet-relay/public-keys.json')
    if not keyfile.is_file() or keyfile.is_symlink() or keyfile.lstat().st_mode & 0o077:
        raise PermissionError('Unsafe mainnet relay public key file')
    if json.loads(keyfile.read_text()) != trusted:
        raise RuntimeError('Relay public keys do not match pinned verifier keys')
    for path, cfg in checked:
        if path.name == 'worker.json' and cfg.get('trustedKeys') != trusted:
            raise RuntimeError('Signer public keys differ from the configured 3/3 quorum')
    envfile = Path('/etc/ton-v3-mainnet-settlement/runtime.env')
    if not envfile.is_file() or envfile.is_symlink() or envfile.lstat().st_mode & 0o007:
        raise PermissionError('Unsafe Mainnet settlement runtime environment')
    for line in envfile.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.split('=', 1)
        if key in ('V3_MAINNET_SETTLEMENT_SUBMIT_APPROVED',
                   'V3_MAINNET_INDEXED_PRODUCER_ENABLED',
                   'V3_MAINNET_RELEASE_APPROVED'):
            if value.strip().strip('"').strip("'") == 'true':
                raise RuntimeError('Mainnet real-funds release flag must remain off: ' + key)
    print('S09 replacement postflight: six identities match deployed Mainnet Marketplace.')
    print('3/3 trusted keys and epoch 1 agree; review-only, no orders, no release flags.')
    print('Read-only check passed; no service, wallet or database changes.')


# Relisting deployment: do not overwrite the December 5 identity manifest or
# silently reinterpret old order policies, tasks, evidence or history cursors.
RELIST_SOURCE = '8e7d70d990792ed08ccf3e5ab812900d097d8b8f'
RELIST_ADDRESSES = {
    'marketplace': 'EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg',
    'escrow': 'EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC',
    'verifier': 'EQDIO-y0M_WIC8khSjazG_6-F3nl8frIdSyduzcZtXk6R3Eh',
    'coordinator': 'EQAbPtigEL6T_VyRjCObc68QxIQVbiSifLczGDCLrN7GH3ze',
    'owner': ADDRESSES['owner'], 'treasury': ADDRESSES['treasury'],
}
RELIST_STAGE = Path('/etc/ton-v3-mainnet-s09-relist')
RELIST_FLAGS = (
    'V3_MAINNET_S09_ACCEPTANCE_PASSED', 'V3_MAINNET_RELEASE_APPROVED',
    'V3_MAINNET_SETTLEMENT_SUBMIT_APPROVED', 'V3_MAINNET_INDEXED_PRODUCER_ENABLED',
    'V3_MAINNET_S09_SINGLE_ORDER_SETTLEMENT_ENABLED',
    'V3_MAINNET_S09_SINGLE_ORDER_SETTLEMENT_READY',
    'V3_MAINNET_S09_SINGLE_ORDER_PURCHASE_ENABLED',
    'V3_MAINNET_S09_REMOTE_BROADCAST_ENABLED',
    'V3_MAINNET_S09_RELIST_RELEASE_READY', 'V3_MAINNET_CUSTOMER_PURCHASE_ENABLED',
    'V3_MAINNET_PER_ORDER_VAULT_SETTLEMENT_READY', 'V3_MAINNET_S09_RELIST_ENABLED',
)
RELIST_STATE = (
    Path('/var/lib/ton-v3-mainnet-observer'),
    Path('/var/lib/ton-v3-mainnet-settlement'),
    Path('/var/lib/ton-v3-mainnet-relay'),
)
RELIST_ETC = (
    Path('/etc/ton-v3-mainnet-observer'),
    Path('/etc/ton-v3-mainnet-settlement'),
    Path('/etc/ton-v3-mainnet-relay'),
    *[Path(f'/etc/ton-v3-mainnet-signer-{i}') for i in range(3)],
)


def relist_stage():
    """Prepare public identities only; do not read, copy or modify private keys."""
    if os.geteuid() != 0:
        raise PermissionError('Root required for isolated relist staging')
    identities = {role: parse_mainnet_address(addr) for role, addr in RELIST_ADDRESSES.items()}
    if identities['marketplace'] != '0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5':
        raise RuntimeError('Relist candidate identity mismatch')
    document = {
        'schema': 's09-used-marketplace-relist-stage-1',
        'networkGlobalId': -239, 'sourceCommit': RELIST_SOURCE,
        'previousMarketplace': EXPECTED_MARKETPLACE,
        'identities': identities, 'friendlyAddresses': RELIST_ADDRESSES,
        'orderPolicies': {}, 'mode': 'assemble-only',
        'releaseFlags': {key: False for key in RELIST_FLAGS},
    }
    RELIST_STAGE.mkdir(mode=0o700, exist_ok=True)
    st = RELIST_STAGE.lstat()
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != 0 or st.st_mode & 0o077:
        raise PermissionError('Unsafe relist stage directory')
    dest = RELIST_STAGE / 'candidate.json'
    payload = (json.dumps(document, indent=2, sort_keys=True) + '\n').encode()
    if dest.exists() or dest.is_symlink():
        ds = dest.lstat()
        if not stat.S_ISREG(ds.st_mode) or ds.st_uid != 0 or ds.st_mode & 0o077 or dest.read_bytes() != payload:
            raise RuntimeError('Existing candidate differs; do not overwrite')
    else:
        with dest.open('xb') as f:
            os.fchmod(f.fileno(), 0o600)
            f.write(payload)
    print('New deployment identities staged:', dest)
    print('Old services, order policies, cursors, evidence and secrets unchanged.')
    return document


def prepare_used_relist():
    """Create an inert, separate config set. Never activate or discard old obligations."""
    import re
    doc = relist_stage()
    keys = None
    prepared = []
    for path in CONFIG_FILES:
        st = path.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o007 or st.st_size > 1048576:
            raise PermissionError('Unsafe old identity file: ' + str(path))
        obj = json.loads(path.read_text())
        if obj.get('networkGlobalId') != -239 or obj.get('marketplace') != EXPECTED_MARKETPLACE or obj.get('epoch') != 1:
            raise RuntimeError('Unexpected old deployment identity: ' + str(path))
        if path.name == 'config.json':
            keys = obj.get('trustedKeys')
            if (obj.get('mode') != 'assemble-only' or obj.get('owner') != EXPECTED_OWNER
                or not isinstance(keys, list) or len(keys) != 3 or len(set(keys)) != 3
                or not all(isinstance(k, str) and re.fullmatch('[0-9a-f]{64}', k) for k in keys)):
                raise RuntimeError('Unexpected old settlement public policy')
        if path.name == 'worker.json' and (obj.get('trustedKeys') != keys or obj.get('mode') != 'mainnet-review-only'):
            raise RuntimeError('Signer identity differs from quorum')
        if path.name in ('orders.json', 'order-policy.json'):
            if not isinstance(obj.get('orders'), dict):
                raise RuntimeError('Unexpected order policy')
            obj['orders'] = {}
            obj['autoIndexedOrders'] = False
        obj['marketplace'] = doc['identities']['marketplace']
        prepared.append((path, obj))
    public_keys = Path('/etc/ton-v3-mainnet-relay/public-keys.json')
    st = public_keys.lstat()
    if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o077 or json.loads(public_keys.read_text()) != keys:
        raise RuntimeError('Relay public keys differ from settlement policy')
    # Only public config and blank policies, never environment files or seeds.
    for path, obj in prepared:
        dest = RELIST_STAGE / path.relative_to('/etc')
        dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not stat.S_ISDIR(dest.parent.lstat().st_mode) or dest.parent.lstat().st_mode & 0o077:
            raise PermissionError('Unsafe prepared policy directory')
        payload = (json.dumps(obj, indent=2, sort_keys=True) + '\n').encode()
        if dest.exists() or dest.is_symlink():
            ds = dest.lstat()
            if not stat.S_ISREG(ds.st_mode) or ds.st_uid != 0 or ds.st_mode & 0o077 or dest.read_bytes() != payload:
                raise RuntimeError('Prepared policy differs; refuse overwrite')
        else:
            with dest.open('xb') as f:
                os.fchmod(f.fileno(), 0o600)
                f.write(payload)
    print('Prepared eight separate identity/policy files with empty order maps.')
    print('New config is inert. No live state, policies, services or secrets changed.')



def switch_used_relist_offline():
    """Archive a stopped used deployment; install empty replacement state, no start."""
    import re
    import shutil
    import subprocess
    if os.geteuid() != 0:
        raise PermissionError('Root required for stopped-service migration')
    for service in SERVICES:
        for command in ('is-active', 'is-enabled'):
            if subprocess.run(['systemctl', command, '--quiet', service], check=False).returncode == 0:
                raise RuntimeError('Stop and disable the old service first: ' + service)
        active = subprocess.check_output(['systemctl', 'show', '-p', 'ActiveState', '--value', service], text=True).strip()
        if active not in ('inactive', 'failed'):
            raise RuntimeError('Service has not stopped: ' + service)
    if not sys.stdin.isatty() or input('Confirm old obligations reviewed; type ARCHIVE OLD S09 ORDER STATE: ') != 'ARCHIVE OLD S09 ORDER STATE':
        raise RuntimeError('Migration not approved; no live files changed')
    prepare_used_relist()
    new_id = {k: parse_mainnet_address(v) for k, v in RELIST_ADDRESSES.items()}
    old_id = {k: parse_mainnet_address(v) for k, v in ADDRESSES.items()}
    archive = Path('/var/lib/ton-v3-mainnet-s09-order-history-20261205')
    backup = RELIST_STAGE / 'previous-config'
    if archive.exists() or archive.is_symlink() or backup.exists() or backup.is_symlink():
        raise RuntimeError('Migration archive already exists; inspect rather than replay')
    flags = set(RELIST_FLAGS) | {
        'V3_MAINNET_S09_SINGLE_ORDER_SIGNING_APPROVED',
        'V3_MAINNET_SIGNER_SIGNING_APPROVED',
        'V3_MAINNET_PAYMENT_FINALITY_ENABLED',
        'V3_MAINNET_NATIVE_EVIDENCE_ENABLED',
        'V3_MAINNET_LISTING_ENABLED',
    }
    # Do not copy private seeds or token files. Only the original JSON and
    # runtime environment files being changed need rollback copies.
    planned = []
    for path in CONFIG_FILES:
        st = path.lstat()
        prepared = RELIST_STAGE / path.relative_to('/etc')
        obj = json.loads(prepared.read_text())
        if obj.get('marketplace') != new_id['marketplace'] or obj.get('epoch') != 1:
            raise RuntimeError('Prepared identity mismatch')
        if path.name in ('orders.json', 'order-policy.json'):
            if obj.get('orders') != {} or obj.get('autoIndexedOrders') is not False:
                raise RuntimeError('Nonempty replacement order policy')
        payload = (json.dumps(obj, indent=2, sort_keys=True) + '\n').encode()
        planned.append((path, st, payload))
    for directory in RELIST_ETC:
        path = directory / 'runtime.env'
        st = path.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o007 or st.st_size > 1048576:
            raise PermissionError('Unsafe runtime environment: ' + str(path))
        out = []
        seen = set()
        for line in path.read_text().splitlines():
            if not line.strip() or line.lstrip().startswith('#'):
                out.append(line)
                continue
            key, sep, value = line.partition('=')
            if not sep or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', key) or key in seen:
                raise RuntimeError('Ambiguous runtime assignment in ' + str(path))
            seen.add(key)
            if key in flags:
                out.append(key + '=false')
                continue
            if key in ('V3_MAINNET_VAULT_FUNDING_SOURCE', 'V3_MAINNET_VAULT_VERIFIER'):
                role = 'coordinator' if key.endswith('FUNDING_SOURCE') else 'verifier'
                if value.strip(' \'"') not in (old_id[role], ADDRESSES[role], new_id[role], RELIST_ADDRESSES[role]):
                    raise RuntimeError('Unexpected previous Vault role: ' + key)
                out.append(key + '=' + new_id[role])
                continue
            if key == 'V3_MAINNET_PAYMENT_FINALITY_PROOF_DIRECTORY':
                out.append(key + '=/var/lib/ton-v3-mainnet-observer/payment-finality')
                continue
            # A legacy identity embedded anywhere else requires explicit review.
            if any(old_id[k] in value or ADDRESSES[k] in value for k in ('marketplace', 'escrow', 'verifier', 'coordinator')):
                raise RuntimeError('Unmapped prior deployment setting: ' + key)
            out.append(line)
        for key in sorted(flags & seen):
            if key + '=false' not in out:
                raise RuntimeError('Release flag not disabled: ' + key)
        planned.append((path, st, ('\n'.join(out) + '\n').encode()))
    # Preserve every old file without copying it into the replacement's state.
    # Recreate empty directories with the original access controls.
    state_layouts = []
    for root in RELIST_STATE:
        st = root.lstat()
        if not stat.S_ISDIR(st.st_mode) or st.st_dev != archive.parent.stat().st_dev:
            raise RuntimeError('State must be a real directory on the archive filesystem: ' + str(root))
        layout = [(Path('.'), st)]
        for folder, dirs, files in os.walk(root, followlinks=False):
            for name in dirs:
                p = Path(folder) / name
                ds = p.lstat()
                if not stat.S_ISDIR(ds.st_mode) or ds.st_dev != st.st_dev:
                    raise RuntimeError('Unsafe nested state directory: ' + str(p))
                layout.append((p.relative_to(root), ds))
        state_layouts.append((root, layout))
    archive.mkdir(mode=0o700, exist_ok=False)
    backup.mkdir(mode=0o700, exist_ok=False)
    for path, _, _ in planned:
        dest = backup / path.relative_to('/etc')
        dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        shutil.copy2(path, dest, follow_symlinks=False)
    def replace(path, payload, st):
        fd, name = tempfile.mkstemp(prefix='.s09-relist-', dir=path.parent)
        try:
            with os.fdopen(fd, 'wb') as f:
                f.write(payload)
                f.flush()
                os.fsync(f.fileno())
            os.chown(name, st.st_uid, st.st_gid)
            os.chmod(name, stat.S_IMODE(st.st_mode))
            os.replace(name, path)
        finally:
            if os.path.lexists(name):
                os.unlink(name)
    moved = []
    changed = []
    try:
        for root, layout in state_layouts:
            dest = archive / root.name
            os.rename(root, dest)
            moved.append((root, dest))
            for relative, st in layout:
                target = root / relative
                target.mkdir(mode=0o700)
                os.chown(target, st.st_uid, st.st_gid)
                os.chmod(target, stat.S_IMODE(st.st_mode))
        for path, st, payload in planned:
            replace(path, payload, st)
            changed.append((path, st))
        # New observer proof input is deliberately empty; owner matches service.
        root = RELIST_STATE[0]
        proof = root / 'payment-finality'
        if not proof.exists():
            proof.mkdir(mode=0o700)
            os.chown(proof, root.stat().st_uid, root.stat().st_gid)
        for path, _, payload in planned:
            if path.read_bytes() != payload:
                raise RuntimeError('Installed file differs: ' + str(path))
        (backup / 'migration-complete').touch(mode=0o600, exist_ok=False)
    except BaseException:
        # Services are stopped; restore changed files and the old state roots.
        for path, st in reversed(changed):
            replace(path, (backup / path.relative_to('/etc')).read_bytes(), st)
        for root, dest in reversed(moved):
            if root.exists():
                # Only directories created above are expected here. Never erase files.
                for folder, dirs, files in os.walk(root, topdown=False):
                    if files:
                        raise RuntimeError('Unexpected new state; manual recovery required: ' + str(root))
                    Path(folder).rmdir()
            os.rename(dest, root)
        raise
    print('S09 used Marketplace state archived:', archive)
    print('Original configurations retained:', backup)
    print('Replacement policies and empty runtime directories installed.')
    print('All six services remain stopped and disabled; no signing, broadcast or database change.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--check-only', action='store_true', help='validate pinned identities, no writes')
    action.add_argument('--stage', action='store_true', help='write isolated inactive config, requires root')
    action.add_argument('--replace-unused-legacy', action='store_true', help='rebind stopped, empty Mainnet services after backup')
    action.add_argument('--preflight-unused-legacy', action='store_true', help='check old service state without stopping or writing')
    action.add_argument('--verify-rebound', action='store_true', help='read-only postflight for six rebound Mainnet services')
    action.add_argument('--prepare-used-relist', action='store_true', help='prepare separate inert relisting identities and blank order policies')
    action.add_argument('--switch-used-relist-offline', action='store_true', help='archive stopped old state and install inert replacement configs')
    args = parser.parse_args()
    if args.switch_used_relist_offline:
        switch_used_relist_offline()
        return
    if args.prepare_used_relist:
        prepare_used_relist()
        return
    document = candidate()
    print('S09 pinned Mainnet Marketplace:', document['identities']['marketplace'])
    print('S09 candidate signing and checkout flags: all disabled')
    if args.verify_rebound:
        verify_rebound()
    elif args.replace_unused_legacy:
        rebind_unused_legacy()
    elif args.preflight_unused_legacy:
        rebind_unused_legacy(preflight=True)
    elif args.stage:
        stage(document)
    else:
        print('Read-only stage validation passed; no files or services changed')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, RuntimeError) as exc:
        print('BLOCKED:', str(exc), file=sys.stderr)
        sys.exit(1)
