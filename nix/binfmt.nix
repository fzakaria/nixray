# NixOS writes the registration with builtins.toFile. The same text has
# the same path on every host, so the target cannot identify the host.
{ nixpkgs }:
let
  inherit (nixpkgs) lib;
  magics = import (nixpkgs + "/nixos/lib/binfmt-magics.nix");
  targets = [
    "aarch64-linux"
    "armv6l-linux"
    "armv7l-linux"
    "i686-linux"
    "loongarch64-linux"
    "powerpc64le-linux"
    "riscv64-linux"
    "x86_64-linux"
  ];
  combinations = lib.concatMap (
    name:
    [ [ name ] ]
    ++ map (other: [
      name
      other
    ]) (builtins.filter (other: name < other) targets)
  ) targets;
  registration =
    systems: flags:
    let
      line =
        target:
        let
          inherit (magics.${target}) magicOrExtension mask;
        in
        ":${target}:M::${magicOrExtension}:${mask}:/run/binfmt/${target}:${flags}";
      contents = lib.concatMapStringsSep "\n" line systems;
      path = builtins.unsafeDiscardStringContext (builtins.toFile "binfmt_nixos.conf" contents);
    in
    {
      hash = builtins.substring 0 32 (baseNameOf path);
      file = { inherit path contents; };
      settings."boot.binfmt.emulatedSystems" = systems;
      proof = "binfmt.d/nixos.conf\n" + contents;
    };
in
lib.concatMap (
  systems:
  map (registration systems) [
    "P"
    "PF"
  ]
) combinations
