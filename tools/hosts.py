"""Enumerate writeText paths at build time. Ship only the lookup table."""

import itertools
import json
import string
import subprocess
import sys
from pathlib import Path

MAX_LENGTH = 3
BATCH = 1024
RECIPE = r"""
{ snapshot, names, system }:
let
  pkgs = import (builtins.toPath snapshot) { inherit system; config = {}; overlays = []; };
in map (name: (pkgs.writeText "etc-hostname" (name + "\n")).outPath) (builtins.fromJSON names)
"""


def hosts():
    # The candidate list is independent of visitor data.
    for size in range(1, MAX_LENGTH + 1):
        for letters in itertools.product(string.ascii_lowercase, repeat=size):
            yield "".join(letters)


def table(snapshot, system):
    # Batching bounds the size of the argument and the evaluator's memory.
    entries = {}
    for names in itertools.batched(hosts(), BATCH):
        command = [
            "nix-instantiate", "--store", "dummy://", "--eval", "--strict", "--json",
            "--expr", RECIPE, "--argstr", "snapshot", snapshot, "--argstr", "system",
            system, "--argstr", "names", json.dumps(names),
        ]
        paths = json.loads(subprocess.check_output(command))
        for name, path in zip(names, paths, strict=True):
            entries[Path(path).name.split("-", 1)[0]] = name
    return entries


if __name__ == "__main__":
    print(json.dumps(table(*sys.argv[1:]), separators=(",", ":")))
