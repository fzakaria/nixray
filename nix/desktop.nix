# Compare generated desktop units and files against the pinned NixOS modules.
# Package outputs alone do not establish whether the service was enabled.
{
  os,
  digest,
  fileOutput,
}:
let
  inherit (os.pkgs) lib;
  desktop = os.extendModules {
    modules = [
      {
        boot.isContainer = lib.mkForce false;
        hardware.bluetooth.enable = true;
        programs.zsh.enable = true;
        security.rtkit.enable = true;
        services = {
          desktopManager.gnome.enable = true;
          displayManager.gdm.enable = true;
          xserver.enable = true;
          pipewire = {
            enable = true;
            alsa.enable = true;
            pulse.enable = true;
          };
          guix.enable = true;
          acpid.enable = true;
          printing.browsed.enable = true;
          yubikey-agent.enable = true;
          timesyncd.enable = true;
        };
      }
    ];
  };
  inherit (desktop) config;

  # Publish only values tied directly to fields in each generated file.
  options = keys: lib.genAttrs keys (key: lib.getAttrFromPath (lib.splitString "." key) config);
  file = name: keys: {
    hash = digest config.environment.etc.${name}.source;
    settings = options keys;
    proof = "NixOS generated /etc/${name} from these options:\n" + lib.concatStringsSep "\n" keys;
  };
  generated = [
    (file "systemd/journald.conf" [
      "services.journald.storage"
      "services.journald.rateLimitInterval"
      "services.journald.rateLimitBurst"
      "services.journald.forwardToSyslog"
      "services.journald.audit"
    ])
    (file "systemd/logind.conf" [ "services.logind.settings.Login.KillUserProcesses" ])
    (file "systemd/timesyncd.conf" [
      "services.timesyncd.enable"
      "services.timesyncd.fallbackServers"
    ])
    (file "gai.conf" [
      "networking.getaddrinfo.enable"
      "networking.getaddrinfo.reload"
    ])
    (file "ssh/ssh_config" [
      "programs.ssh.setXAuthLocation"
      "programs.ssh.forwardX11"
      "programs.ssh.systemd-ssh-proxy.enable"
      "networking.enableIPv6"
    ])
    (file "zshenv" [ "programs.zsh.enable" ])
    (file "zprofile" [ "programs.zsh.enable" ])
    (file "alsa/conf.d/49-pipewire-modules.conf" [
      "services.pipewire.alsa.enable"
      "services.pipewire.enable"
    ])
    (file "pam.d/gdm-password" [ "services.displayManager.gdm.enable" ])
    (file "pam.d/sudo" [ "security.sudo.enable" ])
  ];

  # BlueZ stores disabled plugins in the command line and controller settings
  # in main.conf. Each file can match even when the other has local changes.
  bluetoothUnit =
    plugins:
    let
      flag = "--noplugin=" + lib.concatStringsSep "," plugins;
      path = ''"/etc/bluetooth/main.conf"'';
      base = config.systemd.units."bluetooth.service".unit;
      variant = base.overrideAttrs (prev: {
        text =
          assert lib.hasInfix path prev.text;
          builtins.replaceStrings [ path ] [ (path + " " + ''"${flag}"'') ] prev.text;
      });
    in
    {
      hash = digest variant;
      file = fileOutput variant "/bluetooth.service";
      proof = "bluetooth.service\n" + flag;
      settings = {
        "hardware.bluetooth.enable" = true;
        "hardware.bluetooth.disabledPlugins" = plugins;
      };
    };
  bluetoothFile =
    {
      mode,
      power,
      experimental,
    }:
    let
      general = {
        ControllerMode = mode;
      }
      // lib.optionalAttrs (experimental != null) {
        Experimental = experimental;
      };
      text = {
        General = general;
        Policy.AutoEnable = power;
      };
    in
    {
      hash = digest ((os.pkgs.formats.ini { }).generate "main.conf" text);
      proof = "bluetooth/main.conf\n" + lib.generators.toINI { } text;
      settings = {
        "hardware.bluetooth.enable" = true;
        "hardware.bluetooth.powerOnBoot" = power;
      }
      // lib.optionalAttrs (mode != "dual") {
        "hardware.bluetooth.settings.General.ControllerMode" = mode;
      }
      // lib.optionalAttrs (experimental != null) {
        "hardware.bluetooth.settings.General.Experimental" = experimental;
      };
    };
  unit = units: name: key: {
    hash = digest units.${name}.unit;
    settings = options [ key ];
    proof = "Generated unit: " + name;
  };
  system = {
    "acpid.service" = "services.acpid.enable";
    "accounts-daemon.service" = "services.accounts-daemon.enable";
    "avahi-daemon.socket" = "services.avahi.enable";
    "bluetooth.service" = "hardware.bluetooth.enable";
    "cups-browsed.service" = "services.printing.browsed.enable";
    "docker.socket" = "virtualisation.docker.enable";
    "geoclue.service" = "services.geoclue2.enable";
    "guix-daemon.socket" = "services.guix.enable";
    "logrotate.timer" = "services.logrotate.enable";
    "polkit.service" = "security.polkit.enable";
    "rtkit-daemon.service" = "security.rtkit.enable";
    "systemd-oomd.service" = "systemd.oomd.enable";
  };
  user = {
    "gnome-session-monitor.service" = "services.desktopManager.gnome.enable";
    "pipewire.socket" = "services.pipewire.enable";
    "pipewire-pulse.socket" = "services.pipewire.pulse.enable";
    "wireplumber.service" = "services.pipewire.wireplumber.enable";
    "yubikey-agent.service" = "services.yubikey-agent.enable";
  };
in
{
  files = import ./files.nix {
    inherit config lib;
    file = fileOutput;
  };
  entries =
    generated
    ++ map bluetoothUnit [
      [ "bap" ]
      [ "sap" ]
      [
        "bap"
        "sap"
      ]
      [
        "sap"
        "bap"
      ]
    ]
    ++ map bluetoothFile (
      lib.cartesianProduct {
        mode = [
          "dual"
          "bredr"
          "le"
        ];
        power = [
          true
          false
        ];
        experimental = [
          true
          false
          null
        ];
      }
    )
    ++ lib.mapAttrsToList (unit config.systemd.units) system
    ++ lib.mapAttrsToList (unit config.systemd.user.units) user;
}
