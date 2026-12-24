"""App Store signing for one CI run, through the App Store Connect API.

Xcode's automatic signing on a throwaway runner keeps asking Apple for a new
development certificate per machine and then trips over the ones it made
before. This creates what an App Store build needs instead, for this run
only, and removes it afterwards:

  create   make a distribution certificate (new private key, never stored)
           and an App Store profile for the bundle id; write the .p12, the
           profile and their ids under $RUNNER_TEMP/sign
  patch    point the Runner target at that certificate and profile
  cleanup  delete the profile and revoke the certificate made by `create`

Builds already uploaded stay valid after the certificate is revoked: Apple
re-signs App Store builds with its own certificate.
"""

import base64
import datetime
import json
import os
import re
import secrets
import sys
import time
import urllib.error
import urllib.request

BASE = "https://api.appstoreconnect.apple.com/v1"
BUNDLE_ID = "com.el7lm.sangoub"
SIGN_DIR = os.path.join(os.environ.get("RUNNER_TEMP", "/tmp"), "sign")
STATE = os.path.join(SIGN_DIR, "state.json")


def token():
    import jwt

    key_id = os.environ["KEY_ID"].strip()
    issuer = os.environ["ISSUER_ID"].strip()
    with open(os.environ["KEY_PATH"]) as f:
        key = f.read()
    now = int(time.time())
    return jwt.encode(
        {"iss": issuer, "iat": now, "exp": now + 900, "aud": "appstoreconnect-v1"},
        key,
        algorithm="ES256",
        headers={"kid": key_id, "typ": "JWT"},
    )


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        BASE + path,
        data=data,
        method=method,
        headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, {}


def apple_errors(payload):
    return "; ".join(
        f"{e.get('title', '')}: {e.get('detail', '')}" for e in payload.get("errors", [])
    ) or "no details"


def create():
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives.serialization import pkcs12
    from cryptography.x509.oid import NameOID

    os.makedirs(SIGN_DIR, mode=0o700, exist_ok=True)
    state = {}

    status, found = call("GET", f"/bundleIds?filter[identifier]={BUNDLE_ID}")
    if status != 200 or not found.get("data"):
        sys.exit(f"::error::{BUNDLE_ID} is not registered (HTTP {status})")
    bundle_resource = found["data"][0]["id"]

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    csr = (
        x509.CertificateSigningRequestBuilder()
        .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Sangoub CI")]))
        .sign(private_key, hashes.SHA256())
    )
    csr_pem = csr.public_bytes(serialization.Encoding.PEM).decode()

    status, made = call(
        "POST",
        "/certificates",
        {"data": {"type": "certificates", "attributes": {"certificateType": "DISTRIBUTION", "csrContent": csr_pem}}},
    )
    if status != 201:
        detail = apple_errors(made)
        if "maximum" in detail.lower() or "limit" in detail.lower():
            sys.exit(
                "::error::The team already has the most distribution certificates Apple allows. "
                "Revoke an unused one in developer.apple.com > Certificates, then run again. "
                f"Apple said: {detail}"
            )
        sys.exit(f"::error::Apple refused the distribution certificate (HTTP {status}): {detail}")
    cert_id = made["data"]["id"]
    state["certificate_id"] = cert_id
    with open(STATE, "w") as f:
        json.dump(state, f)

    der = base64.b64decode(made["data"]["attributes"]["certificateContent"])
    certificate = x509.load_der_x509_certificate(der)
    sha1 = certificate.fingerprint(hashes.SHA1()).hex().upper()
    password = secrets.token_urlsafe(24)
    p12 = pkcs12.serialize_key_and_certificates(
        b"sangoub-ci",
        private_key,
        certificate,
        None,
        # macOS `security import` only reads the older PKCS#12 encryption.
        serialization.PrivateFormat.PKCS12.encryption_builder()
        .kdf_rounds(50000)
        .key_cert_algorithm(pkcs12.PBES.PBESv1SHA1And3KeyTripleDESCBC)
        .hmac_hash(hashes.SHA1())
        .build(password.encode()),
    )
    p12_path = os.path.join(SIGN_DIR, "dist.p12")
    with open(p12_path, "wb") as f:
        f.write(p12)
    os.chmod(p12_path, 0o600)

    run_id = os.environ.get("GITHUB_RUN_ID", "local")
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d%H%M%S")
    profile_name = f"Sangoub CI {run_id} {stamp}"
    status, profile = call(
        "POST",
        "/profiles",
        {
            "data": {
                "type": "profiles",
                "attributes": {"name": profile_name, "profileType": "IOS_APP_STORE"},
                "relationships": {
                    "bundleId": {"data": {"type": "bundleIds", "id": bundle_resource}},
                    "certificates": {"data": [{"type": "certificates", "id": cert_id}]},
                },
            }
        },
    )
    if status != 201:
        sys.exit(f"::error::Apple refused the App Store profile (HTTP {status}): {apple_errors(profile)}")
    state["profile_id"] = profile["data"]["id"]
    with open(STATE, "w") as f:
        json.dump(state, f)
    uuid = profile["data"]["attributes"]["uuid"]
    with open(os.path.join(SIGN_DIR, "profile.mobileprovision"), "wb") as f:
        f.write(base64.b64decode(profile["data"]["attributes"]["profileContent"]))

    # Values the later steps read. The password goes to the job only, masked.
    print(f"::add-mask::{password}")
    with open(os.environ["GITHUB_ENV"], "a") as env:
        env.write(f"P12_PASSWORD={password}\n")
        env.write(f"SIGN_SHA1={sha1}\n")
        env.write(f"PROFILE_NAME={profile_name}\n")
        env.write(f"PROFILE_UUID={uuid}\n")
    print("Distribution certificate and App Store profile created for this run.")


def patch():
    path = sys.argv[2]
    team = os.environ["TEAM_ID"].strip()
    sha1 = os.environ["SIGN_SHA1"]
    profile_name = os.environ["PROFILE_NAME"]
    with open(path) as f:
        text = f.read()

    block = re.compile(r"buildSettings = \{(.*?)\n\t\t\t\};", re.S)
    changed = 0

    def fix(match):
        nonlocal changed
        body = match.group(1)
        if f"PRODUCT_BUNDLE_IDENTIFIER = {BUNDLE_ID};" not in body:
            return match.group(0)
        body = re.sub(r"\n\t\t\t\t(\"?CODE_SIGN_IDENTITY(\[sdk=iphoneos\*\])?\"?|CODE_SIGN_STYLE|DEVELOPMENT_TEAM|PROVISIONING_PROFILE_SPECIFIER) = [^;]*;", "", body)
        extra = (
            f'\n\t\t\t\tCODE_SIGN_STYLE = Manual;'
            f'\n\t\t\t\tCODE_SIGN_IDENTITY = "{sha1}";'
            f'\n\t\t\t\t"CODE_SIGN_IDENTITY[sdk=iphoneos*]" = "{sha1}";'
            f'\n\t\t\t\tDEVELOPMENT_TEAM = {team};'
            f'\n\t\t\t\tPROVISIONING_PROFILE_SPECIFIER = "{profile_name}";'
        )
        changed += 1
        return "buildSettings = {" + extra + body + "\n\t\t\t};"

    text = block.sub(fix, text)
    if changed == 0:
        sys.exit(f"::error::No build settings for {BUNDLE_ID} found in {path}")
    with open(path, "w") as f:
        f.write(text)
    print(f"Runner target set to manual signing in {changed} configurations.")


def cleanup():
    if not os.path.exists(STATE):
        print("Nothing to remove.")
        return
    with open(STATE) as f:
        state = json.load(f)
    if state.get("profile_id"):
        status, _ = call("DELETE", f"/profiles/{state['profile_id']}")
        print(f"Removed the profile: HTTP {status}")
    if state.get("certificate_id"):
        status, _ = call("DELETE", f"/certificates/{state['certificate_id']}")
        print(f"Revoked the certificate: HTTP {status}")


if __name__ == "__main__":
    {"create": create, "patch": patch, "cleanup": cleanup}[sys.argv[1]]()
