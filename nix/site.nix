{
  pkgs,
  nixpkgs,
  home-manager,
  unstable,
}:
let
  catalog = import ./catalog.nix { inherit nixpkgs home-manager unstable; };
  source = builtins.unsafeDiscardStringContext (builtins.substring 0 32 (baseNameOf nixpkgs.outPath));
  revisions = builtins.fromJSON (builtins.readFile ./revisions.json) // {
    ${source} = nixpkgs.rev;
  };
  fileIndex = builtins.listToAttrs (
    map (file: {
      name = builtins.substring (builtins.stringLength "/nix/store/") 32 file.path;
      value = file;
    }) (pkgs.lib.concatMap (p: p.files) catalog)
  );
  data = pkgs.writeText "catalog.js" ''
    export const revision = "${nixpkgs.rev}";
    export const homeRevision = "${home-manager.rev}";
    export const unstableRevision = "${unstable.rev}";
    export const fileIndex = ${builtins.toJSON fileIndex};
    export const entries = ${builtins.toJSON (pkgs.lib.concatMap (p: p.entries) catalog)};
    export const components = ${builtins.toJSON (pkgs.lib.concatMap (p: p.components) catalog)};
  '';

  # Compute the two dictionaries independently so each evaluator stays small.
  hosts =
    system:
    pkgs.runCommand "nixray-hosts-${system}.json"
      {
        nativeBuildInputs = [
          pkgs.nix
          pkgs.python3
        ];
      }
      ''
        export HOME=$TMPDIR
        python3 ${../tools/hosts.py} ${nixpkgs.outPath} ${system} > "$out"
      '';
  sources = pkgs.writeText "sources.json" (builtins.toJSON revisions);
in
pkgs.runCommand "nixray-site" { } ''
  mkdir -p "$out"
  cp -r ${../site}/. "$out/"
  chmod u+w "$out/js"
  cp ${data} "$out/js/catalog.js"
  {
    printf 'export const sources = '
    cat ${sources}
    printf ';\nexport const hosts = Object.assign({},'
    cat ${hosts "x86_64-linux"}
    printf ','
    cat ${hosts "aarch64-linux"}
    printf ');\n'
  } > "$out/js/lookup.js"
''
