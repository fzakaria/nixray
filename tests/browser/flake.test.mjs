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
  assert.match(code, /homeModules.default/);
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
  assert.doesNotMatch(anonymous, /home-manager.users|YOUR_USER/);
  page.close();
});

test("show complete generated file text in the hash-only view", async () => {
  // The weekly timer contains empty lines and a final newline that must survive copying.
  const page = await browser.open("/", 390, 840);
  const data = await page.evaluate(
    `document.querySelector("#example").click();document.querySelector("#strip").click();document.querySelector("#recovered").open=true;document.querySelector("#recovered").textContent`,
  );
  assert.match(data, /nix-gc.timer/);
  assert.ok(
    data.includes(
      "[Unit]\\n\\n[Timer]\\nOnCalendar=weekly\\nPersistent=true\\nRandomizedDelaySec=0\\n\\n\\n[Install]\\nWantedBy=timers.target\\n".replaceAll(
        "\\n",
        "\n",
      ),
    ),
  );
  assert.match(data, /BUILD_ID="26.05.20261116.f684076"/);
  assert.equal(
    await page.evaluate("document.documentElement.scrollWidth<=innerWidth"),
    true,
  );
  assert.equal(
    await page.evaluate(
      'document.querySelector("#reset").click();document.querySelector("#files").textContent',
    ),
    "",
  );
  page.close();
});

test("match a portable binfmt registration", async () => {
  // A toFile digest for a cross-architecture emulator is independent of the builder.
  const page = await browser.open("/", 1280, 850);
  const code = await page.evaluate(
    'document.querySelector("#paste-tab").click();document.querySelector("textarea").value="k92f474ndn5ffia0ds1hibmhmdgxw4d4";document.querySelector("#analyze").click();document.querySelector("#code").textContent',
  );
  assert.match(code, /boot.binfmt.emulatedSystems = \[ "aarch64-linux" \];/);
  assert.doesNotMatch(code, /nixpkgs.hostPlatform =/);
  page.close();
});

test("explain the Home Manager pin using the generated manual", async () => {
  // The reference manual is present even when the checkout itself is absent.
  const page = await browser.open("/", 1280, 850);
  const code = await page.evaluate(
    'document.querySelector("#paste-tab").click();document.querySelector("textarea").value="kgbrgh0r8vzsi3h35nlsmdkfh6hk9ka6";document.querySelector("#analyze").click();document.querySelector("#code").textContent',
  );
  assert.match(code, /manual.manpages.enable = true/);
  assert.doesNotMatch(code, /inputs.home-manager|github:/);
  page.close();
});
