import { analyze, assignment, MAX_BYTES } from "./infer.js";
import { homeFor, renderFlake } from "./flake.js";
import {
  components,
  entries,
  revision,
  homeRevision,
  unstableRevision,
} from "./catalog.js";

import { hosts, sources } from "./lookup.js";
import { fingerprint } from "./facts.js";

const byId = (id) => document.getElementById(id);
const textarea = document.querySelector("textarea");
const command = "nix-store -qR /run/current-system";
const fileCommand = command + " > closure.txt";
const feedbackTime = 2300;
const revokeDelay = 1000;
const kinds = {
  name: "System",
  hash: "Hash",
  unit: "Unit",
  file: "File",
};
// Illustrative paths with real digests for the small files and reference packages.
const example = [
  "nixos-system-yje-26.05.20261116.f684076",
  "unit-docker.service",
  "unit-tailscaled.service",
  "unit-sshd.socket",
  "locale.conf",
  "etc-hostname",
  "source",
  "initrd-linux-6.18.67",
  "unit-home-manager-alice.service",
  "hm_gitconfig",
  "etc-os-release",
  "security-wrapper-su-x86_64-unknown-linux-musl",
  "unit-nix-gc.timer",
  "system_fish-completions",
  "alice-fish-completions",
  "git-2.54.0_fish-completions",
  "ripgrep-15.1.0-fish-completions",
  "git-2.54.0",
  "neovim-0.11.5",
  "hello-2.12.3",
]
  .map((name, index) => {
    let hash = String(index).padStart(32, "0");
    if (name === "locale.conf") {
      hash = entries.find((x) => x.value === "en_US.UTF-8").hash;
    }
    if (name === "unit-sshd.socket") {
      hash = entries.find((x) => x.key === "services.openssh.enable").hash;
    }
    if (name === "etc-hostname") {
      hash = Object.keys(hosts).find((key) => hosts[key] === "yje");
    }
    if (name === "unit-nix-gc.timer") {
      hash = entries.find(
        (x) => x.settings?.["nix.gc.dates"]?.[0] === "weekly",
      ).hash;
    }
    const completion = entries.find(
      (x) =>
        x.profile &&
        name ===
          x.name + (x.profile === "system" ? "_" : "-") + "fish-completions",
    );
    if (completion) {
      hash = completion.hash;
    }
    if (name === "etc-os-release") {
      hash = entries.find((x) => x.release).hash;
    }
    if (name === "source") {
      hash = Object.keys(sources).find((key) => sources[key] === revision);
    }
    return "/nix/store/" + hash + "-" + name;
  })
  .join("\n");
let feedback;
let readId = 0;
byId("revision").textContent = revision.slice(0, 7);
byId("about").onclick = () => byId("help").showModal();

// Follow the OS until the visitor switches theme for the current page.
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  byId("theme")
    .querySelector("use")
    .setAttribute("href", theme === "dark" ? "#sun" : "#moon");
}
setTheme(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
byId("theme").onclick = () =>
  setTheme(
    document.documentElement.dataset.theme === "dark" ? "light" : "dark",
  );

function notify(message) {
  clearTimeout(feedback);
  byId("status").textContent = message;
  feedback = setTimeout(() => {
    byId("status").textContent = "";
  }, feedbackTime);
}

async function copy(node) {
  try {
    await navigator.clipboard.writeText(node.textContent);
    notify("Copied to clipboard");
  } catch {
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    notify("Text selected. Use your browser's Copy command.");
  }
}
byId("copy-command").onclick = () => copy(byId("command"));
byId("copy-input").onclick = () => copy(byId("decoder-input"));
byId("copy-code").onclick = () => copy(byId("code"));

byId("download").onclick = () => {
  const file = new Blob([byId("code").textContent], {
    type: "text/plain;charset=utf-8",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "flake.nix";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), revokeDelay);
};

function showFlake(report) {
  // Use text nodes to keep the input out of HTML.
  const code = byId("code");
  code.replaceChildren();
  code.parentElement.scrollTo(0, 0);
  const flake = renderFlake(report, {
    revision,
    homeRevision,
    unstableRevision,
  });
  for (const token of flake.split(/(#[^\n]*|"[^"]*"|\btrue\b)/g)) {
    const span = document.createElement("span");
    if (token.startsWith("#")) {
      span.className = "comment";
    }
    if (token.startsWith('"') || token === "true") {
      span.className = "value";
    }
    span.textContent = token;
    code.append(span);
  }
  const count = report.items.length + report.home.items.length;
  byId("total").textContent = count + (count === 1 ? " setting" : " settings");
  byId("download").disabled = byId("copy-code").disabled =
    !count && !report.home.enabled && !report.release;
}

function traceStep(label, code, explanation) {
  const step = document.createElement("li");
  const title = document.createElement("strong");
  title.textContent = label;
  step.append(title);
  if (code) {
    step.append(code);
  }
  if (explanation) {
    step.append(document.createTextNode(explanation));
  }
  return step;
}

function snippet(text) {
  const code = document.createElement("code");
  code.textContent = text;
  return code;
}

function narrowing(digest) {
  // Count distinct names at each prefix length across both architectures.
  let candidates = Object.keys(hosts);
  const list = document.createElement("div");
  list.className = "narrowing";
  for (let n = 1; n <= digest.length; n++) {
    const part = digest.slice(0, n);
    candidates = candidates.filter((hash) => hash.startsWith(part));
    const count = new Set(candidates.map((hash) => hosts[hash])).size;
    const step = document.createElement("span");
    const number = document.createElement("strong");
    number.textContent = count.toLocaleString();
    step.append(snippet(part), number);
    list.append(step);
    if (count === 1) {
      break;
    }
  }
  return list;
}

function explain(item) {
  // Highlight the exact part of the input used by the decoder.
  const { key, value, kind, evidence } = item;
  const steps = document.createElement("ol");
  steps.className = "trace";
  const path = snippet("");
  const fragment =
    kind === "hash"
      ? evidence.replace("/nix/store/", "").split("-")[0]
      : kind === "name"
        ? value
        : kind === "file"
          ? evidence.slice(evidence.indexOf("-") + 1)
          : evidence.split("-unit-")[1];
  const offset =
    kind === "name"
      ? evidence.indexOf("nixos-system-") + "nixos-system-".length
      : evidence.lastIndexOf(fragment);
  const mark = document.createElement("mark");
  mark.textContent = fragment;
  path.append(
    evidence.slice(0, offset),
    mark,
    evidence.slice(offset + fragment.length),
  );
  steps.append(
    traceStep(evidence.startsWith("/") ? "Store path" : "Store digest", path),
  );

  // Only a matching recipe supports a claim about the digest.
  if (kind === "name") {
    steps.append(
      traceStep(
        "System name",
        null,
        "NixOS usually puts the hostname between nixos-system- and the release. A custom system name can change that.",
      ),
    );
  } else if (kind === "file") {
    steps.append(
      traceStep(
        "Generated file",
        null,
        item.proof ??
          "NixOS normally generates this file when " +
            key +
            " is enabled. A custom module could produce the same name.",
      ),
    );
  } else if (kind === "unit") {
    steps.append(
      traceStep(
        "Unit name",
        null,
        `Enabling this option normally generates ${fragment}. A custom unit can have the same name, so this is a guess.`,
      ),
    );
  } else if (key === "networking.hostName") {
    steps.append(
      traceStep(
        "Hostnames still possible",
        narrowing(fragment),
        "Each extra character rules out more of the 18,278 lowercase names in the index.",
      ),
    );
    steps.append(
      traceStep(
        "Matching recipe",
        snippet(
          'pkgs.writeText "etc-hostname" ' + JSON.stringify(value + "\n"),
        ),
        "The complete hash matches the hostname file, including its trailing newline.",
      ),
    );
  } else if (item.proof) {
    steps.append(
      traceStep(
        "Matching output",
        snippet(item.proof),
        "The reference derivation produced the same 32-character digest. Defaults can yield the same result as explicit options.",
      ),
    );
  } else if (typeof value === "string") {
    const [name, text] =
      key === "i18n.defaultLocale"
        ? ["locale.conf", `LANG=${value}\n\n`]
        : ["vconsole.conf", `KEYMAP=${value}\n\n`];
    const recipe = `pkgs.writeText "${name}" ${JSON.stringify(text)}`;
    steps.append(
      traceStep(
        "Matching recipe",
        snippet(recipe),
        `Nix evaluated this recipe at build time. All 32 hash characters match, even without the file name.`,
      ),
    );
  } else {
    steps.append(
      traceStep(
        "Matching unit",
        null,
        `With ${key} enabled, our reference NixOS system produced a unit with the same 32-character hash. This identifies the unit even without its name.`,
      ),
    );
  }
  steps.append(traceStep("Inferred setting", snippet(assignment(item))));
  return steps;
}

function row(item) {
  const details = document.createElement("details");
  details.className = "row";
  const summary = document.createElement("summary");
  const label = document.createElement("span");
  label.className = "kind";
  label.textContent = kinds[item.kind];
  summary.append(label, document.createTextNode(item.key));
  details.append(summary, explain(item));
  return details;
}

const priorities = [
  "nixpkgs revision",
  "nixpkgs source",
  "Linux kernel",
  "Home Manager user",
  "Wrapper target",
  "Package platform",
  "Version date",
  "Nix",
  "systemd",
];
function factRow(fact) {
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  const value = snippet(fact.value);
  const reason = document.createElement("p");
  reason.textContent = fact.reason;
  summary.append(fact.label, value);
  details.append(summary, snippet(fact.evidence), reason);
  return details;
}

function showFingerprint(facts) {
  const priority = (f) => priorities.indexOf(f.label);
  const primary = facts
    .filter((f) => priority(f) >= 0)
    .sort((a, b) => priority(a) - priority(b));
  const visible = primary.slice(0, 4);
  const rest = facts
    .filter((f) => !visible.includes(f))
    .sort((a, b) => a.label.localeCompare(b.label));
  byId("identity").hidden = !facts.length;
  byId("facts").replaceChildren(...visible.map(factRow));
  byId("inventory").hidden = !rest.length;
  byId("inventory").open = !visible.length;
  byId("more").textContent = "More evidence (" + rest.length + ")";
  byId("versions").replaceChildren(...rest.map(factRow));
}

function showProfiles(profiles) {
  // Keep large closures as two text blocks. Each row pairs an input with its evidence.
  const panel = byId("profiles");
  const lists = byId("profile-lists");
  lists.replaceChildren();
  for (const [group, title] of [
    ["system", "NixOS"],
    ["home", "Home Manager"],
  ]) {
    const packages = profiles[group];
    if (!packages.length) {
      continue;
    }
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const matched = packages.filter((p) => p.kind === "hash").length;
    summary.textContent =
      title +
      " · " +
      packages.length +
      (packages.length === 1 ? " input (" : " inputs (") +
      matched +
      " by hash)";
    const lines = document.createElement("pre");
    lines.tabIndex = 0;
    lines.textContent = packages
      .map(
        (pkg) =>
          pkg.name +
          "  " +
          (pkg.kind === "hash" ? "[hash]" : "[name]") +
          "\n" +
          pkg.evidence,
      )
      .join("\n\n");
    details.append(summary, lines);
    lists.append(details);
  }
  panel.hidden = !lists.childElementCount;
}

function decode(input) {
  const report = analyze(input, entries, hosts);
  report.input = [...report.observations.keys()].join("\n");
  report.facts = fingerprint(report, sources, components);
  report.home = homeFor(report);
  return report;
}

function load(input, source) {
  ++readId;
  let full;
  try {
    full = decode(input);
  } catch (error) {
    byId("error").textContent = error.message;
    return;
  }

  // Analyze only bare digests for the comparison. Keep the accepted lines for inspection.
  const paths = [...full.observations.values()];
  const named = paths.some((item) => item.name);
  const bare = named ? decode(paths.map((item) => item.hash).join("\n")) : full;
  delete full.observations;
  delete bare.observations;
  const strip = byId("strip");
  strip.hidden = !named;
  strip.textContent = "Strip path names";
  let hide = false;
  strip.onclick = () => {
    hide = !hide;
    strip.textContent = hide ? "Restore names" : "Strip path names";
    showResult(hide ? bare : full, hide ? "Hashes only" : source);
  };
  textarea.value = "";
  byId("error").textContent = "";
  showResult(full, named ? source : "Hashes only");
}

function showResult(report, source) {
  const input = byId("decoder-input");
  input.textContent = report.input;
  input.parentElement.scrollTo(0, 0);
  const label =
    source === "Hashes only" ? "32-character hashes" : "store paths";
  byId("input-label").textContent = "Decoder input · " + label;
  showFingerprint(report.facts);
  showProfiles(report.profiles);
  byId("machine").textContent = report.host || "System closure";
  byId("stats").textContent = [
    source,
    report.release && "NixOS " + report.release,
    report.paths.toLocaleString() +
      (source === "Hashes only" ? " hashes" : " paths"),
    report.skipped && report.skipped + " lines skipped",
  ]
    .filter(Boolean)
    .join(" · ");
  const warnings = [];
  if (!report.root && source !== "Hashes only") {
    warnings.push("No system name found. Results may be partial.");
  }
  if (report.conflicts.length) {
    warnings.push(
      "Conflicting matches omitted for " + report.conflicts.join(", ") + ".",
    );
  }
  if (!report.items.length && !report.facts.length && !report.home.enabled) {
    warnings.push("No recognized settings. Try a full NixOS system closure.");
  }
  byId("notice").textContent = warnings.join(" ");
  const settings = byId("settings");
  // The hostname trace shows how each digest character narrows the search.
  const hashes = report.items.filter((item) => item.kind === "hash");
  hashes.sort(
    (a, b) =>
      Number(b.key === "networking.hostName") -
      Number(a.key === "networking.hostName"),
  );
  const names = report.items.filter((item) => item.kind !== "hash");
  const counts = [];
  if (hashes.length) {
    counts.push(hashes.length + " from hashes alone");
  }
  if (names.length) {
    counts.push(names.length + " from path names");
  }
  byId("breakdown").textContent = counts.length
    ? counts.join(" · ") + ". Expand any setting to trace it back."
    : "Package names alone cannot identify your configuration.";
  settings.replaceChildren(...[...hashes, ...names].map(row));
  if (settings.firstElementChild) {
    settings.firstElementChild.open = true;
  }
  const home = byId("home-settings");
  home.replaceChildren(...report.home.items.map(row));
  byId("home-evidence").hidden = !report.home.enabled;
  byId("home-label").textContent = report.home.user
    ? "Home Manager · " + report.home.user
    : "Home Manager · unknown account";
  byId("home-note").textContent = report.home.user
    ? "The activation unit names this account. Generated files suggest the options below."
    : "The closure does not identify a unique account. The flake leaves the user binding commented out.";
  showFlake(report);
  byId("start").hidden = true;
  byId("results").hidden = false;
  byId("machine").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

byId("reset").onclick = () => {
  ++readId;
  byId("strip").onclick = null;
  for (const id of [
    "decoder-input",
    "profile-lists",
    "home-settings",
    "home-label",
    "home-note",
    "facts",
    "versions",
    "more",
    "settings",
    "code",
    "machine",
    "stats",
    "notice",
    "total",
    "breakdown",
  ]) {
    byId(id).replaceChildren();
  }
  byId("results").hidden = true;
  byId("start").hidden = false;
  byId("file-tab").click();
  byId("file-tab").focus({ preventScroll: true });
  window.scrollTo(0, 0);
};

function mode(tab) {
  ++readId;
  const paste = tab === "paste";
  byId("file-tab").setAttribute("aria-pressed", String(!paste));
  byId("paste-tab").setAttribute("aria-pressed", String(paste));
  byId("drop").hidden = paste;
  byId("paste-area").hidden = !paste;
  byId("error").textContent = "";
  byId("command").textContent = paste ? command : fileCommand;
  byId("prompt").textContent = paste
    ? "Run this command and paste the output below."
    : "Run this command on your NixOS machine.";
  if (paste) {
    textarea.focus();
  }
}
byId("file-tab").onclick = () => mode("file");
byId("paste-tab").onclick = () => mode("paste");
byId("analyze").onclick = () => load(textarea.value, "Pasted paths");
byId("example").onclick = () => load(example, "Example");

async function read(files) {
  // Only the latest read may change the report.
  const request = ++readId;
  if (files.length !== 1) {
    byId("error").textContent = "Choose one closure file.";
    return;
  }
  const [file] = files;
  if (file.size > MAX_BYTES) {
    byId("error").textContent = "File too large. Choose a file up to 8 MiB.";
    return;
  }
  try {
    const text = await file.text();
    if (request === readId) {
      load(text, file.name);
    }
  } catch {
    if (request === readId) {
      byId("error").textContent =
        "Could not read the file. Try pasting the paths.";
    }
  }
}
const picker = byId("file-input");
const drop = byId("drop");
drop.onclick = () => picker.click();
picker.onchange = () => {
  read(picker.files);
  picker.value = "";
};
drop.ondragover = (event) => {
  event.preventDefault();
  drop.classList.add("active");
};
drop.ondragleave = () => drop.classList.remove("active");
drop.ondrop = (event) => {
  event.preventDefault();
  drop.classList.remove("active");
  read(event.dataTransfer.files);
};
