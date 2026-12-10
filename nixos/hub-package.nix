{
  lib,
  stdenvNoCC,
  runCommand,
  bun,
  cacert,
  nodejs,
}:
let
  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../apps
      ../packages
      ../bun.lock
      ../package.json
      ../tsconfig.base.json
      ../tsconfig.json
    ];
  };
  manifests = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../bun.lock
      ../package.json
      (lib.fileset.fileFilter (file: file.name == "package.json") ../apps)
      (lib.fileset.fileFilter (file: file.name == "package.json") ../packages)
    ];
  };

  # A lockfile change must validate the hash again, even with a warm Nix store.
  lockId = builtins.substring 0 12 (builtins.hashFile "sha256" ../bun.lock);

  # Only this fixed-output step needs network access. Keep Bun's cache out of
  # the output and include optional native packages for every target platform.
  dependencies = runCommand "garage-hub-dependencies-${lockId}" {
    nativeBuildInputs = [ bun ];
    SSL_CERT_FILE = "${cacert}/etc/ssl/certs/ca-bundle.crt";
    outputHashAlgo = "sha256";
    outputHashMode = "recursive";
    outputHash = "sha256-lUFQ0veb1C6TSvoCKgIUca4ePnvy88+oSGqZAcbYNPA=";
  } ''
    export HOME="$TMPDIR"
    cp -r ${manifests} source
    chmod -R u+w source
    cd source

    bun install --filter '@garage/hub-*' --frozen-lockfile --ignore-scripts --no-progress \
      --os '*' --cpu '*' --libc '*'

    # Preserve nested dependency trees and relative links to the workspaces.
    mkdir "$out"
    find . -name node_modules -type d -prune -exec cp -a --parents -t "$out" {} +
  '';
in
stdenvNoCC.mkDerivation {
  name = "garage-hub";
  inherit src;
  nativeBuildInputs = [ bun nodejs ];
  dontConfigure = true;

  buildPhase = ''
    runHook preBuild

    export HOME="$TMPDIR"
    cp -r ${dependencies}/. .
    patchShebangs --build "$(realpath apps/hub/web/node_modules/.bin/vite)"
    bun run --filter '@garage/hub-web' build
    # Bundle workspace and third-party imports. The installed entry needs only Bun.
    bun build apps/hub/server/src/main.ts --target=bun --outdir=apps/hub/server/dist

    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall

    install -Dm644 apps/hub/server/dist/main.js "$out/server/main.js"
    mkdir -p "$out/web"
    cp -r apps/hub/web/dist "$out/web/dist"

    runHook postInstall
  '';

  meta = {
    description = "Garage Hub server and web app";
    inherit (bun.meta) platforms;
  };
}
