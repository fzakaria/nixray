// A closure can contain several versions. A package path proves presence,
// not which version is running or whether the user explicitly installed it.
const software = new Map(
  Object.entries({
    nix: "Nix",
    systemd: "systemd",
    glibc: "glibc",
    gcc: "GCC",
    openssl: "OpenSSL",
    openssh: "OpenSSH",
    gnupg: "GnuPG",
    sudo: "sudo",
    curl: "curl",
    bash: "Bash",
    vim: "Vim",
    neovim: "Neovim",
    git: "Git",
    firefox: "Firefox",
    chromium: "Chromium",
    "gnome-shell": "GNOME Shell",
    "plasma-desktop": "Plasma",
    sway: "Sway",
    hyprland: "Hyprland",
    tailscale: "Tailscale",
    docker: "Docker",
    podman: "Podman",
    containerd: "containerd",
    "linux-firmware": "Linux firmware",
    microcodeIntel: "Intel microcode",
    nvidia: "NVIDIA driver",
    networkmanager: "NetworkManager",
    "wireguard-tools": "WireGuard tools",
    qemu: "QEMU",
    postgresql: "PostgreSQL",
    nginx: "nginx",
    nodejs: "Node.js",
    python3: "Python",
    "home-manager": "Home Manager",
    rustc: "Rust",
    go: "Go",
    tmux: "tmux",
    libvirt: "libvirt",
    pipewire: "PipeWire",
    bluez: "BlueZ",
    flatpak: "Flatpak",
  }),
);

const SHA = /[.]([0-9a-f]{7,40})(?:-dirty)?$/;
const BUILD = /^(\d\d\.\d\d)(?:pre\d*)?\.(\d{4})(\d\d)(\d\d)\./;
const VERSION = /^(.+?)-(\d[0-9A-Za-z.+]*(?:-\d+)?)$/;
const KERNEL = /^(?:initrd-)?linux-(\d+\.\d+(?:\.\d+)?)(?:-modules)?$/;
const HOST_ARCH =
  /^security-wrapper-.*-(x86_64|aarch64|i686|riscv64)-unknown-linux-/;
const USER = /^unit-home-manager-(.+)\.service$/;
const PRESENCE =
  "The closure includes this version. Other versions can coexist.";

export function fingerprint(report, sources, components = []) {
  const facts = new Map();
  const reference = new Map(components.map((c) => [c.hash, c]));
  function add(label, value, evidence, reason, kind = "name") {
    const id = label + "=" + value;
    if (!facts.has(id) || kind === "hash") {
      facts.set(id, { label, value, evidence, reason, kind });
    }
  }

  // Keep a label-derived commit separate from other nixpkgs sources in the closure.
  const short = report.release?.match(SHA)?.[1];
  const date = report.release?.match(BUILD);
  const root = report.rootPath ?? report.build?.evidence;
  if (report.kernel) {
    add(
      "Linux kernel",
      report.kernel.value,
      report.kernel.evidence,
      "The exact kernel output occurs in the input. The booted kernel is unknown.",
      "hash",
    );
  }
  if (report.build) {
    add(
      "NixOS build",
      report.build.release,
      report.build.evidence,
      "The digest matches the generated /etc/os-release file, including its BUILD_ID.",
      "hash",
    );
  }
  if (date) {
    add(
      "Version date",
      date.slice(2).join("-"),
      root,
      "The date is encoded in the NixOS version. It may predate the local build.",
    );
  }
  const trees = [];
  for (const [line, { name, hash }] of report.observations) {
    if (sources[hash]) {
      trees.push({ rev: sources[hash], line });
    }
    const component = reference.get(hash);
    if (component) {
      const reason =
        "The complete output digest matches the " +
        component.system +
        " package evaluated from the pinned nixpkgs.";
      add(component.label, component.value, line, reason, "hash");
      add("Package platform", component.system, line, reason, "hash");
    }
    if (!name) {
      continue;
    }
    const user = name.match(USER)?.[1];
    if (user) {
      add(
        "Home Manager user",
        user,
        line,
        "NixOS names the activation unit after the account.",
      );
      continue;
    }
    const arch = name.match(HOST_ARCH)?.[1];
    if (arch) {
      add(
        "Wrapper target",
        arch + "-linux",
        line,
        "The compiler target appears in the security wrapper's name.",
      );
      continue;
    }
    const kernel = name.match(KERNEL)?.[1];
    if (kernel) {
      add(
        "Linux kernel",
        kernel,
        line,
        "A kernel, initrd or module tree names this Linux release.",
      );
      continue;
    }
    const [, pkg, version] = name.match(VERSION) ?? [];
    if (software.has(pkg)) {
      add(software.get(pkg), version, line, PRESENCE);
    }
  }

  const aligned = trees.filter(({ rev }) => short && rev.startsWith(short));
  if (short && aligned.length !== 1) {
    add(
      "nixpkgs revision",
      short,
      root,
      "The suffix of the system version looks like a Git revision. Custom labels can override it.",
    );
  }
  for (const tree of trees) {
    const matches = aligned.length === 1 && aligned[0] === tree;
    const reason = matches
      ? "NixOS " +
        report.release +
        " ends in " +
        short +
        ". The store hash above identifies a known nixpkgs source whose commit starts with " +
        short +
        ". Only one source in the input fits both clues. A pin also requires a matching generated os-release file."
      : "The store hash above identifies a known nixpkgs source. A dependency may have pulled in this revision, so the primary system pin remains unconfirmed.";
    add(
      matches ? "nixpkgs revision" : "nixpkgs source",
      tree.rev,
      tree.line,
      reason,
      "hash",
    );
  }
  return [...facts.values()];
}
