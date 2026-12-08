# Garage hub on NixOS

With `garage` as a flake input, add the module to your `nixosSystem`:

```nix
modules = [
  garage.nixosModules.hub
  { services.garage-hub.enable = true; }
];
```

The service listens on `127.0.0.1:3000` by default. It runs the bundled server
and serves the built PWA from the Nix store. No checkout or dependency install
is needed on the host. Set `services.garage-hub.webDist = null` to serve only the
API. Keep the Hub behind access controls on untrusted networks.

From the Garage repo, build the same package with
`nix build .#hub` (`nix build` also works). If you want to run a checkout instead,
set `appDir` to that checkout, install its dependencies, and set `webDist` to
its built `apps/hub/web/dist` to serve the PWA.

Do not put secrets in the NixOS configuration. Pass an environment file from
sops-nix or agenix. That file holds `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`ENCRYPTION_KEY`, and optional `EXECUTOR_URL`.

## sops-nix

```nix
# flake.nix
{
  outputs = { nixpkgs, garage, sops-nix, ... }: {
    nixosConfigurations.example = nixpkgs.lib.nixosSystem {
      modules = [
        sops-nix.nixosModules.sops
        garage.nixosModules.hub
        ({ config, ... }: {
          services.garage-hub = {
            enable = true;
            environmentFile = config.sops.secrets.garage-hub-env.path;
          };

          sops.secrets.garage-hub-env = {
            sopsFile = ./secrets/garage-hub.env;
            owner = "garage-hub";
          };
        })
      ];
    };
  };
}
```

`secrets/garage-hub.env` names only. Do not commit real values:

```
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
ENCRYPTION_KEY=
# EXECUTOR_URL=
```

## agenix

```nix
# flake.nix
{
  outputs = { nixpkgs, garage, agenix, ... }: {
    nixosConfigurations.example = nixpkgs.lib.nixosSystem {
      modules = [
        agenix.nixosModules.default
        garage.nixosModules.hub
        ({ config, ... }: {
          services.garage-hub = {
            enable = true;
            environmentFile = config.age.secrets.garage-hub-env.path;
          };

          age.secrets.garage-hub-env.file = ./secrets/garage-hub-env.age;
        })
      ];
    };
  };
}
```

Use the same variable names as the sops-nix file. Open the port only when the
bind address is not loopback:

```nix
services.garage-hub.openFirewall = true;
```

## Garage Planner on NixOS

Import `inputs.garage.nixosModules.planner` and enable the service:

```nix
services.garage-planner = {
  enable = true;
  # Optional: read upcoming events from Garage Hub over Calendar RPC.
  calendarUrl = "http://127.0.0.1:3000";
};
```

The service uses `inputs.garage.packages.<system>.planner`, which bundles the
server and web app. Use `webDist` only to override the bundled web app. Planner
listens on `127.0.0.1:3001` and stores its database in
`/var/lib/garage-planner/planner.sqlite` by default. Demo mode is off unless you
set `demoMode = true`.

Prefer `calendarUrl` when sharing Hub's calendar. The `calendarDatabasePath`
option passes a local SQLite path to Planner and mounts it read-only. Planner's
current SQLite adapter runs schema setup at startup, so use RPC rather than
pointing this option at Hub's protected database. Without either option,
Planner uses its own database for calendar data.

Planner does not authenticate clients. Keep the default loopback bind or put
an authenticated reverse proxy in front of Planner before exposing it.

## One origin for the Garage PWA

Import `inputs.garage.nixosModules.proxy` to make the optional Caddy module
available. It does nothing until enabled:

```nix
services.garage-proxy = {
  enable = true;
  host = "garage.example.net";
  # Optional: hubPort = 3000; plannerPort = 3001;
  # Optional: extraApps = { recipes = 3002; };
};
```

The proxy sends `/` and other Hub routes to Hub. It sends `/planner` and
`/planner/*` to Planner after removing `/planner`. Caddy preserves `Host`
and handles WebSocket upgrades. This module does not enable the app services,
open firewall ports, or add authentication. Keep it on a trusted network or
add access controls before exposing it. Keep Hub serving its web app (do not
set `services.garage-hub.webDist = null`) so it serves the shared manifest at
`/manifest.webmanifest`.

If you manage your own proxy, use the same routes and leave this module off.
The Planner package builds with `basePath = "/planner/"`. For a standalone
Planner site at `/`, set `services.garage-planner.package` to
`inputs.garage.packages.<system>.planner.override { basePath = "/"; }`.
Cross-app links and PWA install expect Hub and Planner on the shared origin.

For local development, run both apps and open Hub's Vite URL. Hub forwards
`/planner/` and its WebSockets to Planner Vite on port 5174 by default. Set
`PLANNER_DEV_URL` on Hub Vite if that address differs. Set `PLANNER_BASE_PATH=/`
on Planner Vite to develop Planner at the root on its own origin.

## Dependency updates

After changing `bun.lock`, run `nix build .#hub` and `nix build .#planner`.
The packages do not share a dependency derivation. If Nix reports a hash
mismatch, update `outputHash` in [`hub-package.nix`](hub-package.nix) or
[`planner-package.nix`](planner-package.nix) with the reported `got` hash and
rebuild. Run `nix develop --command bun run validate:release` to smoke-test
the built Hub.
