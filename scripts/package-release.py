#!/usr/bin/env python3
"""Package TunHub Config Studio release artifacts into a v2 bundle and hub index."""

import argparse
import base64
import hashlib
import json
import os
import re
import subprocess
import tarfile
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

REPO_URL = "https://github.com/CyberCat2033/tunhub-config-studio"
PAGES_URL = "https://cybercat2033.github.io/tunhub-config-studio"
PLUGIN_ID = "tunhub-config-studio"
SIGNING_PREFIX = b"tunhub-plugin-v2\x00"
ED25519_SPKI_PREFIX = bytes.fromhex("302a300506032b6570032100")

DESCRIPTION = {
    "en": "Visual base.yml traffic-lane editor, route tracer, animated explainers, and Mihomo/Concord THV1 validator.",
    "ru": "Визуальный редактор base.yml, трассировщик доменов, анимированные объяснения и проверка Mihomo/Concord THV1.",
}

NAME = {
    "en": "TunHub Config Studio",
    "ru": "TunHub Config Studio",
}

CAPABILITIES = ["base_template_editor"]
SCOPES = [
    "base_template.read",
    "base_template.propose",
    "proxy_descriptors.names_only",
    "ui.local_loopback",
]
PLATFORMS = ["linux-x64"]
LAUNCH_ARGS = ["--tunhub-session", "{sessionDir}"]

# Standalone signed protocol pack repositories listed on plugins.html.
STATIC_HUB_PLUGINS: List[Dict[str, Any]] = [
    {
        "id": "hysteria2",
        "pluginKind": "protocol_pack",
        "version": "1.1.0",
        "name": {"en": "Hysteria2 Protocol Driver", "ru": "Драйвер протокола Hysteria2"},
        "description": {
            "en": "Adds Hysteria2 (QUIC + optional Salamander obfuscation) to TunHub.",
            "ru": "Добавляет Hysteria2 (QUIC + обфускация Salamander) в TunHub.",
        },
        "bundleUrl": "https://github.com/CyberCat2033/tunhub-plugin-hysteria2/releases/download/v1.1.0/bundle.json",
        "repository": "https://github.com/CyberCat2033/tunhub-plugin-hysteria2",
    },
    {
        "id": "tuic",
        "pluginKind": "protocol_pack",
        "version": "1.0.0",
        "name": {"en": "TUIC v5 Protocol Driver", "ru": "Драйвер протокола TUIC v5"},
        "description": {
            "en": "Adds TUIC v5 (QUIC with BBR/Cubic/NewReno & native/QUIC UDP relay) to TunHub.",
            "ru": "Добавляет TUIC v5 (QUIC с BBR/Cubic/NewReno и UDP relay) в TunHub.",
        },
        "bundleUrl": "https://github.com/CyberCat2033/tunhub-plugin-tuic/releases/download/v1.0.0/bundle.json",
        "repository": "https://github.com/CyberCat2033/tunhub-plugin-tuic",
    },
]


def canonical_json(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def sha256_file(path: Path) -> Tuple[str, int]:
    h = hashlib.sha256()
    size = 0
    with path.open("rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
            size += len(chunk)
    return h.hexdigest(), size


def normalize_version(tag: str) -> str:
    version = tag.lstrip("v")
    if not re.match(r"^[0-9]+(?:\.[0-9]+){0,3}(?:[-+][A-Za-z0-9.-]+)?$", version):
        raise ValueError(f"invalid version tag: {tag!r}")
    return version


def sign_with_openssl(payload_bytes: bytes, key_pem: str, key_id: str) -> Tuple[Dict[str, str], str]:
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        key_path = tmp / "key.pem"
        msg_path = tmp / "msg.bin"
        sig_path = tmp / "sig.bin"
        pub_path = tmp / "pub.der"

        fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(key_pem.strip() + "\n")

        subprocess.run(
            ["openssl", "pkey", "-in", str(key_path), "-pubout", "-outform", "DER", "-out", str(pub_path)],
            check=True,
        )
        spki_der = pub_path.read_bytes()
        if not spki_der.startswith(ED25519_SPKI_PREFIX) or len(spki_der) != len(ED25519_SPKI_PREFIX) + 32:
            raise ValueError("signing key must be an Ed25519 PKCS#8 PEM private key")
        pub_raw = spki_der[len(ED25519_SPKI_PREFIX):]

        msg_path.write_bytes(SIGNING_PREFIX + payload_bytes)
        subprocess.run(
            ["openssl", "pkeyutl", "-sign", "-inkey", str(key_path), "-rawin", "-in", str(msg_path), "-out", str(sig_path)],
            check=True,
        )
        sig_raw = sig_path.read_bytes()
        if len(sig_raw) != 64:
            raise ValueError(f"unexpected Ed25519 signature length: {len(sig_raw)}")

        # Verify our own signature before writing artifacts.
        subprocess.run(
            ["openssl", "pkeyutl", "-verify", "-pubin", "-keyform", "DER", "-inkey", str(pub_path), "-rawin", "-in", str(msg_path), "-sigfile", str(sig_path)],
            check=True,
        )

    fingerprint = hashlib.sha256(pub_raw).hexdigest()
    return {
        "alg": "ed25519",
        "keyId": key_id,
        "pubKey": b64url(pub_raw),
        "sig": b64url(sig_raw),
    }, fingerprint


def build_archive(binary: Path, archive_path: Path) -> None:
    with tarfile.open(archive_path, "w:gz") as tf:
        info = tf.gettarinfo(str(binary), arcname=PLUGIN_ID)
        info.uid = 0
        info.gid = 0
        info.uname = ""
        info.gname = ""
        info.mode = 0o755
        with binary.open("rb") as f:
            tf.addfile(info, f)


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--tag", required=True, help="Release tag, e.g. v0.2.0")
    p.add_argument("--binary", required=True, type=Path, help="Path to built tunhub-config-studio binary")
    p.add_argument("--out-dir", required=True, type=Path, help="Directory for release assets")
    p.add_argument("--index-out", type=Path, help="Optional path to write plugins-index.json")
    p.add_argument("--release-seq", type=int, default=1, help="Monotonic release sequence (>= 1)")
    p.add_argument("--key-id", default="cybercat-studio-v1", help="Ed25519 key ID")
    p.add_argument("--key-file", type=Path, help="Optional PKCS#8 PEM private key path (or use TUNHUB_PLUGIN_SIGNING_KEY)")
    p.add_argument("--repo-url", default=REPO_URL, help="Repository URL")
    p.add_argument("--repository", help="Optional repository URL to embed in bundle.json payload")
    p.add_argument("--pages-url", default=PAGES_URL, help="GitHub Pages base URL")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    version = normalize_version(args.tag)
    if args.release_seq < 1:
        raise ValueError("--release-seq must be >= 1")
    if not args.binary.is_file():
        raise FileNotFoundError(f"binary not found: {args.binary}")

    args.out_dir.mkdir(parents=True, exist_ok=True)
    archive_name = f"{PLUGIN_ID}-{args.tag}-linux-x64.tar.gz"
    archive_path = args.out_dir / archive_name
    bundle_name = f"{PLUGIN_ID}.bundle.json"
    bundle_path = args.out_dir / bundle_name

    bin_sha, _ = sha256_file(args.binary)
    build_archive(args.binary, archive_path)
    archive_sha, archive_size = sha256_file(archive_path)

    archive_url = f"{args.repo_url.rstrip('/')}/releases/download/{args.tag}/{archive_name}"
    bundle_url = f"{args.repo_url.rstrip('/')}/releases/download/{args.tag}/{bundle_name}"

    payload: Dict[str, Any] = {
        "artifacts": {
            "archive": {
                "sha256": archive_sha,
                "size": archive_size,
                "url": archive_url,
            }
        },
        "capabilities": CAPABILITIES,
        "description": DESCRIPTION,
        "executable": {
            "expectedSha256": bin_sha,
            "path": f"./{PLUGIN_ID}",
        },
        "id": PLUGIN_ID,
        "launchArgs": LAUNCH_ARGS,
        "name": NAME,
        "platforms": PLATFORMS,
        "pluginKind": "desktop_companion",
        "releaseSeq": args.release_seq,
        "scopes": SCOPES,
        "version": version,
    }
    if args.repository:
        payload["repository"] = args.repository.rstrip("/")
    payload_bytes = canonical_json(payload)

    envelope: Dict[str, Any] = {
        "format": "tunhub-plugin-bundle",
        "payload": b64url(payload_bytes),
        "schemaVersion": 2,
    }

    key_pem: Optional[str] = None
    if args.key_file is not None:
        key_pem = args.key_file.read_text(encoding="utf-8")
    elif os.environ.get("TUNHUB_PLUGIN_SIGNING_KEY", "").strip():
        key_pem = os.environ["TUNHUB_PLUGIN_SIGNING_KEY"]

    fingerprint: Optional[str] = None
    if key_pem:
        sig_obj, fingerprint = sign_with_openssl(payload_bytes, key_pem, args.key_id)
        envelope["signatures"] = [sig_obj]
        print(f"Signed bundle with keyId={args.key_id} sha256={fingerprint}")
    else:
        print("No signing key provided; wrote unsigned v2 bundle.")

    bundle_path.write_bytes(canonical_json(envelope) + b"\n")
    bundle_sha, _ = sha256_file(bundle_path)

    sums_path = args.out_dir / "SHA256SUMS"
    sums_lines = [
        f"{archive_sha}  {archive_name}",
        f"{bundle_sha}  {bundle_name}",
    ]
    sums_path.write_text("\n".join(sums_lines) + "\n", encoding="utf-8")

    if args.index_out is not None:
        args.index_out.parent.mkdir(parents=True, exist_ok=True)
        studio_entry: Dict[str, Any] = {
            "id": PLUGIN_ID,
            "pluginKind": "desktop_companion",
            "version": version,
            "releaseSeq": args.release_seq,
            "name": NAME,
            "description": DESCRIPTION,
            "repository": args.repo_url.rstrip("/"),
            "bundleUrl": bundle_url,
            "mirrorUrl": f"{args.pages_url.rstrip('/')}/releases/{args.tag}/{bundle_name}",
            "platforms": PLATFORMS,
            "capabilities": CAPABILITIES,
            "scopes": SCOPES,
            "signed": bool(fingerprint),
        }
        if fingerprint:
            studio_entry["keyId"] = args.key_id
            studio_entry["keySha256"] = fingerprint

        index_doc: Dict[str, Any] = {
            "schemaVersion": 1,
            "format": "tunhub-plugins-index",
            "repository": args.repo_url.rstrip("/"),
            "webStudioUrl": f"{args.pages_url.rstrip('/')}/",
            "releaseTag": args.tag,
            "plugins": [studio_entry] + STATIC_HUB_PLUGINS,
        }
        args.index_out.write_text(
            json.dumps(index_doc, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )


if __name__ == "__main__":
    main()
