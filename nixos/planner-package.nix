{
  lib,
  stdenv,
  bun,
  cacert,
  makeWrapper,
  nodejs,
  basePath ? "/planner/",
}:

let
  root = ../.;
  src = lib.cleanSourceWith {
    src = root;
    filter = path: type:
      let
        name = baseNameOf path;
      in
      !(builtins.elem name [ "node_modules" "dist" ".direnv" ".git" "result" "data" ])
      && !(lib.hasInfix ".sqlite" name)
      && lib.cleanSourceFilter path type;
  };

  manifests = lib.cleanSourceWith {
    src = src;
    filter = path: type:
      let
        relative = lib.removePrefix "${toString root}/" (toString path);
      in
      type == "directory"
      || builtins.match "(package\\.json|bun\\.lock|packages/[^/]+/package\\.json|apps/[^/]+/[^/]+/package\\.json)" relative != null;
  };

  bunDeps = stdenv.mkDerivation {
    name = "garage-planner-bun-deps";
    src = manifests;
    nativeBuildInputs = [ bun cacert ];
    dontConfigure = true;
    dontFixup = true;
    outputHashMode = "recursive";
    outputHashAlgo = "sha256";
    outputHash = "sha256-h8/MS9ICtjbW3HrrHsnM7PvRTVx9snBlT6ZMVkWU16Y=";

    buildPhase = ''
      runHook preBuild
      export HOME="$TMPDIR"
      export SSL_CERT_FILE=${cacert}/etc/ssl/certs/ca-bundle.crt
      # Include every optional native binding so the dependency hash is shared.
      bun install --frozen-lockfile --ignore-scripts --os='*' --cpu='*'
      runHook postBuild
    '';

    installPhase = ''
      runHook preInstall
      rm -rf node_modules/.cache
      mkdir -p "$out"
      # Keep per-workspace node_modules in their original locations, too.
      find . -type d -name node_modules -prune \
        -exec cp -a --parents -t "$out" {} +
      runHook postInstall
    '';
  };
in
stdenv.mkDerivation {
  pname = "garage-planner";
  version = "0.1.0";
  inherit src;
  nativeBuildInputs = [ bun makeWrapper nodejs ];
  PLANNER_BASE_PATH = basePath;
  dontConfigure = true;

  buildPhase = ''
    runHook preBuild
    cp -a ${bunDeps}/. .
    chmod -R u+w node_modules apps packages
    patchShebangs --build "$(readlink -f apps/planner/web/node_modules/.bin/vite)"
    (cd apps/planner/web && bun run build)
    (cd apps/planner/server && bun build ./src/main.ts --target=bun --outfile=dist/main.js)
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p "$out/share/garage-planner/server" "$out/bin"
    cp apps/planner/server/dist/main.js "$out/share/garage-planner/server/"
    cp -r apps/planner/web/dist "$out/share/garage-planner/web"
    makeWrapper ${bun}/bin/bun "$out/bin/garage-planner" \
      --add-flags "$out/share/garage-planner/server/main.js" \
      --set-default PLANNER_WEB_DIST "$out/share/garage-planner/web"
    runHook postInstall
  '';

  meta = {
    description = "Garage Planner web app and API";
    mainProgram = "garage-planner";
  };
}
