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

test("a visitor can review the example and change the module", async () => {
  // Load the built site, change a package selection and clear the analysis.
  const page = await browser.open("/", 1280, 900);
  const text = await page.evaluate(
    `document.querySelector("#example").click(); document.querySelector("#code").textContent`,
  );
  assert.match(text, /networking.hostName/);
  const changed = await page.evaluate(
    `document.querySelector('#packages input').click(); document.querySelector("#code").textContent`,
  );
  assert.match(changed, /environment.systemPackages/);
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
