import { test } from "node:test";
import assert from "node:assert/strict";
import { renderFlake as render } from "../site/js/flake.js";
import { analyze, MAX_BYTES } from "../site/js/infer.js";

const digest = "a".repeat(32);
const path = (name) => `/nix/store/${digest}-${name}`;
const root = path("nixos-system-orbit-lab-26.05.20261116.f684076");
const ssh = path("unit-sshd.socket");
const git = path("git-2.49.0");
const fixture = [root, ssh, git, path("unit-sshd.service")].join("\n");

test("read a closure", () => {
  // Keep name-only clues out of the flake and deduplicate the input.
  const report = analyze([fixture, ssh, "junk"].join("\r\n"));
  assert.equal(report.host, "orbit-lab");
  assert.equal(report.release, "26.05.20261116.f684076");
  assert.equal(report.paths, 4);
  assert.equal(report.skipped, 1);
  const module = render(report);
  assert.deepEqual(report.items, []);
  assert.doesNotMatch(module, /networking.hostName|services.openssh/);
  assert.doesNotMatch(module, /pkgs.git|stateVersion/);
});

test("leave unexplained packages out", () => {
  // A dependency alone cannot distinguish an explicit package choice.
  assert.deepEqual(analyze(git).items, []);
  assert.doesNotMatch(render(analyze(fixture)), /systemPackages/);
});

test("avoid unsafe input", () => {
  // Reject malformed data, conflicting roots and oversized pastes.
  assert.throws(() => analyze(""), /store path/i);
  assert.throws(
    () => analyze(path('nixos-system-${abort "x"}-26.05')),
    /store path/i,
  );
  assert.throws(
    () => analyze(root + "\n" + path("nixos-system-other-26.05")),
    /multiple/i,
  );
  assert.throws(() => analyze("x".repeat(MAX_BYTES + 1)), /large/i);
  assert.doesNotMatch(
    render(
      analyze(
        [root, path("openssh-9.2"), path("unit-sshd.service-disabled")].join(
          "\n",
        ),
      ),
    ),
    /openssh/,
  );
});

test("match anonymous hashes", () => {
  // Match a locale by precomputed digest without using the output name.
  const entries = [
    { hash: digest, key: "i18n.defaultLocale", value: "de_DE.UTF-8" },
  ];
  assert.match(
    render(analyze(digest, entries)),
    /i18n.defaultLocale = "de_DE.UTF-8";/,
  );
  assert.equal(analyze(path("locale.conf")).items.length, 0);
});

test("reject mixed generations of the same machine", () => {
  // Two roots can share both hostname and release string.
  const other = root.replace(digest, "b".repeat(32));
  assert.throws(() => analyze(root + "\n" + other), /multiple/i);
});

test("abstain on conflicting fingerprints", () => {
  // Two different locale recipes should never become a last-line-wins guess.
  const hashes = [digest, "b".repeat(32)];
  const entries = hashes.map((hash, index) => ({
    hash,
    key: "i18n.defaultLocale",
    value: ["en_US.UTF-8", "de_DE.UTF-8"][index],
  }));
  const report = analyze(hashes.join("\n"), entries);
  assert.deepEqual(report.conflicts, ["i18n.defaultLocale"]);
  assert.doesNotMatch(render(report), /defaultLocale/);
});

test("require matched recipes to claim scheduled jobs", () => {
  // NixOS generates these three services even when the timers are disabled.
  const jobs = ["docker-prune", "nix-gc", "nix-optimise"];
  for (const job of jobs) {
    assert.equal(analyze(path("unit-" + job + ".service")).items.length, 0);
    assert.equal(analyze(path("unit-" + job + ".timer")).items.length, 0);
  }
});

test("keep every field from one file and omit only conflicting fields", () => {
  // Two recipes agree on a list and disagree on a boolean.
  const hashes = [digest, "b".repeat(32)];
  const records = hashes.map((hash, index) => ({
    hash,
    settings: { "nix.gc.dates": ["weekly"], "nix.gc.persistent": index === 0 },
    proof: "OnCalendar=weekly",
  }));
  const report = analyze(hashes.join("\n"), records);
  assert.deepEqual(report.conflicts, ["nix.gc.persistent"]);
  assert.match(render(report), /nix.gc.dates = \[ "weekly" \];/);
  assert.equal(report.items[0].proof, "OnCalendar=weekly");
});

test("separate system and home completion inputs", () => {
  // Exclude aggregate paths, bare dependencies and unrelated names from both lists.
  const names = [
    "system_fish-completions",
    "unit-home-manager-alice.service",
    "alice-fish-completions",
    "git-2.54.0_fish-completions",
    "git-2.56.0-fish-completions",
    "curl-8.0",
    "hm_gitconfig",
  ];
  const report = analyze(names.map(path).join("\n"));
  assert.deepEqual(
    report.profiles.system.map((x) => x.name),
    ["git-2.54.0"],
  );
  assert.deepEqual(
    report.profiles.home.map((x) => x.name),
    ["git-2.56.0"],
  );
  assert.doesNotMatch(render(report), /programs.fish.generateCompletions/);
  assert.doesNotMatch(render(report), /curl|alice/);
  assert.deepEqual(analyze(path("random-fish-completions")).profiles.home, []);
});

test("report package matches without trusting input as Nix syntax", () => {
  // Only the local index supplies package attributes, even with a misleading suffix.
  const entries = [
    { hash: digest, profile: "home", name: "ripgrep-15.1.0", attr: "ripgrep" },
  ];
  const report = analyze(path("malicious-name"), entries);
  assert.equal(report.profiles.home[0].kind, "hash");
  assert.match(render(report), /home.packages = with pkgs; \[ ripgrep \];/);
  assert.doesNotMatch(render(report), /malicious/);
});
