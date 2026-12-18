# What a store path reveals

A runtime closure contains the store objects reachable from one output.
`nix-store -qR` prints their paths, one per line. The order carries no
information for nixray. We don't get the dependency edges or the
derivations that produced the objects.

## Evidence

[The decoder](../site/js/infer.js) accepts full output paths and bare
32-character Nix32 digests. It ignores malformed lines and derivation
paths, deduplicates identical lines and rejects mixed system generations.
Conflicting option values are omitted. Files are limited to 8 MiB and
100,000 lines.

| Evidence | Inference | Limitation |
| --- | --- | --- |
| System label | Hostname, release, date and revision prefix | The builder can customize the label. |
| Generated unit name | A module likely enabled a service | A custom service can use the same name. |
| Output digest | A candidate recipe gave the same store path digest | Multiple expressions can produce that recipe. |
| Known nixpkgs source | A particular source tree occurs in the closure | It could be a second input. |
| Package name | This version occurs in the closure | A different version may be running. |

The page expands a short system revision to a full commit if exactly
one known source present in the closure agrees with the prefix.
A source by itself is labelled separately. The page never asks GitHub
to resolve a visitor's prefix.

Strip path names runs the same decoder on just the digest column.
You can independently reproduce that input on a standard store.

```bash
nix-store -qR /run/current-system | cut -c12-43
```

The site has no backend or analytics. The browser downloads the catalog
alongside the rest of the page. Analysis uses no network requests.
The page keeps both reports in memory until you start over. Treat a
closure as private even when you remove the names.

## The offline index

[nix/catalog.nix](../nix/catalog.nix) evaluates reference NixOS units,
packages, keyboard maps and locales using the pinned nixpkgs. The two
target platforms are x86_64-linux and aarch64-linux. Removing string
contexts from the hash strings keeps the packages out of the site
derivation's dependencies.

[tools/hosts.py](../tools/hosts.py) enumerates 26 + 676 + 17,576
lowercase hostnames for each platform. A dummy Nix store suffices to
evaluate the candidate output paths. The page requires a full digest
match. The prefix graphic counts distinct names remaining across both
platforms after each successive character. The counts apply only to the
candidate set and pin.

The source table derives from
[nixpkgs-multiverse's revision index](https://github.com/fzakaria/nixpkgs-multiverse/blob/00ce81a0c180258184aa804344bf4657e2f9d198/revisions.json).
[tools/revisions.py](../tools/revisions.py) computes the store digest
for each recursive SHA-256 NAR hash with store root `/nix/store` and
name `source`. The build also includes the flake's own source digest.
To refresh the table from a sibling checkout, run

```bash
python3 tools/revisions.py ../nixpkgs-multiverse/revisions.json > nix/revisions.json
```

Different nixpkgs trees, overlays, module combinations or output names
can change the digest. A missed match leaves the setting unknown.

## The container experiment

The [replay](../experiments/replay.py) assumes the flake's nixpkgs
revision, x86_64-linux, `boot.isContainer = true;` and
`system.stateVersion = "25.11";`. The observations are the first four
digest characters from the hostname file, the locale file and the
system package environment. The solver gets the prefixes in arbitrary
order. The original toplevel appears only in the [test](../tests/replay.sh).

| Unknown | Search space |
| --- | ---: |
| Lowercase hostname of length one to three | 18,278 |
| UTF-8 locale without extra settings | 12 |
| Two services drawn from OpenSSH, nginx, cron and Tailscale | 6 |
| Zero to three ordered packages from eight, without repeats | 401 |

There are 527,722,416 combinations. The file outputs let the solver test
the hostname and locale separately. For each service pair, the NixOS
modules contribute packages to the environment. The solver prepends
each candidate package list to that environment and compares its
`system-path` digest. This takes 2,406 manifest candidates.

The [Nix probe](../experiments/probe.nix) evaluates the recovered module
again through the normal NixOS module system. The replay checks all
observations and prints the full system output path. CI compares the
entire path with the withheld target. It never boots the system.

Short prefixes can collide. The replay stops on ambiguous intermediate
matches. An exact toplevel match establishes that the recovered module
reproduces the target path under the baseline. It cannot identify the
original source text or comments.
