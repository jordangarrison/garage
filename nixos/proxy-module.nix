{ config, lib, ... }:
let
  cfg = config.services.garage-proxy;
  reservedAppNames = [
    "api"
    "assets"
    "board"
    "calendar"
    "mcp"
    "planner"
    "reminders"
    "rpc"
    "settings"
  ];
  upstream = port: "127.0.0.1:${toString port}";
  appRoute = name: port: ''
    @${name} path /${name} /${name}/*
    handle @${name} {
      uri strip_prefix /${name}
      reverse_proxy ${upstream port}
    }
  '';
in
{
  options.services.garage-proxy = {
    enable = lib.mkEnableOption "the Garage Caddy reverse proxy";

    host = lib.mkOption {
      type = lib.types.nonEmptyStr;
      default = "localhost";
      example = "garage.example.net";
      description = "Caddy site address for the shared Garage origin.";
    };

    hubPort = lib.mkOption {
      type = lib.types.port;
      default = 3000;
      description = "Loopback port for Hub, which serves the root path.";
    };

    plannerPort = lib.mkOption {
      type = lib.types.port;
      default = 3001;
      description = "Loopback port for Planner, which serves /planner/.";
    };

    extraApps = lib.mkOption {
      type = lib.types.attrsOf lib.types.port;
      default = { };
      example = { recipes = 3002; };
      description = "Extra app mount names and loopback ports. The proxy strips each mount prefix.";
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = lib.all (name: !(builtins.elem name reservedAppNames) && builtins.match "[a-z][a-z0-9-]*" name != null) (
          builtins.attrNames cfg.extraApps
        );
        message = "Garage extraApps names must be lowercase path segments and cannot collide with reserved Hub or Planner routes.";
      }
    ];

    services.caddy = {
      enable = true;
      virtualHosts.${cfg.host}.extraConfig = ''
        ${lib.concatStringsSep "\n" (lib.mapAttrsToList appRoute (cfg.extraApps // { planner = cfg.plannerPort; }))}
        handle {
          reverse_proxy ${upstream cfg.hubPort}
        }
      '';
    };
  };
}
