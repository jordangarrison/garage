# Garage hub on NixOS

Import `inputs.garage.nixosModules.hub`. The same module is
`inputs.garage.nixosModules.default`.

The service listens on `127.0.0.1:3000` unless you set `host` and `port`.
It runs `bun <appDir>/apps/hub/server/src/main.ts`. `appDir` defaults to
`package`. Set `appDir` to a repo checkout to run that source entry.

Set `webDist` to the built `apps/hub/web/dist` directory to serve the PWA.
The service exports that path as `HUB_WEB_DIST`. Leave `webDist` unset to
serve the API only.

Do not put secrets in the NixOS configuration. Pass an environment file from
sops-nix or agenix. That file holds `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`ENCRYPTION_KEY`, and optional `EXECUTOR_URL`.

`apps/hub` is not packaged yet. The default `package` is a placeholder that
exits. Set `appDir` to a repo checkout before you rely on the service.
The checkout must contain `apps/hub/server/src/main.ts`.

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
            # appDir = /path/to/garage; # repo checkout
            # webDist = /path/to/garage/apps/hub/web/dist;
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
