"""Build the offline source index from nixpkgs-multiverse/revisions.json."""

import base64
import hashlib
import json
import sys
from pathlib import Path

ALPHABET = "0123456789abcdfghijklmnpqrsvwxyz"
BITS = 160
GROUP = 5


def source(nar_hash):
    # A GitHub flake tree uses the NAR addressing method and the name source.
    nar = base64.b64decode(nar_hash.removeprefix("sha256-"), validate=True)
    fingerprint = f"source:sha256:{nar.hex()}:/nix/store:source"
    raw = int.from_bytes(hashlib.sha256(fingerprint.encode()).digest(), "little")
    value = (raw & ((1 << BITS) - 1)) ^ (raw >> BITS)
    return "".join(ALPHABET[(value >> offset) % len(ALPHABET)]
                   for offset in reversed(range(0, BITS, GROUP)))


if __name__ == "__main__":
    # Omit ambiguous revisions if multiple commits have the same public tree.
    entries = {}
    for row in json.loads(Path(sys.argv[1]).read_text()):
        entries.setdefault(source(row["narHash"]), set()).add(row["rev"])
    unique = {key: next(iter(revs)) for key, revs in entries.items() if len(revs) == 1}
    print(json.dumps(unique, indent=2, sort_keys=True))
