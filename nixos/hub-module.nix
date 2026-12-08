# NixOS service for the Garage Hub.
hubPackage:
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.garage-hub;

  # Choose the layout without checking unrealized paths in the Nix store.
  usePackage = toString cfg.appDir == toString cfg.package;
  hubEntry = if usePackage then "server/main.js" else "apps/hub/server/src/main.ts";
in
{
  options.services.garage-hub = {
    enable = lib.mkEnableOption "the Garage hub service";

    package = lib.mkOption {
      type = lib.types.package;
      default = hubPackage pkgs;
      defaultText = lib.literalExpression "garage.packages.\${pkgs.stdenv.hostPlatform.system}.hub";
      description = ''
        Built Garage Hub package containing `server/main.js` and `web/dist`.
        The service runs the server with `pkgs.bun`.
      '';
    };

    appDir = lib.mkOption {
      type = lib.types.path;
      default = cfg.package;
      defaultText = lib.literalExpression "config.services.garage-hub.package";
      description = ''
        Directory Bun runs from. Defaults to `package` and runs the built server.
        Set this to a repo checkout with dependencies installed to run
        `apps/hub/server/src/main.ts` instead.
      '';
    };

    host = lib.mkOption {
      type = lib.types.str;
      default = "127.0.0.1";
      example = "127.0.0.1";
      description = "Address the hub listens on. The service exports this as HOST.";
    };

    port = lib.mkOption {
      type = lib.types.port;
      default = 3000;
      description = "Port the hub listens on. The service exports this as PORT.";
    };

    dataDir = lib.mkOption {
      type = lib.types.str;
      default = "/var/lib/garage-hub";
      description = ''
        State directory. The service exports DATABASE_PATH as
        `<dataDir>/hub.sqlite`.
      '';
    };

    demoMode = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Enable hub demo mode. The service exports this as HUB_DEMO_MODE.";
    };

    environmentFile = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
      description = ''
        Environment file, usually a sops-nix or agenix secret path.
        Put GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, ENCRYPTION_KEY, and
        optional EXECUTOR_URL in that file. Do not put those values in the
        NixOS configuration.
      '';
    };

    webDist = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = if usePackage then "${cfg.package}/web/dist" else null;
      defaultText = lib.literalMD "`package/web/dist` for the packaged Hub, otherwise `null`.";
      example = lib.literalExpression "./apps/hub/web/dist";
      description = ''
        Built Hub web app directory. The service exports this path as HUB_WEB_DIST.
        Defaults to the web app in `package` when `appDir` uses that package.
        Set to `null` to serve the API only.
      '';
    };

    openFirewall = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Open the hub TCP port in the firewall.";
    };

    user = lib.mkOption {
      type = lib.types.str;
      default = "garage-hub";
      description = "User account for the service.";
    };

    group = lib.mkOption {
      type = lib.types.str;
      default = "garage-hub";
      description = "Group for the service.";
    };
  };

  config = lib.mkIf cfg.enable {
    users.users.${cfg.user} = {
      isSystemUser = true;
      group = cfg.group;
      home = cfg.dataDir;
      createHome = false;
    };

    users.groups.${cfg.group} = { };

    networking.firewall.allowedTCPPorts = lib.mkIf cfg.openFirewall [ cfg.port ];

    # StateDirectory creates /var/lib/garage-hub. A custom dataDir needs its own rule.
    systemd.tmpfiles.rules = lib.mkIf (cfg.dataDir != "/var/lib/garage-hub") [
      "d '${cfg.dataDir}' 0700 ${cfg.user} ${cfg.group} - -"
    ];

    systemd.services.garage-hub = {
      description = "Garage hub";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      environment = {
        HOST = cfg.host;
        PORT = toString cfg.port;
        DATABASE_PATH = "${cfg.dataDir}/hub.sqlite";
        HUB_DEMO_MODE = if cfg.demoMode then "true" else "false";
      } // lib.optionalAttrs (cfg.webDist != null) {
        HUB_WEB_DIST = "${cfg.webDist}";
      };
      serviceConfig =
        {
          User = cfg.user;
          Group = cfg.group;
          WorkingDirectory = cfg.appDir;
          ExecStart = "${pkgs.bun}/bin/bun ${cfg.appDir}/${hubEntry}";
          Restart = "on-failure";
          StateDirectory = "garage-hub";
          StateDirectoryMode = "0700";
          UMask = "0077";
          NoNewPrivileges = true;
          ProtectSystem = "strict";
          ProtectHome = true;
          PrivateTmp = true;
          ReadWritePaths = [ cfg.dataDir ];
        }
        // lib.optionalAttrs (cfg.environmentFile != null) {
          EnvironmentFile = cfg.environmentFile;
        };
    };
  };
}
