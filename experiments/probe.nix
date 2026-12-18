# Evaluate a batch of candidate recipes without realising any outputs.
{
  snapshot,
  mode,
  config,
  candidates,
}:
let
  root = builtins.toPath snapshot;
  system = "x86_64-linux";
  pkgs = import root {
    inherit system;
    config = { };
    overlays = [ ];
  };
  os = import (root + "/nixos") {
    inherit system;
    configuration = {
      imports = [ config ];
      boot.isContainer = true;
      system.stateVersion = "25.11";
    };
  };
  cfg = os.config;
  batch = builtins.fromJSON candidates;

  # Keep all packages contributed by the modules and prepend the guessed list.
  manifest =
    names:
    (cfg.system.path.override {
      paths = map (name: os.pkgs.${name}) names ++ cfg.environment.systemPackages;
    }).outPath;

  probes = {
    files = map (f: (pkgs.writeText f.name f.text).outPath) batch;
    manifests = map manifest batch;
    verify = {
      hostname = cfg.environment.etc.hostname.source.outPath;
      locale = cfg.environment.etc."locale.conf".source.outPath;
      packages = cfg.system.path.outPath;
      top = cfg.system.build.toplevel.outPath;
    };
  };
in
probes.${mode}
