{
  description = "Infer a NixOS module from a list of store paths";
  inputs.nixpkgs.url = "github:nixos/nixpkgs/nixos-26.05";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      each = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      packages = each (pkgs: rec {
        site = import ./nix/site.nix { inherit pkgs nixpkgs; };
        default = site;
      });

      apps = each (
        pkgs:
        let
          replay = pkgs.writeShellApplication {
            name = "replay";
            runtimeInputs = [
              pkgs.python3
              pkgs.nix
            ];
            text = ''
              exec python3 -IBS ${./experiments}/replay.py ${nixpkgs.outPath} "$@"
            '';
          };
          server = import ./nix/serve.nix {
            inherit pkgs;
            site = self.packages.${pkgs.system}.site;
          };
        in
        {
          replay = {
            type = "app";
            program = "${replay}/bin/replay";
          };
          serve = {
            type = "app";
            program = "${server}/bin/serve-site";
          };
        }
      );

      checks = each (
        pkgs:
        let
          site = self.packages.${pkgs.system}.site;
        in
        {
          tests = pkgs.runCommand "nixray-tests" { nativeBuildInputs = [ pkgs.nodejs ]; } ''
            cd ${self}
            node --test tests/*.test.mjs
            touch $out
          '';
          inherit site;
        }
        // pkgs.lib.optionalAttrs pkgs.stdenv.isLinux {
          browser =
            pkgs.runCommand "nixray-browser"
              {
                nativeBuildInputs = [
                  pkgs.nodejs
                  pkgs.chromium
                ];
                FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
                NIXRAY_SITE = site;
              }
              ''
                export HOME=$TMPDIR
                cd ${self}
                node --test tests/browser/*.test.mjs
                touch $out
              '';
        }
      );

      formatter = each (
        pkgs:
        pkgs.nixfmt-tree.override {
          runtimeInputs = [ pkgs.prettier ];
          settings.formatter.prettier = {
            command = "prettier";
            options = [ "--write" ];
            includes = [
              "*.js"
              "*.mjs"
              "*.css"
              "*.html"
            ];
          };
        }
      );
      devShells = each (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs ] ++ pkgs.lib.optional pkgs.stdenv.isLinux pkgs.chromium;
        };
      });
    };
}
