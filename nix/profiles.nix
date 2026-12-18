# Evaluate both generators with the same packages. A package's own digest
# cannot tell us which profile selected the package.
{
  os,
  home-manager,
  digest,
  edge,
}:
let
  inherit (os) pkgs;
  inherit (pkgs) lib;
  candidates = with pkgs; {
    inherit
      aerc
      age
      age-plugin-yubikey
      asciinema
      autojump
      b4
      bazel-buildtools
      binutils
      bind
      clang-tools
      comma
      eternal-terminal
      ghostty
      git-graph
      google-cloud-sdk
      gradle
      just
      maven
      niv
      nixpkgs-review
      radare2
      shared-mime-info
      zed-editor
      alejandra
      alacritty
      ansible
      atuin
      bash
      bat
      bc
      btop
      cachix
      cargo
      ccache
      clang
      cmake
      coreutils
      curl
      delta
      devenv
      direnv
      docker
      eza
      fd
      ffmpeg
      file
      firefox
      fish
      fzf
      gcc
      gdb
      gh
      git
      git-absorb
      git-lfs
      go
      gnumake
      gnupg
      gnutar
      htop
      helix
      hyperfine
      jq
      jujutsu
      kitty
      less
      man-pages
      neovim
      nil
      nix
      nix-direnv
      nix-output-monitor
      nix-tree
      nixd
      nixfmt
      nodejs
      openssh
      openssl
      patchelf
      pinentry-curses
      podman
      python3
      ripgrep
      rsync
      rustc
      rustup
      starship
      stow
      sudo
      tailscale
      tmux
      tree
      unzip
      vim
      wget
      wl-clipboard
      xterm
      yazi
      zellij
      zip
      zoxide
      zsh
      ;
  };
  packages = builtins.attrValues candidates;
  attrs = lib.mapAttrs' (attr: pkg: lib.nameValuePair (digest pkg) attr) candidates;
  systemConfig = os.extendModules {
    modules = [
      {
        programs.fish = {
          enable = true;
          extraCompletionPackages = packages;
        };
      }
    ];
  };
  homeConfig = home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      {
        home = {
          username = "example";
          homeDirectory = "/home/example";
          stateVersion = "25.11";
          packages =
            packages
            ++ (with edge; [
              git
              gh
              fish
              tmux
              zellij
              direnv
              jujutsu
              bat
              cargo
              ripgrep
              rustc
              go
              fzf
              nixd
              nixfmt
              nix-output-monitor
              neovim
              helix
              nixVersions.latest
            ]);
        };
        programs.fish.enable = true;
      }
    ];
  };

  # Only suggest an attribute when the generator used the exact package output.
  completion =
    profile: drv:
    let
      pkg = if profile == "system" then drv.package else builtins.head drv.srcs;
    in
    {
      inherit profile;
      name = pkg.name;
      attr = attrs.${digest pkg} or null;
      hash = digest drv;
    };
  manuals = builtins.filter (
    p: (p.name or "") == "home-configuration-reference-manpage"
  ) homeConfig.config.home.packages;
  manual = pkg: {
    hash = digest pkg;
    manual = true;
  };
  system = systemConfig.config.environment.etc."fish/generated_completions".source.paths;
  home = builtins.filter (
    p: lib.hasSuffix "-fish-completions" (p.name or "")
  ) homeConfig.config.home.extraDependencies;
in
map manual manuals ++ lib.unique (map (completion "system") system ++ map (completion "home") home)
