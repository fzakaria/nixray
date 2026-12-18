// Every emitted option and package attribute comes from a local allowlist.
// The system label is a display hint. Settings require a full digest match.
export const MAX_BYTES = 8 * 1024 * 1024;
const MAX_LINES = 100000;
const STORE =
  /^\/nix\/store\/([0-9a-df-np-sv-z]{32})-([A-Za-z0-9+._?=-]{1,211})$/;
const HASH = /^[0-9a-df-np-sv-z]{32}$/;
const SYSTEM =
  /^nixos-system-([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)-(\d\d\.\d\d[\w.+-]*|test)$/i;
const HOSTNAME = "networking.hostName";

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
  let kernel;
  let manual;
  const findings = new Map();
  const conflicts = new Set();

  // Conflicting full matches must not depend on the input order.
  function record(key, value, evidence, proof) {
    const previous = findings.get(key);
    if (previous && JSON.stringify(previous.value) !== JSON.stringify(value)) {
      conflicts.add(key);
      return;
    }
    findings.set(key, { key, value, kind: "hash", evidence, proof });
  }
  for (const [line, { hash }] of paths) {
    if (hosts[hash]) {
      record(HOSTNAME, hosts[hash], line);
    }
    const hit = catalog.get(hash);
    if (hit?.manual) {
      manual = line;
    }
    if (hit?.release) {
      build = { release: hit.release, evidence: line };
    }
    if (hit?.kernel) {
      kernel = { value: hit.kernel, evidence: line };
    }
    if (hit?.key) {
      record(hit.key, hit.value, line);
    }
    for (const [key, value] of Object.entries(hit?.settings ?? {})) {
      record(key, value, line, hit.proof);
    }
    if (hit?.system && (hit.settings || hit.key || hit.release)) {
      record(
        PLATFORM,
        hit.system,
        line,
        "The reference NixOS file was evaluated for " + hit.system + ".",
      );
    }
    if (hit?.profile === "system") {
      const reason =
        "NixOS generates a Fish completion tree from system packages and extra completion inputs.";
      record("programs.fish.enable", true, line, reason);
      record("programs.fish.generateCompletions", true, line, reason);
    }
  }
  if (host && findings.has(HOSTNAME) && findings.get(HOSTNAME).value !== host) {
    conflicts.add(HOSTNAME);
  }
  for (const key of conflicts) {
    findings.delete(key);
  }
  const items = [...findings.values()].sort((a, b) =>
    a.key.localeCompare(b.key),
  );
  return {
    host: findings.get(HOSTNAME)?.value ?? host,
    rootPath: [...roots][0],
    observations: paths,
    release: label || build?.release,
    build,
    profiles,
    kernel,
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
  }
  return key + " = " + literal + ";";
}
