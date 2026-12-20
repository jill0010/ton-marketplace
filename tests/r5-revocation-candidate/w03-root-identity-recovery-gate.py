"""Pure owner-local review predicates for one *future* new Staging Auth identity.

No filesystem, SQL, connection, account creation, credentials, or authorization.
Callers must independently authenticate encrypted artifacts and bind their exact
target/candidate/attempt; boolean reviews summarize evidence, not self-attestation
by this module. Do not feed actual private snapshots into CI or change these
predicates to recover/modify native Auth data. Output fixed statuses only.
"""
import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from uuid import UUID

HOLD = "HOLD"
PRE_REVIEW = "PRECREATION_EVIDENCE_REVIEW_ONLY"
POST_REVIEW = "EXACT_ONE_APPEND_REVIEW_ONLY"
MAX_AGE = timedelta(hours=24)
MAX_WINDOW = timedelta(minutes=30)
SCOPE = "w03-root-identity-minimum-v1"
FIELDS = {
    "users": frozenset(("id", "role", "is_sso_user", "is_anonymous", "created_at",
                         "updated_at", "last_sign_in_at")),
    "identities": frozenset(("id", "user_id", "provider", "created_at", "updated_at",
                              "last_sign_in_at")),
    "sessions": frozenset(("id", "user_id", "created_at", "updated_at", "not_after")),
}
REVIEW_FLAGS = frozenset((
    "owner_backup_and_passphrase_available", "owner_no_other_change",
    "quiet_window_confirmed", "private_target_verified", "protected_catalog_match",
    "ordinary_subject_verified", "fresh_encrypted_capture_authenticated",
    "same_ciphertext_verified", "isolated_restore_verified", "minimum_projection_verified",
    "limited_append_recovery_path_reviewed", "no_auth_full_restore_claim",
))
POST_FLAGS = frozenset(("protected_catalog_match", "owner_no_other_change",
    "no_login_or_invitation", "new_identity_standard_metadata_reviewed",
    "no_root_member_or_wallet_binding", "private_new_subject_verified"))


def require(ok):
    if not ok:
        raise ValueError("invalid scoped evidence")


def moment(value):
    require(type(value) is str and re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)", value))
    v = datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(v.tzinfo == timezone.utc)
    return v


def subject(value):
    require(type(value) is str and str(UUID(value)) == value and UUID(value).int != 0)
    return value


def hexid(value, n):
    require(type(value) is str and re.fullmatch(f"[0-9a-f]{{{n}}}", value) and int(value, 16) != 0)
    return value


def all_exact_flags(data, names):
    return type(data) is dict and set(data) == names and all(data[k] is True for k in names)


def normalize(snapshot, target, candidate, attempt):
    """Strict minimal projection. Reject extra/credential fields, duplicate or orphan rows."""
    require(type(snapshot) is dict and set(snapshot) == {"scope", "target", "candidate", "attempt",
            "captured_at", *FIELDS})
    require(snapshot["scope"] == SCOPE and snapshot["target"] == hexid(target, 64)
            and snapshot["candidate"] == hexid(candidate, 40)
            and snapshot["attempt"] == hexid(attempt, 64))
    captured = moment(snapshot["captured_at"])
    data = {}
    for kind, fields in FIELDS.items():
        require(type(snapshot[kind]) is list)
        rows = {}
        for row in snapshot[kind]:
            require(type(row) is dict and set(row) == fields)
            sid = subject(row["id"])
            require(sid not in rows)
            entry = dict(row)
            if kind == "users":
                require(type(row["is_sso_user"]) is bool and type(row["is_anonymous"]) is bool)
                require(type(row["role"]) is str and re.fullmatch(r"[a-z_][a-z_0-9]{0,62}", row["role"]))
            else:
                subject(row["user_id"])
                if kind == "identities":
                    require(type(row["provider"]) is str and re.fullmatch(r"[a-z_0-9-]{1,64}", row["provider"]))
            for name in fields & {"created_at", "updated_at", "last_sign_in_at", "not_after"}:
                stamp = row[name]
                if name in {"last_sign_in_at", "not_after", "updated_at"} and stamp is None:
                    continue
                entry[name] = moment(stamp).isoformat()
                if name != "not_after":
                    require(moment(stamp) <= captured)
            if entry["updated_at"] is not None:
                require(moment(entry["updated_at"]) >= moment(entry["created_at"]))
            rows[sid] = entry
        data[kind] = rows
    require(all(row["user_id"] in data["users"] for kind in ("identities", "sessions") for row in data[kind].values()))
    return captured, data


def snapshot_digest(snapshot, target, candidate, attempt):
    """Private artifact linkage only; never publish the resulting digest."""
    captured, data = normalize(snapshot, target, candidate, attempt)
    payload = {"scope": SCOPE, "target": target, "candidate": candidate, "attempt": attempt,
               "captured_at": captured.isoformat(), **data}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def precreation(snapshot, receipt, *, target, candidate, attempt, ordinary, not_before, now):
    """The old receipt cannot satisfy this new scoped shape or time-bound capture."""
    try:
        captured, data = normalize(snapshot, target, candidate, attempt)
        now, floor = moment(now), moment(not_before)
        require(floor < captured <= now and now - captured < MAX_AGE)
        require(subject(ordinary) in data["users"] and data["users"][ordinary]["role"] == "authenticated")
        require(type(receipt) is dict and set(receipt) == {"scope", "target", "candidate", "attempt",
                "snapshot_digest", "restored_digest", "capture_ciphertext", "restore_ciphertext",
                "restored_at", "reviews"})
        require(receipt["scope"] == SCOPE and receipt["target"] == target
                and receipt["candidate"] == candidate and receipt["attempt"] == attempt)
        digest = snapshot_digest(snapshot, target, candidate, attempt)
        require(receipt["snapshot_digest"] == digest == receipt["restored_digest"])
        require(hexid(receipt["capture_ciphertext"], 64) == hexid(receipt["restore_ciphertext"], 64))
        require(captured <= moment(receipt["restored_at"]) <= now)
        require(all_exact_flags(receipt["reviews"], REVIEW_FLAGS))
        return PRE_REVIEW
    except (ValueError, TypeError, KeyError, OverflowError):
        return HOLD


def postcreation(before, after, receipt, *, target, candidate, attempt, ordinary,
                 new_subject, excluded_source_subject, not_before, start, deadline, now, reviews):
    """Exact append evidence, not a grant, deletion, restore or proof of all Auth state."""
    try:
        start_dt, end_dt, now_dt = moment(start), moment(deadline), moment(now)
        require(start_dt < end_dt and end_dt - start_dt <= MAX_WINDOW and start_dt <= now_dt <= end_dt)
        require(precreation(before, receipt, target=target, candidate=candidate, attempt=attempt,
                            ordinary=ordinary, not_before=not_before, now=start) == PRE_REVIEW)
        pre_time, pre = normalize(before, target, candidate, attempt)
        post_time, post = normalize(after, target, candidate, attempt)
        require(pre_time <= start_dt <= post_time <= now_dt and post_time - pre_time < MAX_AGE)
        new = subject(new_subject)
        require(new != subject(ordinary) and new != subject(excluded_source_subject))
        require(all_exact_flags(reviews, POST_FLAGS))
        for kind in FIELDS:
            require(all(sid in post[kind] and row == post[kind][sid] for sid, row in pre[kind].items()))
        require(set(post["users"]) - set(pre["users"]) == {new})
        user = post["users"][new]
        require(user["role"] == "authenticated" and user["is_sso_user"] is False and user["is_anonymous"] is False
                and user["last_sign_in_at"] is None and start_dt <= moment(user["created_at"]) <= post_time)
        ids = set(post["identities"]) - set(pre["identities"])
        require(len(ids) == 1 and set(post["sessions"]) == set(pre["sessions"]))
        identity = post["identities"][next(iter(ids))]
        # GoTrue can initialize identity.last_sign_in_at during creation even
        # without a login. It must be absent or lie inside this exact window;
        # the user login marker, no new session and reviewed owner evidence
        # are separate predicates. Never infer no login from this field alone.
        require(identity["user_id"] == new and identity["provider"] == "email"
                and start_dt <= moment(identity["created_at"]) <= post_time
                and (identity["last_sign_in_at"] is None
                     or start_dt <= moment(identity["last_sign_in_at"]) <= post_time))
        return POST_REVIEW
    except (ValueError, TypeError, KeyError, OverflowError):
        return HOLD
