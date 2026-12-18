import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./harness.mjs";

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

test("explain the example automatically", async () => {
  // Inspect the digest evidence without making any installation choices.
  const page = await browser.open("/", 1280, 900);
  const text = await page.evaluate(
    `document.querySelector("#example").click(); document.querySelector("#code").textContent`,
  );
  assert.match(text, /networking.hostName/);
  assert.equal(
    await page.evaluate(
      'document.querySelectorAll("input[type=checkbox]").length',
    ),
    0,
  );
  assert.match(
    await page.evaluate('document.querySelector("#settings").textContent'),
    /[0-9a-z]{32}/,
  );
  assert.match(
    await page.evaluate('document.querySelector(".hero p").textContent'),
    /Reverse-engineer/,
  );
  assert.equal(
    await page.evaluate(
      'document.querySelector("#reset").click(); document.querySelector("#code").textContent',
    ),
    "",
  );
  page.close();
});

test("a phone can paste a closure and inspect its evidence", async () => {
  // Exercise invalid input, mobile overflow and a real store path in the paste form.
  const page = await browser.open("/", 360, 760);
  assert.equal(
    await page.evaluate("document.documentElement.scrollWidth <= innerWidth"),
    true,
  );
  await page.evaluate(
    `document.querySelector("#paste-tab").click(); document.querySelector("textarea").value="invalid";document.querySelector("#analyze").click()`,
  );
  assert.match(
    await page.evaluate('document.querySelector("#error").textContent'),
    /store path/i,
  );
  const text = await page.evaluate(
    `document.querySelector("textarea").value="/nix/store/wdgz9w4yiqpgbsbz435rnjax13vbh10p-locale.conf";document.querySelector("#analyze").click();document.querySelector("#code").textContent`,
  );
  assert.match(text, /i18n.defaultLocale = "en_US.UTF-8"/);
  assert.equal(
    await page.evaluate("document.documentElement.scrollWidth <= innerWidth"),
    true,
  );
  page.close();
});

test("trace the locale to a writeText recipe", async () => {
  // A digest alone should explain the exact bytes, including both newlines.
  const page = await browser.open("/", 1260, 900);
  const proof = await page.evaluate(
    `document.querySelector("#example").click();const locale=[...document.querySelectorAll("#settings details")].find(row=>row.textContent.includes("i18n.defaultLocale"));locale.open=true;locale.innerText`,
  );
  assert.match(proof, /pkgs.writeText "locale.conf"/);
  assert.ok(proof.includes("LANG=en_US.UTF-8\\n\\n"));
  assert.match(proof, /wdgz9w4yiqpgbsbz435rnjax13vbh10p/);
  page.close();
});

test("reveal a hostname from a bare digest", async () => {
  // Supplying a hash with no path name should still recover the three-letter host.
  const page = await browser.open("/", 1280, 850);
  const name = await page.evaluate(
    `document.querySelector("#paste-tab").click();document.querySelector("textarea").value="9s2dxpgmiw5vsga05llanx8mxl77cl8d";document.querySelector("#analyze").click();document.querySelector("#machine").textContent`,
  );
  assert.equal(name, "yje");
  page.close();
});

test("rerun the analysis without any path names", async () => {
  // Hide the sample's explicit hostname and verify the digest still identifies the host.
  const page = await browser.open("/", 390, 840);
  const name = await page.evaluate(
    `document.querySelector("#example").click();document.querySelector("#strip").click();document.querySelector("#machine").textContent`,
  );
  assert.equal(name, "yje");
  assert.equal(
    await page.evaluate(
      'document.querySelector("#settings").textContent.includes("/nix/store/")',
    ),
    false,
  );
  assert.equal(
    await page.evaluate("document.documentElement.scrollWidth<=innerWidth"),
    true,
  );
  page.close();
});

test("start with the hostname search", async () => {
  // The first proof should count remaining names and end at one.
  const page = await browser.open("/", 1280, 850);
  const last = await page.evaluate(
    `document.querySelector("#example").click();document.querySelector("#settings details[open] .narrowing span:last-child strong")?.innerText`,
  );
  assert.equal(last, "1");
  page.close();
});

test("inspect the exact paths and bare hashes used by each pass", async () => {
  // Compare every digest with the original line and check that reset clears the preview.
  const page = await browser.open("/", 390, 840);
  const preview = (action) =>
    page.evaluate(
      `document.querySelector("#${action}").click();document.querySelector("#decoder-input")?.textContent`,
    );
  const paths = await preview("example");
  assert.match(paths, /^\/nix\/store\//);
  const hashes = await preview("strip");
  assert.deepEqual(
    hashes.split("\n"),
    paths.split("\n").map((path) => path.split("/").pop().split("-")[0]),
  );
  assert.equal(await preview("strip"), paths);
  assert.equal(
    await page.evaluate("document.documentElement.scrollWidth<=innerWidth"),
    true,
  );
  assert.equal(await preview("reset"), "");
  page.close();
});
