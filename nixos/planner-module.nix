self:
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.garage-planner;
  defaultDataDir = "/var/lib/garage-planner";
in
{
  options.services.garage-planner = {
    enable = lib.mkEnableOption "the Garage planner service";

    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.planner;
      defaultText = lib.literalExpression "self.packages.\${pkgs.stdenv.hostPlatform.system}.planner";
      description = "Garage Planner package to run.";
    };

    host = lib.mkOption {
      type = lib.types.str;
      default = "127.0.0.1";
      description = "Address Planner listens on.";
    };

    port = lib.mkOption {
      type = lib.types.port;
      default = 3001;
      description = "Port Planner listens on.";
    };

    dataDir = lib.mkOption {
      type = lib.types.str;
      default = defaultDataDir;
      description = "State directory that contains planner.sqlite.";
    };

    demoMode = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Seed synthetic data when the Planner database has no projects.";
    };

    webDist = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
      description = "Override the web app bundled with the Planner package.";
    };

    calendarUrl = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = "http://127.0.0.1:3000";
      description = "Base URL of a Calendar RPC backend, such as Garage Hub.";
    };

    calendarDatabasePath = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      description = "Fallback Calendar SQLite path when calendarUrl is unset. The service mounts it read-only.";
    };

    environmentFile = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
      description = "Optional systemd environment file, such as a sops-nix or agenix secret path.";
    };

    openFirewall = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Open the Planner TCP port in the firewall.";
    };

    user = lib.mkOption {
      type = lib.types.str;
      default = "garage-planner";
      description = "User account for the service.";
    };

    group = lib.mkOption {
      type = lib.types.str;
      default = "garage-planner";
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

    # StateDirectory creates the default path; custom paths need a tmpfiles rule.
    systemd.tmpfiles.rules = lib.mkIf (cfg.dataDir != defaultDataDir) [
      "d '${cfg.dataDir}' 0700 ${cfg.user} ${cfg.group} - -"
    ];

    systemd.services.garage-planner = {
      description = "Garage Planner";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      environment = {
        HOST = cfg.host;
        PORT = toString cfg.port;
        DATABASE_PATH = "${cfg.dataDir}/planner.sqlite";
        PLANNER_DEMO_MODE = lib.boolToString cfg.demoMode;
      } // lib.optionalAttrs (cfg.webDist != null) {
        PLANNER_WEB_DIST = toString cfg.webDist;
      } // lib.optionalAttrs (cfg.calendarUrl != null) {
        CALENDAR_URL = cfg.calendarUrl;
      } // lib.optionalAttrs (cfg.calendarDatabasePath != null) {
        CALENDAR_DATABASE_PATH = cfg.calendarDatabasePath;
      };
      serviceConfig = {
        User = cfg.user;
        Group = cfg.group;
        WorkingDirectory = cfg.dataDir;
        ExecStart = lib.getExe cfg.package;
        Restart = "on-failure";
        # Effect's Bun runtime exits with 130 on a clean SIGTERM.
        SuccessExitStatus = "130";
        StateDirectory = "garage-planner";
        StateDirectoryMode = "0700";
        UMask = "0077";
        NoNewPrivileges = true;
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        ReadWritePaths = [ cfg.dataDir ];
      } // lib.optionalAttrs (cfg.calendarDatabasePath != null) {
        ReadOnlyPaths = [ cfg.calendarDatabasePath ];
      } // lib.optionalAttrs (cfg.environmentFile != null) {
        EnvironmentFile = cfg.environmentFile;
      };
    };
  };
}
