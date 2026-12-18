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

test("download one flake with the system and Home Manager together", async () => {
  // Inspect the preview, download filename and anonymous account after stripping names.
  const page = await browser.open("/", 1280, 850);
  const code = await page.evaluate(
    'document.querySelector("#example").click();document.querySelector("#code").textContent',
  );
  assert.match(code, /home-manager.users\."alice" = home;/);
  assert.match(code, /nixosConfigurations\."yje"/);
  assert.match(code, /home.packages = with pkgs; \[ ripgrep \];/);
  assert.equal(
    await page.evaluate(
      'HTMLAnchorElement.prototype.click = function(){window.downloaded=this.download};document.querySelector("#download").click();window.downloaded',
    ),
    "flake.nix",
  );
  const anonymous = await page.evaluate(
    'document.querySelector("#strip").click();document.querySelector("#code").textContent',
  );
  assert.doesNotMatch(anonymous, /alice/);
  assert.match(anonymous, /# home-manager.users/);
  page.close();
});
