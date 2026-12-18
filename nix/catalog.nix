# Only the output digests reach the browser. Evaluating the recipes needs
# neither a Linux builder nor any of the resulting store objects.
{
  nixpkgs,
  home-manager,
  unstable,
}:
let
  inherit (nixpkgs) lib;
  platforms = [
    "x86_64-linux"
    "aarch64-linux"
  ];
  locales = [
    "en_US"
    "en_CA"
    "en_GB"
    "en_AU"
    "en_NZ"
    "en_IN"
    "en_IE"
    "en_DK"
    "de_DE"
    "de_AT"
    "de_CH"
    "fr_FR"
    "fr_CA"
    "it_IT"
    "pt_BR"
    "pt_PT"
    "es_ES"
    "es_MX"
    "nl_NL"
    "pl_PL"
    "fi_FI"
    "cs_CZ"
    "da_DK"
    "nb_NO"
    "ru_RU"
    "uk_UA"
    "tr_TR"
    "sv_SE"
    "ja_JP"
    "ko_KR"
    "zh_CN"
    "zh_TW"
  ];
  keymaps = [
    "us"
    "uk"
    "de"
    "de-latin1"
    "fr"
    "it"
    "es"
    "dvorak"
    "colemak"
    "sv-latin1"
    "fr-latin1"
  ];
  units = {
    "networking.networkmanager.enable" = "NetworkManager.service";
    "services.avahi.enable" = "avahi-daemon.service";
    "services.cron.enable" = "cron.service";
    "services.fprintd.enable" = "fprintd.service";
    "services.fwupd.enable" = "fwupd-refresh.service";
    "services.nginx.enable" = "nginx.service";
    "services.openssh.enable" = "sshd.socket";
    "services.pcscd.enable" = "pcscd.service";
    "services.printing.enable" = "cups.service";
    "services.tailscale.enable" = "tailscaled.service";
    "virtualisation.docker.enable" = "docker.service";
  };

  # Keep a digest as data. A string context would pull the output into the site.
  digest =
    drv: builtins.unsafeDiscardStringContext (builtins.substring 0 32 (baseNameOf drv.outPath));
  fileOutput = drv: suffix: {
    path = builtins.unsafeDiscardStringContext (drv.outPath + suffix);
    contents = builtins.unsafeDiscardStringContext drv.text;
  };
  entry = key: value: drv: {
    inherit key value;
    file = fileOutput drv "";
    hash = digest drv;
  };

  platform =
    system:
    let
      os = nixpkgs.lib.nixosSystem {
        inherit system;
        modules = [
          {
            boot.isContainer = true;
            nix.gc.automatic = true;
            nix.optimise.automatic = true;
            virtualisation.docker.autoPrune.enable = true;
            system.stateVersion = "25.11";
          }
        ]
        ++ map (key: lib.setAttrByPath (lib.splitString "." key) true) (builtins.attrNames units);
      };
      edge = unstable.legacyPackages.${system};
      inherit (os.pkgs) writeText;

      # Preserve package versions separately from inferred NixOS options.
      components = with os.pkgs; {
        Nix = nix;
        inherit
          systemd
          glibc
          sudo
          curl
          ;
        OpenSSH = openssh;
        OpenSSL = openssl;
        Bash = bash;
        Git = git;
        Tailscale = tailscale;
        PipeWire = pipewire;
        NetworkManager = networkmanager;
        Docker = docker;
        GnuPG = gnupg;
        BlueZ = bluez;
        Neovim = neovim;
      };
      component = label: pkg: {
        inherit label system;
        value = pkg.version;
        hash = (entry label pkg.version pkg).hash;
      };
      service =
        key: name:
        let
          drv = os.config.systemd.units.${name}.unit;
        in
        (entry key true drv) // { file = fileOutput drv "/${name}"; };
      locale =
        lang:
        let
          value = "${lang}.UTF-8";
        in
        entry "i18n.defaultLocale" value (writeText "locale.conf" "LANG=${value}\n\n");
      keymap = name: entry "console.keyMap" name (writeText "vconsole.conf" "KEYMAP=${name}\n\n");
      desktop = import ./desktop.nix { inherit os digest fileOutput; };
      rows = map (row: row // { inherit system; }) (
        lib.mapAttrsToList service units
        ++ map locale locales
        ++ map keymap keymaps
        ++ desktop.entries
        ++ import ./recipes.nix {
          inherit
            os
            digest
            edge
            fileOutput
            keymaps
            nixpkgs
            ;
        }
        ++ import ./profiles.nix {
          inherit
            os
            digest
            home-manager
            edge
            ;
        }
      );
    in
    {
      entries = map (row: removeAttrs row [ "file" ]) rows;
      files = desktop.files ++ map (row: row.file) (builtins.filter (row: row ? file) rows);
      components = lib.mapAttrsToList component components;
    };
in
map platform platforms
++ [
  (
    let
      portable = import ./binfmt.nix { inherit nixpkgs; };
    in
    {
      entries = map (row: removeAttrs row [ "file" ]) portable;
      files = map (row: row.file) portable;
      components = [ ];
    }
  )
]
