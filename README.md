<p align="center">
  <img src="site/img/mark.svg" width="64" height="64" alt="" />
</p>

<h1 align="center">nixray</h1>

<p align="center">
  <b>Reverse-engineer a NixOS configuration from its store paths.</b>
</p>

<p align="center">
  <a href="https://fzakaria.github.io/nixray/">Try it</a> ·
  <a href="#use">Use</a> ·
  <a href="#twelve-characters">Twelve characters</a> ·
  <a href="docs/design.md">Design</a> ·
  <a href="#hacking">Hacking</a>
</p>

<p align="center">
  <a href="https://github.com/fzakaria/nixray/actions/workflows/ci.yml"><img src="https://github.com/fzakaria/nixray/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
</p>

Paste this string into [nixray](https://fzakaria.github.io/nixray/).

```
9s2dxpgmiw5vsga05llanx8mxl77cl8d
```

The page infers `networking.hostName = "yje";`. The file name is gone.
NixOS writes the hostname with `pkgs.writeText "etc-hostname" "yje\n"`.
We can evaluate the same recipe for every lowercase name up to three
letters long and compare the results. The first four characters already
pick out one name in the index.

<p align="center"><a href="docs/img/example.png"><img src="docs/img/example.png" width="730" alt="nixray tracing a hostname back to its matching Nix expression" /></a></p>

## Use

```console
$ nix-store -qR /run/current-system > closure.txt
```

Drop the file on [the page](https://fzakaria.github.io/nixray/).
Expand a setting to see which path gave it away. **Strip path names**
runs the analysis again using only the 32-character digests. The file
stays in your browser.

A system label can give away a nixpkgs revision. An activation unit can
give away a username. The report keeps those observations separate from
the inferred NixOS module. A package can arrive as a dependency, so the
page leaves `environment.systemPackages` out.

Review the module before importing it. A service guess can be wrong.
Keep your boot configuration, hardware settings and `system.stateVersion`.

## Twelve characters

The separate [container experiment](docs/design.md#the-container-experiment)
starts with three shuffled four-character prefixes. Can you reproduce
the exact NixOS toplevel path?

```console
$ nix run github:fzakaria/nixray#replay -- 9s2d pz4q kxi7
```

The command prints the recovered module, the three paths and the
predicted system path. [CI](tests/replay.sh) checks that prediction
against the original. The experiment assumes a known container baseline
and a small set of possible edits. The web page accepts full paths or
full digests from arbitrary closures.

## Hacking

```console
$ nix run .#serve          # http://127.0.0.1:8181
$ nix build .#site         # the tree published to GitHub Pages
$ nix fmt
$ nix flake check -L       # unit tests and, on Linux, Chromium tests
$ tests/replay.sh          # check the withheld toplevel
```

[Design notes](docs/design.md) describe the index, its limits and how
to reproduce each match. The site uses ES modules and the Node test
runner. Nix supplies all build dependencies.
