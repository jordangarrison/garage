# NixOS service for the Garage hub.
#
# apps/hub is not packaged yet. The default package is a placeholder so this
# module evaluates. Point `package` or `appDir` at a built hub before use.
# The service runs: bun <appDir>/server/main.ts
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.garage-hub;

  # Relative Bun entry inside appDir. Change this when apps/hub/server exists
  # if the server entry is not server/main.ts.
  hubEntry = "server/main.ts";

  # Store path that evaluates before a real hub build exists.
  placeholder = pkgs.runCommand "garage-hub-placeholder" {
    meta.description = "Placeholder garage-hub tree. Set services.garage-hub.package or appDir.";
  } ''
    mkdir -p "$out/server"
    cat > "$out/server/main.ts" <<'EOF'
    console.error("garage-hub is not packaged yet. Set services.garage-hub.package or services.garage-hub.appDir.");
    process.exit(1);
    EOF
  '';
in
{
  options.services.garage-hub = {
    enable = lib.mkEnableOption "the Garage hub service";

    package = lib.mkOption {
      type = lib.types.package;
      default = placeholder;
      defaultText = "placeholder package (override with a built hub)";
      description = ''
        Built Garage hub package. The service runs it with `pkgs.bun`.
        Override this with the built hub package. `appDir` defaults to this
        package when you do not set `appDir`.
      '';
    };

    appDir = lib.mkOption {
      type = lib.types.path;
      default = cfg.package;
      defaultText = lib.literalExpression "config.services.garage-hub.package";
      description = ''
        Directory Bun runs. Defaults to `package`.
        Set this to a built hub directory when you do not wrap that directory
        as a package. The directory must contain `server/main.ts`.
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
