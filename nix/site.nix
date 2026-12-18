{ pkgs, nixpkgs }:
let
  catalog = import ./catalog.nix { inherit nixpkgs; };
  data = pkgs.writeText "catalog.js" ''
    export const revision = "${nixpkgs.rev}";
    export const entries = ${builtins.toJSON catalog};
  '';
in
pkgs.runCommand "nixray-site" { } ''
  mkdir -p "$out"
  cp -r ${../site}/. "$out/"
  chmod u+w "$out/js"
  cp ${data} "$out/js/catalog.js"
''
