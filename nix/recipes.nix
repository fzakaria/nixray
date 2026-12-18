# Evaluate small generated files in isolation. Keep each file's settings
# together so the browser can explain which bytes constrain multiple options.
{
  os,
  digest,
  keymaps,
  fileOutput,
  edge,
  nixpkgs,
}:
let
  inherit (os) pkgs config;
  inherit (pkgs) lib writeText;
  inherit (lib) concatMap;
  match = drv: proof: settings: {
    file = fileOutput drv "";
    hash = digest drv;
    inherit proof settings;
  };

  # Vary only the requested line of a real NixOS unit. Retain the original
  # derivation, including the builder and any referenced store paths.
  unit =
    name: before: after: settings:
    let
      base = config.systemd.units.${name}.unit;
      variant = base.overrideAttrs (prev: {
        text =
          assert lib.hasInfix before prev.text;
          builtins.replaceStrings [ before ] [ after ] prev.text;
      });
    in
    (match variant "${name}\n${after}" settings)
    // {
      file = fileOutput variant "/${name}";
    };

  socket =
    port:
    unit "sshd.socket" "ListenStream=22" "ListenStream=${toString port}" {
      "services.openssh.enable" = true;
      "services.openssh.startWhenNeeded" = true;
      "services.openssh.ports" = [ port ];
    };
  calendars = [
    "hourly"
    "daily"
    "weekly"
    "monthly"
    "Sun *-*-* 00:00:00"
    "03:15"
    "03:45"
  ]
  ++ map (h: "${lib.fixedWidthNumber 2 h}:00") (lib.range 0 23);
  timers = [
    {
      name = "nix-gc";
      prefix = "nix.gc";
      default = "03:15";
    }
    {
      name = "nix-optimise";
      prefix = "nix.optimise";
      default = "03:45";
    }
    {
      name = "docker-prune";
      prefix = "virtualisation.docker.autoPrune";
      default = "weekly";
    }
  ];
  timer =
    {
      name,
      prefix,
      default,
    }:
    let
      docker = name == "docker-prune";
      delay =
        if docker then
          config.virtualisation.docker.autoPrune.randomizedDelaySec
        else
          config.nix.${lib.removePrefix "nix-" name}.randomizedDelaySec;
    in
    map (
      date:
      unit "${name}.timer" "OnCalendar=${default}" "OnCalendar=${date}" {
        "${prefix}.${if docker then "enable" else "automatic"}" = true;
        "${prefix}.dates" = if docker then date else [ date ];
        "${prefix}.persistent" = true;
        "${prefix}.randomizedDelaySec" = delay;
      }
    ) calendars;
  trim =
    date:
    unit "fstrim.timer" "OnCalendar=weekly" "OnCalendar=${date}" {
      "services.fstrim.enable" = true;
      "services.fstrim.interval" = date;
    };

  # The collection script has a different digest for every retention policy.
  retention =
    package: options:
    let
      command = "exec ${package.out}/bin/nix-collect-garbage ${options}";
      script = (pkgs.writeShellScriptBin "nix-gc-start" "set -e\n\n${command}\n").overrideAttrs {
        name = "unit-script-nix-gc-start";
      };
    in
    (match script "Nix ${package.version}\nnix-collect-garbage ${options}" {
      "nix.gc.options" = options;
    })
    // {
      file = fileOutput script "/bin/nix-gc-start";
      nixPackage =
        if package.outPath == edge.nixVersions.latest.outPath then
          "unstable"
        else if package.outPath == pkgs.nix.outPath then
          "default"
        else
          "latest";
    };
  policies = [
    ""
    "-d"
    "--delete-old"
  ]
  ++ map (days: "--delete-older-than ${toString days}d") (
    lib.range 1 90
    ++ [
      120
      180
      365
    ]
  );

  console =
    key: font:
    let
      file = "ter-u${font}.psf.gz";
      text = "KEYMAP=${key}\nFONT=${pkgs.terminus_font}/share/consolefonts/${file}\n";
    in
    match (writeText "vconsole.conf" text) "vconsole.conf\nKEYMAP=${key}\nFONT=…/consolefonts/${file}" {
      "console.keyMap" = key;
      "console.font" = file;
    };
  fonts =
    concatMap
      (
        size:
        map (weight: "${toString size}${weight}") [
          "n"
          "b"
        ]
      )
      [
        12
        14
        16
        18
        20
        22
        24
        28
        32
      ];

  keyboard =
    layout: options:
    let
      inherit (config.services.xserver.xkb) model variant;
      text = ''
        Section "InputClass"
          Identifier "Keyboard catchall"
          MatchIsKeyboard "on"
          Option "XkbModel" "${model}"
          Option "XkbLayout" "${layout}"
          Option "XkbOptions" "${options}"
          Option "XkbVariant" "${variant}"
        EndSection
      '';
    in
    match (writeText "etc-X11-xorg.conf.d-00-keyboard.conf" text) text {
      "services.xserver.xkb.model" = model;
      "services.xserver.xkb.layout" = layout;
      "services.xserver.xkb.options" = options;
      "services.xserver.xkb.variant" = variant;
    };
  layouts = [
    "us"
    "gb"
    "de"
    "fr"
    "ca"
    "es"
    "it"
    "nl"
    "br"
    "dk"
    "pl"
    "se"
    "jp"
    "ru"
    "ch"
    "au"
    "no"
    "fi"
  ];
  fuse =
    allow:
    let
      inherit (config.programs.fuse) mountMax;
      text = "${lib.optionalString (!allow) "#"}user_allow_other\nmount_max = ${toString mountMax}\n";
    in
    match (writeText "etc-fuse.conf" text) text {
      "programs.fuse.enable" = true;
      "programs.fuse.userAllowOther" = allow;
      "programs.fuse.mountMax" = mountMax;
    };

  # BUILD_ID links a system release to a source even if the root name is gone.
  release = "${config.system.nixos.release}.${
    builtins.substring 0 8 nixpkgs.lastModifiedDate
  }.${nixpkgs.shortRev}";
  releaseFile =
    builtins.replaceStrings [ config.system.nixos.version ] [ release ]
      config.environment.etc."os-release".text;
  kernel = pkgs.linuxPackages_latest.kernel;
in
[
  {
    inherit release;
    hash = digest (writeText "etc-os-release" releaseFile);
    file = fileOutput (writeText "etc-os-release" releaseFile) "";
  }
  {
    kernel = kernel.version;
    hash = digest kernel;
  }
]
++ map socket [
  22
  2222
  2200
  222
  2022
  22022
]
++ concatMap timer timers
++ map trim calendars
++ concatMap (pkg: map (retention pkg) policies) [
  pkgs.nix
  pkgs.nixVersions.latest
  edge.nixVersions.latest
]
++ concatMap (key: map (console key) fonts) keymaps
++ concatMap (
  layout:
  map (keyboard layout) [
    ""
    "terminate:ctrl_alt_bksp"
    "caps:escape"
    "ctrl:nocaps"
  ]
) layouts
++ map fuse [
  true
  false
]
