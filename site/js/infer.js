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
    "gnome-session-monitor": "services.desktopManager.gnome.enable",
    firewall: "networking.firewall.enable",
    "rtkit-daemon": "security.rtkit.enable",
    wireplumber: "services.pipewire.wireplumber.enable",
    polkit: "security.polkit.enable",
    "systemd-timesyncd": "services.timesyncd.enable",
    "cups-browsed": "services.printing.browsed.enable",
    sshd: "services.openssh.enable",
    "sshd-": "services.openssh.enable",
    tailscaled: "services.tailscale.enable",
    docker: "virtualisation.docker.enable",
    NetworkManager: "networking.networkmanager.enable",
    "avahi-daemon": "services.avahi.enable",
    bluetooth: "hardware.bluetooth.enable",
    cups: "services.printing.enable",
    fprintd: "services.fprintd.enable",
    "fwupd-refresh": "services.fwupd.enable",
    pcscd: "services.pcscd.enable",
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

// A service can be started manually. Only a timer implies a schedule.
const artifacts = new Map(
  Object.entries({
    "unit-docker-prune.timer": "virtualisation.docker.autoPrune.enable",
    "unit-nix-gc.timer": "nix.gc.automatic",
    "unit-nix-optimise.timer": "nix.optimise.automatic",
    "unit-fstrim.timer": "services.fstrim.enable",
    "unit-logrotate.timer": "services.logrotate.enable",
    "etc-zshenv": "programs.zsh.enable",
    "nixos-env-preinit.fish": "programs.fish.enable",
    "gdm-password.pam": "services.displayManager.gdm.enable",
    "xserver.conf": "services.xserver.enable",
    "graphics-driver.conf": "hardware.graphics.enable",
    "etc-alsa-conf.d-49-pipewire-modules.conf": "services.pipewire.alsa.enable",
  }),
);
const WRAPPER =
  /^security-wrapper-(.+)-(x86_64|aarch64|i686|riscv64)-unknown-linux-/;
const wrappers = new Map(
  Object.entries({
    sudo: "security.sudo.enable",
    noisetorch: "programs.noisetorch.enable",
    "gnome-keyring-daemon": "services.gnome.gnome-keyring.enable",
  }),
);
const PLATFORM = "nixpkgs.hostPlatform";
const SYSTEM_SUFFIX = "_fish-completions";
const HOME_SUFFIX = "-fish-completions";
const SYSTEM_GROUP = "system" + SYSTEM_SUFFIX;

// Fish builds one completion output per input package and one aggregate.
// The separator distinguishes NixOS from Home Manager, even for the same package.
function profilesFor(paths, catalog) {
  const names = new Set([...paths.values()].map((x) => x.name));
  const aggregates = new Set();
  for (const name of names) {
    const account = /^unit-home-manager-(.+)\.service$/.exec(name)?.[1];
    if (account && names.has(account + HOME_SUFFIX)) {
      aggregates.add(account + HOME_SUFFIX);
    }
  }
  const groups = { system: new Map(), home: new Map() };
  for (const [line, { hash, name }] of paths) {
    const hit = catalog.get(hash);
    if (hit?.profile) {
      groups[hit.profile].set(hit.name, {
        name: hit.name,
        attr: hit.attr,
        kind: "hash",
        evidence: line,
      });
      continue;
    }
    if (aggregates.has(name) || name === SYSTEM_GROUP) {
      continue;
    }
    let profile;
    if (names.has(SYSTEM_GROUP) && name.endsWith(SYSTEM_SUFFIX)) {
      profile = "system";
    } else if (aggregates.size && name.endsWith(HOME_SUFFIX)) {
      profile = "home";
    } else {
      continue;
    }
    const suffix = profile === "system" ? SYSTEM_SUFFIX : HOME_SUFFIX;
    const pkg = name.slice(0, -suffix.length);
    if (pkg && !groups[profile].has(pkg)) {
      groups[profile].set(pkg, { name: pkg, kind: "file", evidence: line });
    }
  }
  const sorted = (group) =>
    [...group.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { system: sorted(groups.system), home: sorted(groups.home) };
}

export function analyze(text, entries = [], hosts = {}) {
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
  const [, host, label] = SYSTEM.exec(root) ?? [];
  const catalog = new Map(entries.map((entry) => [entry.hash, entry]));
  const profiles = profilesFor(paths, catalog);
  let build;
  let nixPackage;
  let manual;
  const findings = new Map();
  const conflicts = new Set();

  // Combine duplicate unit and hash evidence. Do not resolve conflicting values by order.
  function record(key, value, kind, evidence, proof) {
    const previous = findings.get(key);
    if (previous && JSON.stringify(previous.value) !== JSON.stringify(value)) {
      conflicts.add(key);
      return;
    }
    if (!previous || kind === "hash") {
      findings.set(key, {
        key,
        value,
        kind,
        evidence,
        proof,
      });
    }
  }
  for (const [line, { hash, name }] of paths) {
    if (host && name === root) {
      record(HOSTNAME, host, "name", line);
    }
    if (hosts[hash]) {
      record(HOSTNAME, hosts[hash], "hash", line);
    }
    const hit = catalog.get(hash);
    if (hit?.manual) {
      manual = line;
    }
    if (hit?.nixPackage) {
      nixPackage = hit.nixPackage;
    }
    if (hit?.release) {
      build = { release: hit.release, evidence: line };
    }
    if (hit?.kernel) {
      record(
        "boot.kernelPackages",
        "linuxPackages_latest",
        "hash",
        line,
        "Linux " +
          hit.kernel +
          " matches pkgs.linuxPackages_latest.kernel at the reference revision. Another kernel may also be present.",
      );
    }
    if (hit?.key) {
      record(hit.key, hit.value, "hash", line);
    }
    for (const [key, value] of Object.entries(hit?.settings ?? {})) {
      record(key, value, "hash", line, hit.proof);
    }
    if (hit?.system && (hit.settings || hit.key || hit.release)) {
      record(
        PLATFORM,
        hit.system,
        "hash",
        line,
        "The reference NixOS file was evaluated for " + hit.system + ".",
      );
    }
    if (hit?.profile === "system" || name === SYSTEM_GROUP) {
      const kind = hit?.profile === "system" ? "hash" : "file";
      const reason =
        "NixOS generates a Fish completion tree from system packages and extra completion inputs.";
      record("programs.fish.enable", true, kind, line, reason);
      record("programs.fish.generateCompletions", true, kind, line, reason);
    }
    if (hit) {
      continue;
    }
    const wrapper = WRAPPER.exec(name);
    if (wrapper) {
      record(
        PLATFORM,
        wrapper[2] + "-linux",
        "file",
        line,
        "The NixOS wrapper name contains the compiler target.",
      );
      if (wrappers.has(wrapper[1])) {
        record(wrappers.get(wrapper[1]), true, "file", line);
      }
    }
    if (artifacts.has(name)) {
      record(artifacts.get(name), true, "file", line);
    }

    const unit = /^unit-(.+)\.(service|socket)$/.exec(name)?.[1];
    if (services.has(unit)) {
      record(services.get(unit), true, "unit", line);
      continue;
    }
  }
  for (const key of conflicts) {
    findings.delete(key);
  }
  const items = [...findings.values()].sort((a, b) =>
    a.key.localeCompare(b.key),
  );
  return {
    host: findings.get(HOSTNAME)?.value,
    rootPath: [...roots][0],
    observations: paths,
    release: label || build?.release,
    build,
    profiles,
    nixPackage,
    manual,
    items,
    paths: paths.size,
    skipped,
    conflicts: [...conflicts],
    root,
  };
}

// Render expressions only for trusted catalog entries. Store names never supply code.
export function assignment({ key, value }) {
  let literal = JSON.stringify(value);
  if (Array.isArray(value)) {
    literal = "[ " + value.map((v) => JSON.stringify(v)).join(" ") + " ]";
  } else if (key === "console.font") {
    literal = '"${pkgs.terminus_font}/share/consolefonts/' + value + '"';
  } else if (key === "boot.kernelPackages") {
    literal = "pkgs." + value;
  }
  return key + " = " + literal + ";";
}

export function render(report) {
  const lines = [
    "# Inferred by nixray. Review before importing, especially network services.",
  ];
  if (report.release) {
    lines.push("# NixOS " + report.release);
  }
  const pin = report.facts?.find(
    (f) => f.label === "nixpkgs revision" && /^[0-9a-f]{40}$/.test(f.value),
  );
  if (pin) {
    lines.push(
      '# inputs.nixpkgs.url = "github:NixOS/nixpkgs/' + pin.value + '";',
    );
  }

  // Modules and defaults also contribute packages. Preserve exact matches as hints.
  for (const [profile, label] of [
    ["system", "environment.systemPackages"],
    ["home", "home.packages"],
  ]) {
    const attrs = report.profiles[profile]
      .map((pkg) => pkg.attr)
      .filter(Boolean);
    if (attrs.length) {
      lines.push("# Fish completion inputs, including module defaults");
      lines.push(
        "# " +
          label +
          " = with pkgs; [ " +
          [...new Set(attrs)].sort().join(" ") +
          " ];",
      );
    }
  }
  const needsPkgs = report.items.some((item) =>
    ["console.font", "boot.kernelPackages"].includes(item.key),
  );
  lines.push(needsPkgs ? "{ pkgs, ... }:" : "{ ... }:", "{");
  for (const item of report.items) {
    lines.push("  " + assignment(item));
  }
  return [...lines, "}", ""].join("\n");
}
