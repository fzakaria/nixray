"""Search the bounded container experiment using three unlabeled prefixes."""

import argparse
import itertools
import json
from pathlib import Path
import re
import string
import subprocess

PROBE = Path(__file__).with_name("probe.nix")
LOCALES = "en_US en_GB de_DE fr_FR ja_JP nl_NL it_IT es_ES zh_CN pt_BR sv_SE en_CA".split()
SERVICES = ["openssh", "nginx", "cron", "tailscale"]
PACKAGES = ["git", "jq", "ripgrep", "fd", "hello", "tree", "curl", "wget"]
MAX_PACKAGES = 3
MAX_NAME = 3
SERVICE_COUNT = 2
BATCH_SIZE = 1024
PREFIX_LENGTH = 4
OUTPUTS = ("hostname", "locale", "packages")


def evaluate(snapshot, mode, config="{}", candidates=()):
    # Limit the evaluator to the supplied snapshot and an empty store.
    command = [
        "nix-instantiate", "--store", "dummy://", "--eval", "--strict", "--json",
        str(PROBE), "--argstr", "snapshot", snapshot, "--argstr", "mode", mode,
        "--arg", "config", config, "--argstr", "candidates", json.dumps(candidates),
    ]
    return json.loads(subprocess.check_output(command))


def prefix(path):
    return Path(path).name[:PREFIX_LENGTH]


def unique(hits, label):
    # A short prefix can collide. Refuse to choose an arbitrary candidate.
    if len(hits) != 1:
        raise SystemExit(f"Expected one {label} match, found {len(hits)}")
    return hits[0]


def solve_file(snapshot, remaining, name, candidates):
    # Test each writeText recipe against every remaining fragment.
    hits = []
    for batch in itertools.batched(candidates, BATCH_SIZE):
        recipes = [{"name": name, "text": text} for _, text in batch]
        paths = evaluate(snapshot, "files", candidates=recipes)
        for (value, _), path in zip(batch, paths, strict=True):
            if prefix(path) in remaining:
                hits.append((prefix(path), value))
    fragment, value = unique(hits, name)
    remaining.remove(fragment)
    return value


def hostnames():
    # Enumerate all nonempty lowercase names up to the published limit.
    for size in range(1, MAX_NAME + 1):
        for letters in itertools.product(string.ascii_lowercase, repeat=size):
            host = "".join(letters)
            yield host, host + "\n"


def module(host, locale, services, packages=()):
    # Construct the final module independently of the buildEnv shortcut.
    lines = [
        "{ pkgs, lib, ... }:", "{",
        f'  networking.hostName = "{host}";',
        f'  i18n.defaultLocale = "{locale}.UTF-8";',
    ]
    lines.extend(f"  services.{name}.enable = true;" for name in services)
    if packages:
        lines.append("  environment.systemPackages = lib.mkBefore [")
        lines.extend(f"    pkgs.{name}" for name in packages)
        lines.append("  ];")
    return "\n".join([*lines, "}"])


def solve(snapshot, fragments):
    # Recover the two files before evaluating service combinations.
    remaining = set(fragments)
    locales = ((lang, f"LANG={lang}.UTF-8\n\n") for lang in LOCALES)
    locale = solve_file(snapshot, remaining, "locale.conf", locales)
    host = solve_file(snapshot, remaining, "etc-hostname", hostnames())

    # Each pair contributes packages to the same NixOS environment.
    lists = [seq for size in range(MAX_PACKAGES + 1)
             for seq in itertools.permutations(PACKAGES, size)]
    hits = []
    for services in itertools.combinations(SERVICES, SERVICE_COUNT):
        config = module(host, locale, services)
        paths = evaluate(snapshot, "manifests", config, lists)
        for packages, path in zip(lists, paths, strict=True):
            if prefix(path) in remaining:
                hits.append(module(host, locale, services, packages))
    return unique(hits, "system-path")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot")
    parser.add_argument("fragments", nargs=len(OUTPUTS))
    args = parser.parse_args()
    fragments = set(args.fragments)
    if len(fragments) != len(OUTPUTS) or any(
        len(part) != PREFIX_LENGTH or not re.fullmatch("[0-9a-df-np-sv-z]+", part)
        for part in fragments
    ):
        parser.error("supply three distinct four-character Nix32 prefixes")

    # Evaluate the recovered module and compare all three observations.
    recovered = solve(args.snapshot, fragments)
    result = evaluate(args.snapshot, "verify", recovered)
    if {prefix(result[key]) for key in OUTPUTS} != fragments:
        raise SystemExit("The generated module did not reproduce the observations")
    print(recovered)
    for key in OUTPUTS:
        print(result[key])
    print(result["top"])


if __name__ == "__main__":
    main()
