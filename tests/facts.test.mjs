import test from "node:test";
import assert from "node:assert/strict";
import { renderFlake as render } from "../site/js/flake.js";
import { analyze } from "../site/js/infer.js";
import { fingerprint } from "../site/js/facts.js";

const source = "7a1qazqnjxksfsambziwvyjpycngmyw6";
const revision = "f68407657ad294471eb4b2e65d193df26edf729f";
const known = { [source]: revision };
const path = (name) => "/nix/store/" + "b".repeat(32) + "-" + name;
const system = path("nixos-system-orbit-26.05.20261116.f684076");

test("resolve a source path without relying on the system label", () => {
  // A digest for a known nixpkgs NAR identifies the revision even with all names removed.
  const facts = fingerprint(analyze(source), known);
  assert.ok(facts.some((f) => f.value === revision && f.evidence === source));
  const unknown = fingerprint(analyze(system), {});
  assert.ok(unknown.some((f) => f.value === "f684076"));
  assert.ok(!unknown.some((f) => f.value === revision));
});

test("avoid attributing other sources to the running system", () => {
  // A different revision in the system label must survive as a separate observation.
  const report = analyze(
    [system.replace("f684076", "aabbccd"), source].join("\n"),
  );
  const facts = fingerprint(report, known);
  assert.ok(
    facts.some((f) => f.label === "nixpkgs revision" && f.value === "aabbccd"),
  );
  assert.ok(
    facts.some((f) => f.label === "nixpkgs source" && f.value === revision),
  );
});

test("distinguish observed components from module settings", () => {
  // Home Manager may expose a user, but the generated module must not create an account.
  const report = analyze(
    [
      system,
      path("unit-home-manager-sam.service"),
      path("initrd-linux-7.3.4"),
      path("security-wrapper-su-aarch64-unknown-linux-musl"),
    ].join("\n"),
  );
  const facts = fingerprint(report, known);
  for (const value of ["sam", "7.3.4", "aarch64-linux"]) {
    assert.ok(facts.some((f) => f.value === value));
  }
  assert.doesNotMatch(render(report), /users.users|sam|7.3.4/);
});

test("recover a hostname with all names stripped", () => {
  // Replay a real hostname digest against a small dictionary and compare both results.
  const digest = "9s2dxpgmiw5vsga05llanx8mxl77cl8d";
  const entries = [{ hash: digest, key: "networking.hostName", value: "yje" }];
  const report = analyze(digest, entries);
  assert.equal(report.host, "yje");
  assert.equal(report.items[0].kind, "hash");
});
test("identify software from reference output digests", () => {
  // A package digest can reveal an exact version even after removing its name.
  const hash = "c".repeat(32);
  const facts = fingerprint(analyze(hash), {}, [
    { hash, label: "OpenSSH", value: "10.0", system: "x86_64-linux" },
  ]);
  assert.ok(facts.some((f) => f.label === "OpenSSH" && f.value === "10.0"));
});
