import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../site/js/infer.js";
import { recoverFiles } from "../site/js/files.js";

const a = "a".repeat(32);
const b = "b".repeat(32);

test("reconstruct a generated file and connect referenced hashes", () => {
  // An unknown digest contributes an edge only when the recovered file names it.
  const target = "/nix/store/" + b + "-bash-5.3";
  const contents = "#!" + target + "/bin/bash\n";
  const source = "/nix/store/" + a + "-unit-script-demo/bin/demo";
  const files = { [a]: { path: source, contents } };
  const report = analyze([a, b, "c".repeat(32)].join("\n"));
  const recovered = recoverFiles(report, files, {});
  assert.deepEqual(recovered, [
    { path: source, contents, references: [target] },
  ]);
  assert.deepEqual(recoverFiles(analyze(a), files, {})[0].references, []);
});

test("rebuild the final newline of an anonymous hostname", () => {
  // Verify the actual bytes and reject a mismatched path suffix.
  const hosts = { [a]: "yje" };
  const files = recoverFiles(analyze(a), {}, hosts);
  assert.equal(files[0].contents, "yje\n");
  assert.deepEqual(
    recoverFiles(analyze("/nix/store/" + a + "-fake"), {}, hosts),
    [],
  );
});

test("export an archive with only local relative filenames", async () => {
  // Inspect one ustar header, an exact UTF-8 payload and the terminating blocks.
  const { archive } = await import("../site/js/files.js");
  const path = "/nix/store/" + a + "-unit-demo.service/demo.service";
  const contents = "hello Δ\n";
  const bytes = Buffer.from(await archive([{ path, contents }]).arrayBuffer());
  assert.equal(bytes.length, 2048);
  assert.equal(bytes.toString("utf8", 0, bytes.indexOf(0)), path.slice(1));
  assert.equal(
    bytes.toString("utf8", 512, 512 + Buffer.byteLength(contents)),
    contents,
  );
  assert.ok(bytes.subarray(-1024).every((b) => b === 0));
  assert.throws(() => archive([{ path: "/nix/store/../../bad", contents }]));
});
