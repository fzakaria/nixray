import { analyze, render, MAX_BYTES } from "./infer.js";
import { entries, revision } from "./catalog.js";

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
  package: "Package",
};
const example = [
  "nixos-system-orbit-26.05.20261116.f684076",
  "unit-docker.service",
  "unit-tailscaled.service",
  "unit-sshd.socket",
  "locale.conf",
  "git-2.53.0",
  "ripgrep-15.1.0",
  "neovim-0.11.5",
  "hello-2.12.3",
]
  .map((name, index) => {
    // The sample includes two catalog matches among synthetic path names.
    let hash = String(index).padStart(32, "0");
    if (name === "locale.conf") {
      hash = entries.find((x) => x.value === "en_US.UTF-8").hash;
    }
    if (name === "unit-sshd.socket") {
      hash = entries.find((x) => x.key === "services.openssh.enable").hash;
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
byId("copy-code").onclick = () => copy(byId("code"));

byId("download").onclick = () => {
  const file = new Blob([byId("code").textContent], {
    type: "text/plain;charset=utf-8",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "configuration.nix";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), revokeDelay);
};

function showModule(report) {
  // Render from the current checkboxes. Text nodes keep evidence out of HTML.
  const code = byId("code");
  code.replaceChildren();
  for (const token of render(report).split(/(#[^\n]*|"[^"]*"|\btrue\b)/g)) {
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
  const count = report.items.filter((item) => item.selected).length;
  byId("selected").textContent = count + " selected";
  byId("download").disabled = byId("copy-code").disabled = !count;
}

function row(item, report) {
  const line = document.createElement("div");
  line.className = "row";
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.checked = item.selected;
  toggle.setAttribute("aria-label", "Include " + item.key);
  toggle.onchange = () => {
    item.selected = toggle.checked;
    showModule(report);
  };
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = item.key;
  const evidence = document.createElement("code");
  evidence.className = "evidence";
  evidence.textContent = item.evidence;
  details.append(summary, evidence);
  const label = document.createElement("span");
  label.className = "kind";
  label.textContent = kinds[item.kind];
  line.append(toggle, details, label);
  return line;
}

function load(input, source) {
  ++readId;
  let report;
  try {
    report = analyze(input, entries);
  } catch (error) {
    byId("error").textContent = error.message;
    return;
  }

  // Discard the full input once the report contains the evidence it needs.
  textarea.value = "";
  byId("error").textContent = "";
  byId("machine").textContent = report.host || "System closure";
  byId("stats").textContent = [
    source,
    report.release && "NixOS " + report.release,
    report.paths.toLocaleString() + " paths",
    report.skipped && report.skipped + " lines skipped",
  ]
    .filter(Boolean)
    .join(" · ");
  const warnings = [];
  if (!report.root) {
    warnings.push("No system name found. Results may be partial.");
  }
  if (report.conflicts.length) {
    warnings.push(
      "Conflicting matches omitted for " + report.conflicts.join(", ") + ".",
    );
  }
  if (!report.items.length) {
    warnings.push(
      "No recognized settings or packages. Try a full NixOS system closure.",
    );
  }
  byId("notice").textContent = warnings.join(" ");
  const settings = byId("settings");
  const packages = byId("packages");
  settings.replaceChildren();
  packages.replaceChildren();
  for (const item of report.items) {
    const target = item.kind === "package" ? packages : settings;
    target.append(row(item, report));
  }
  const count = packages.childElementCount;
  byId("count").textContent = count;
  byId("candidates").hidden = !count;
  byId("candidates").open = !settings.childElementCount;
  showModule(report);
  byId("start").hidden = true;
  byId("results").hidden = false;
  byId("machine").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

byId("reset").onclick = () => {
  ++readId;
  for (const id of [
    "settings",
    "packages",
    "code",
    "machine",
    "stats",
    "notice",
    "selected",
    "count",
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
