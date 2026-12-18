import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../site/js/infer.js";
import { fingerprint } from "../site/js/facts.js";
import { renderFlake } from "../site/js/flake.js";

const hash = "a".repeat(32);
const revision = "f68407657ad294471eb4b2e65d193df26edf729f";
const references = {
  revision,
  homeRevision: "b".repeat(40),
  unstableRevision: "c".repeat(40),
};
const path = (name) => "/nix/store/" + hash + "-" + name;
function decode(names) {
  const report = analyze(names.map(path).join("\n"));
  report.facts = fingerprint(report, { [hash]: revision });
  return report;
}

test("wire a single account into the same flake as NixOS", () => {
  // Check the source pin, inline modules and account binding without guessing a state version.
  const report = decode([
    "nixos-system-orbit-26.05.20261116.f684076",
    "unit-home-manager-alice.service",
    "hm_gitconfig",
    "unit-sshd.socket",
  ]);
  const flake = renderFlake(report, references);
  assert.ok(flake.includes("github:NixOS/nixpkgs/" + revision));
  assert.match(flake, /nixosConfigurations\."orbit" = nixpkgs.lib.nixosSystem/);
  assert.match(flake, /home-manager.nixosModules.home-manager/);
  assert.match(flake, /home-manager.users\."alice" = home;/);
  assert.match(flake, /programs.git.enable = true;/);
  assert.match(flake, /services.openssh.enable = true;/);
  assert.doesNotMatch(
    flake,
    /stateVersion =|\.\/configuration.nix|\.\/home.nix/,
  );
});

test("preserve anonymous Home Manager matches without inventing accounts", () => {
  // Hash-only inputs identify package attributes but cannot name the account.
  const report = analyze(hash, [
    { hash, profile: "home", name: "ripgrep-15", attr: "ripgrep" },
  ]);
  const flake = renderFlake(report, references);
  assert.match(flake, /home.packages = with pkgs; \[ ripgrep \];/);
  assert.match(flake, /programs.fish.generateCompletions = true;/);
  assert.match(flake, /# home-manager.users/);
  assert.doesNotMatch(flake, /^\s*home-manager.users/m);
});

test("do not assign one user's files to another", () => {
  // Multiple users and untrusted names keep the Home Manager binding commented out.
  for (const accounts of [["alice", "bob"], ["bad+name"]]) {
    const report = decode(
      accounts.map((name) => "unit-home-manager-" + name + ".service"),
    );
    const flake = renderFlake(report, references);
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
