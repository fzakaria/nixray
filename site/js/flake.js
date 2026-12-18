import { assignment } from "./infer.js";

const ACCOUNT = /^[a-z_][a-z0-9_-]*$/i;
const COMMIT = /^[0-9a-f]{40}$/;

export function homeFor(report) {
  const users =
    report.facts
      ?.filter((f) => f.label === "Home Manager user")
      .map((f) => f.value) ?? [];
  // An activation unit alone cannot attribute the observed profile to one user.
  const account =
    users.length === 1 && ACCOUNT.test(users[0]) ? users[0] : undefined;
  const user =
    account &&
    [...report.observations.values()].some(
      (x) => x.name === account + "-fish-completions",
    )
      ? account
      : undefined;
  const items = [];
  if (report.manual) {
    items.push({
      key: "manual.manpages.enable",
      value: true,
      kind: "hash",
      evidence: report.manual,
      proof:
        "The pinned Home Manager and nixpkgs inputs reproduce the home-configuration.nix manual. Several commits can generate identical documentation.",
    });
  }
  const fish = report.profiles.home.find((pkg) => pkg.kind === "hash");
  if (fish) {
    for (const key of [
      "programs.fish.enable",
      "programs.fish.generateCompletions",
    ]) {
      items.push({
        key,
        value: true,
        kind: "hash",
        evidence: fish.evidence,
        proof:
          "Home Manager generates a Fish completion output for each home package.",
      });
    }
  }
  return { enabled: items.length > 0, user, items };
}

function packageList(packages, items) {
  // Skip programs the module already supplies. Only the index supplies Nix attributes.
  const selected = packages
    .map((pkg) => pkg.attr)
    .filter(
      (attr) =>
        attr &&
        !items.some((item) => item.key === "programs." + attr + ".enable"),
    );
  return [...new Set(selected)].sort();
}

export function renderFlake(report) {
  const home = report.home ?? homeFor(report);
  const system = report.items;
  const homeSettings = home.items;
  const host = system.find((item) => item.key === "networking.hostName")?.value;
  const platform = system.find(
    (item) => item.key === "nixpkgs.hostPlatform",
  )?.value;

  // Require an independent os-release match and a unique, matching source
  // tree before emitting a nixpkgs URL. Never substitute the catalog pin.
  const pin = report.facts?.find(
    (f) =>
      f.label === "nixpkgs revision" &&
      f.kind === "hash" &&
      COMMIT.test(f.value),
  )?.value;
  const suffix = report.build?.release.split(".").pop();
  const pinned =
    pin &&
    suffix &&
    pin.startsWith(suffix) &&
    report.release === report.build.release;
  const lines = ["{"];
  if (pinned) {
    lines.push(
      "  # Source tree and /etc/os-release agree on NixOS " +
        report.build.release +
        ".",
      '  inputs.nixpkgs.url = "github:NixOS/nixpkgs/' + pin + '";',
      "",
    );
  }
  lines.push("  outputs = { self" + (pinned ? ", nixpkgs" : "") + ", ... }: {");
  if (homeSettings.length) {
    lines.push("    homeModules.default = { pkgs, ... }: {");
    for (const item of homeSettings) {
      lines.push("      " + assignment(item));
    }
    const attrs = packageList(report.profiles.home, homeSettings);
    if (attrs.length) {
      lines.push(
        "      # Exact Home Manager Fish inputs, including module additions.",
        "      home.packages = with pkgs; [ " + attrs.join(" ") + " ];",
      );
    }
    lines.push("    };", "");
  }

  const bind = homeSettings.length && home.user;
  if (system.length || bind) {
    const args = bind ? "pkgs, lib, options" : "pkgs";
    lines.push(
      "    nixosModules.default = { " + args + ", ... }: {",
      "      config = {",
    );
    for (const item of system) {
      lines.push("        " + assignment(item));
    }
    if (bind) {
      lines.push(
        "      } // lib.optionalAttrs (options ? home-manager) {",
        '        home-manager.users."' +
          home.user +
          '" = self.homeModules.default;',
      );
    }
    lines.push("      };", "    };");
  }
  if (pinned && host && platform) {
    lines.push(
      "",
      '    nixosConfigurations."' + host + '" = nixpkgs.lib.nixosSystem {',
      "      modules = [ self.nixosModules.default ];",
      "    };",
    );
  }
  return [...lines, "  };", "}", ""].join("\n");
}
