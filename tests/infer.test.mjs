import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, render, MAX_BYTES } from "../site/js/infer.js";

const digest = "a".repeat(32);
const path = (name) => `/nix/store/${digest}-${name}`;
const root = path("nixos-system-orbit-lab-26.05.20261116.f684076");
const ssh = path("unit-sshd.socket");
const git = path("git-2.49.0");
const fixture = [root, ssh, git, path("unit-sshd.service")].join("\n");

test("read a closure", () => {
  // Preserve hyphenated names, ignore duplicate lines and group related units.
  const report = analyze([fixture, ssh, "junk"].join("\r\n"));
  assert.equal(report.host, "orbit-lab");
  assert.equal(report.release, "26.05.20261116.f684076");
  assert.equal(report.paths, 4);
  assert.equal(report.skipped, 1);
  const module = render(report);
  assert.match(module, /networking.hostName = "orbit-lab";/);
  assert.equal(module.match(/services.openssh.enable/g).length, 1);
  assert.doesNotMatch(module, /pkgs.git|stateVersion/);
});

test("review packages", () => {
  // A package could be transitive. Only include a selected, allowlisted attribute.
  const report = analyze(fixture);
  for (const item of report.items) {
    item.selected = item.key === "git";
  }
  assert.match(render(report), /pkgs.git/);
  assert.doesNotMatch(render(report), /hostName|openssh/);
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
