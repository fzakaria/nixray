import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../site/js/infer.js";
import { fingerprint } from "../site/js/facts.js";
import { renderFlake } from "../site/js/flake.js";

const hash = "a".repeat(32);
const revision = "f68407657ad294471eb4b2e65d193df26edf729f";
const path = (name) => "/nix/store/" + hash + "-" + name;
function decode(names) {
  const report = analyze(names.map(path).join("\n"));
  report.facts = fingerprint(report, { [hash]: revision });
  return report;
}

test("omit all unconfirmed inputs and name-only settings", () => {
  // Even an apparent system label and unit names cannot establish the recipes.
  const report = decode([
    "nixos-system-orbit-26.05.20261116.f684076",
    "unit-home-manager-alice.service",
    "hm_gitconfig",
    "unit-sshd.socket",
  ]);
  const flake = renderFlake(report);
  assert.doesNotMatch(
    flake,
    /inputs\.|alice|orbit|programs.git|openssh|pkgs.nixVersions|YOUR_USER|recovered/,
  );
});

test("wire a corroborated account without pinning Home Manager", () => {
  // A matching activation and completion aggregate identify the account. Only hash-backed settings belong in the home module.
  const report = analyze(
    [
      path("alice-fish-completions"),
      path("unit-home-manager-alice.service"),
      path("hm_gitconfig"),
      "b".repeat(32),
    ].join("\n"),
    [{ hash: "b".repeat(32), manual: true }],
  );
  report.facts = fingerprint(report, {});
  const flake = renderFlake(report);
  assert.match(
    flake,
    /home-manager.users\."alice" = self.homeModules.default;/,
  );
  assert.doesNotMatch(flake, /inputs.home-manager|programs.git|stateVersion =/);
});

test("preserve anonymous Home Manager matches without inventing accounts", () => {
  // Hash-only inputs identify package attributes but cannot name the account.
  const report = analyze(hash, [
    { hash, profile: "home", name: "ripgrep-15", attr: "ripgrep" },
  ]);
  const flake = renderFlake(report);
  assert.match(flake, /home.packages = with pkgs; \[ ripgrep \];/);
  assert.match(flake, /programs.fish.generateCompletions = true;/);
  assert.match(flake, /homeModules.default/);
  assert.doesNotMatch(flake, /^\s*home-manager.users/m);
});

test("do not assign one user's files to another", () => {
  // Multiple users and untrusted names keep the Home Manager binding commented out.
  for (const accounts of [["alice", "bob"], ["bad+name"]]) {
    const report = decode(
      accounts.map((name) => "unit-home-manager-" + name + ".service"),
    );
    const flake = renderFlake(report);
    assert.doesNotMatch(flake, /^\s*home-manager.users|bad\+name/m);
  }
});

test("explain how two independent inputs identify the pin", () => {
  // Show the short commit and both paths, including the matching source digest.
  const report = decode(["nixos-system-orbit-26.05.20261116.f684076"]);
  const match = report.facts.find((f) => f.label === "nixpkgs revision");
  assert.match(match.reason, /f684076/);
  assert.match(match.reason, /26.05.20261116/);
});

test("omit candidate revisions even for a matching manual and script", () => {
  // Reproducing an output cannot identify a unique repository revision.
  const manual = analyze(hash, [
    { hash, manual: true, nixPackage: "unstable" },
  ]);
  const flake = renderFlake(manual);
  assert.match(flake, /manual.manpages.enable = true;/);
  assert.doesNotMatch(flake, /inputs\.|unstable|github:|YOUR_USER|recovered/);
});

test("keep name guesses out of the decoded settings too", () => {
  // Remove speculative settings at the source so another consumer cannot emit them.
  const report = decode([
    "unit-home-manager-alice.service",
    "hm_gitconfig",
    "unit-sshd.socket",
    "unit-docker.service",
    "etc-zshenv",
  ]);
  assert.deepEqual(report.items, []);
});
