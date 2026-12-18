# All bytes come from public NixOS recipes. Only include builders which
# write the supplied text unchanged, including the final newline.
{
  config,
  lib,
  file,
}:
let
  units =
    definitions:
    lib.mapAttrsToList (name: unit: file unit.unit ("/" + name)) (
      lib.filterAttrs (_: unit: unit.enable && unit.text != null) definitions
    );
  etc = lib.filterAttrs (_: entry: entry.enable && entry.text != null) config.environment.etc;
in
map (entry: file entry.source "") (builtins.attrValues etc)
++ units config.systemd.units
++ units config.systemd.user.units
