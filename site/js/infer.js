// Every emitted option and package attribute comes from a local allowlist.
// The only free-form input in the module is a validated hostname.
export const MAX_BYTES = 8 * 1024 * 1024;
const MAX_LINES = 100000;
const STORE =
  /^\/nix\/store\/([0-9a-df-np-sv-z]{32})-([A-Za-z0-9+._?=-]{1,211})$/;
const HASH = /^[0-9a-df-np-sv-z]{32}$/;
const SYSTEM =
  /^nixos-system-([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)-(\d\d\.\d\d[\w.+-]*|test)$/i;
const HOSTNAME = "networking.hostName";

// Only match generated units. An openssh client alone says nothing about sshd.
const services = new Map(
  Object.entries({
    sshd: "services.openssh.enable",
    "sshd-": "services.openssh.enable",
    tailscaled: "services.tailscale.enable",
    docker: "virtualisation.docker.enable",
    "docker-prune": "virtualisation.docker.autoPrune.enable",
    NetworkManager: "networking.networkmanager.enable",
    "avahi-daemon": "services.avahi.enable",
    bluetooth: "hardware.bluetooth.enable",
    cups: "services.printing.enable",
    fprintd: "services.fprintd.enable",
    "fwupd-refresh": "services.fwupd.enable",
    pcscd: "services.pcscd.enable",
    "nix-gc": "nix.gc.automatic",
    "nix-optimise": "nix.optimise.automatic",
    pipewire: "services.pipewire.enable",
    "pipewire-pulse": "services.pipewire.pulse.enable",
    rtkit: "security.rtkit.enable",
    "accounts-daemon": "services.accounts-daemon.enable",
    syncthing: "services.syncthing.enable",
    tor: "services.tor.enable",
    "flatpak-repo": "services.flatpak.enable",
    libvirtd: "virtualisation.libvirtd.enable",
    podman: "virtualisation.podman.enable",
    fail2ban: "services.fail2ban.enable",
    nginx: "services.nginx.enable",
    caddy: "services.caddy.enable",
    cron: "services.cron.enable",
    postgresql: "services.postgresql.enable",
    influxdb: "services.influxdb.enable",
    prometheus: "services.prometheus.enable",
    grafana: "services.grafana.enable",
    jellyfin: "services.jellyfin.enable",
    "guix-daemon": "services.guix.enable",
    "yubikey-agent": "services.yubikey-agent.enable",
    "prometheus-node-exporter": "services.prometheus.exporters.node.enable",
    thermald: "services.thermald.enable",
    "power-profiles-daemon": "services.power-profiles-daemon.enable",
    geoclue: "services.geoclue2.enable",
    upower: "services.upower.enable",
    acpid: "services.acpid.enable",
    earlyoom: "services.earlyoom.enable",
    smartd: "services.smartd.enable",
    udisks2: "services.udisks2.enable",
    opensnitch: "services.opensnitch.enable",
    firewalld: "services.firewalld.enable",
  }),
);

// Versioned package names indicate presence, never installation intent.
const packages = new Set(
  `
alacritty bat btop chromium cmake curl direnv eza fd ffmpeg firefox fish
fzf gcc gh ghostty git git-lfs gnumake go helix hello htop hyperfine
imagemagick inkscape jq kitty lazygit libreoffice mpv neovim nix-direnv
nix-index nix-output-monitor nix-tree nixfmt nodejs obs-studio pandoc
postgresql ripgrep rsync rustup shellcheck starship tmux tree unzip uv
vim vlc vscode wget wezterm xclip yazi zip zoxide zsh
`
    .trim()
    .split(/\s+/),
);

export function analyze(text, entries = []) {
  if (new TextEncoder().encode(text).length > MAX_BYTES) {
    throw new Error("File too large. Choose a closure smaller than 8 MiB.");
  }

  // Parse complete lines, deduplicate identical paths and reject mixed systems.
  const lines = text.split("\n");
  if (lines.length > MAX_LINES) {
    throw new Error("Too many lines. Supply a single system closure.");
  }
  const paths = new Map();
  const roots = new Set();
  let skipped = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    const match = STORE.exec(line);
    if (!match && !HASH.test(line)) {
      skipped++;
      continue;
    }
    const [, hash, name] = match ?? [line, line, ""];
    if (name.endsWith(".drv")) {
      skipped++;
      continue;
    }
    paths.set(line, { hash, name });
    if (name.startsWith("nixos-system-")) {
      roots.add(line);
    }
  }
  if (!paths.size) {
    throw new Error(
      "No Nix store paths found. Use the command above and try again.",
    );
  }
  if (roots.size > 1) {
    throw new Error(
      "Multiple NixOS systems found. Export a single generation.",
    );
  }

  const root = paths.get([...roots][0])?.name ?? "";
  const [, host, release] = SYSTEM.exec(root) ?? [];
  const catalog = new Map(entries.map((entry) => [entry.hash, entry]));
  const findings = new Map();
  const conflicts = new Set();

  // Combine duplicate unit and hash evidence. Do not resolve conflicting values by order.
  function record(key, value, kind, evidence) {
    const previous = findings.get(key);
    if (previous && previous.value !== value) {
      conflicts.add(key);
      return;
    }
    if (!previous || kind === "hash") {
      findings.set(key, {
        key,
        value,
        kind,
        evidence,
        selected: kind !== "package",
      });
    }
  }
  for (const [line, { hash, name }] of paths) {
    if (host && name === root) {
      record(HOSTNAME, host, "name", line);
    }
    const hit = catalog.get(hash);
    if (hit) {
      record(hit.key, hit.value, "hash", line);
      continue;
    }

    const unit = /^unit-(.+)\.(service|socket)$/.exec(name)?.[1];
    if (services.has(unit)) {
      record(services.get(unit), true, "unit", line);
      continue;
    }

    const pkg = /^(.+?)-[0-9][A-Za-z0-9.+_-]*$/.exec(name)?.[1];
    if (packages.has(pkg)) {
      record(pkg, null, "package", line);
    }
  }
  for (const key of conflicts) {
    findings.delete(key);
  }
  const items = [...findings.values()].sort((a, b) =>
    a.key.localeCompare(b.key),
  );
  return {
    host,
    release,
    items,
    paths: paths.size,
    skipped,
    conflicts: [...conflicts],
    root,
  };
}

export function render(report) {
  // Use literal booleans and strings. The release does not determine stateVersion.
  const selected = report.items.filter((item) => item.selected);
  const attrs = selected.filter((item) => item.kind !== "package");
  const pkgs = selected.filter((item) => item.kind === "package");
  const lines = [
    "# Inferred by nixray. Review before importing, especially network services.",
    pkgs.length ? "{ pkgs, ... }:" : "{ ... }:",
    "{",
  ];
  for (const { key, value } of attrs) {
    lines.push(`  ${key} = ${JSON.stringify(value)};`);
  }
  if (pkgs.length) {
    if (attrs.length) {
      lines.push("");
    }
    lines.push("  environment.systemPackages = [");
    for (const { key } of pkgs) {
      lines.push(`    pkgs.${key}`);
    }
    lines.push("  ];");
  }
  return [...lines, "}", ""].join("\n");
}
