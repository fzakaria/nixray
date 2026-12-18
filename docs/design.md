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

The report expands a short system revision to a full commit if exactly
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

## Recovered files

The site builds a [file index](../nix/files.nix) from evaluated text
outputs. For example, the output of `nix-gc.timer` depends on the
calendar, persistence and randomized delay. A different output contains
the script that invokes `nix-collect-garbage`. Matching the script can
also identify the retention interval.

The [file viewer](../site/js/files.js) compares all 32 characters of
each digest. When a name is present, the name must agree too. Each
reference in the viewer is a literal store path in the matched text
whose digest also occurs in the input. References count once per source
file. The tar archive uses paths relative to its root and preserves the
text bytes, including trailing newlines. It sets read-only permissions.

A derivation output path normally identifies the inputs to a build.
Matching a path does not establish the current contents of a remote
file. To check the downloaded archive against your own store, extract
it into a fresh directory and compare the bytes there.

```bash
work=$(mktemp -d)
tar -xf nixray.tar -C "$work"
(cd "$work" && find nix/store -type f -exec sh -c '
  for path do
    cmp "$path" "/$path" || exit 1
  done
' sh {} +)
```

## One flake

The [flake renderer](../site/js/flake.js) emits matching recipes.
Defaults and custom definitions can produce the same effective value.
The renderer omits guesses from path names. It emits a nixpkgs input
only when a single matching source agrees with a generated NixOS build
ID. The reference Home Manager and unstable commits stay out of the
flake because a matching output can span multiple revisions.

The flake exports `nixosModules.default` and `homeModules.default` when
each has matching settings. The NixOS module binds the home module if
an activation unit and a Fish profile identify a single account and the
importing system provides Home Manager. A machine with a confirmed
source, matching hostname and target platform also gets a
`nixosConfigurations` entry. The output is partial.

[Fish completions](../nix/profiles.nix) distinguish system and home
package inputs. NixOS appends `_fish-completions` to a system package or
extra completion input. Home Manager uses `-fish-completions` for each
home package. The report excludes the aggregate directories. Only
exact Home Manager completion matches with known package attributes
enter `home.packages`. Modules can add packages automatically.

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
