#!/usr/bin/env bash
# Verify the original blind trial by comparing Nix's complete output path.
set -euo pipefail
target=/nix/store/vvbmzx9advq6swm3c61zgz9g202s3h3a-nixos-system-yje-26.05pre-git
result=$(nix run .#replay -- 9s2d pz4q kxi7)
printf '%s\n' "$result"
grep -Fxq "$target" <<< "$result"
