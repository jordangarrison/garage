{
  description = "Garage - Effect Full Stack monorepo";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = {
    self,
    nixpkgs,
    flake-utils,
    ...
  }:
    flake-utils.lib.eachDefaultSystem (system: let
      pkgs = import nixpkgs {
        inherit system;
        config.allowUnfree = true;
      };
      isLinux = pkgs.stdenv.hostPlatform.isLinux;
    in {
      packages = {
        planner = pkgs.callPackage ./nixos/planner-package.nix { };
      } // pkgs.lib.optionalAttrs (pkgs.lib.meta.availableOn pkgs.stdenv.hostPlatform pkgs.bun) {
        hub = pkgs.callPackage ./nixos/hub-package.nix { };
        default = self.packages.${system}.hub;
      };

      devShells.default = pkgs.mkShell ({
        buildInputs = with pkgs; [
          ast-grep
          bun
          curl
          git
          jq
          lefthook
          patchelf
          sops
          typescript
        ];
      } // pkgs.lib.optionalAttrs isLinux {
        NIX_DYNAMIC_LINKER = "${pkgs.stdenv.cc.bintools.dynamicLinker}";
        NIX_RPATH = pkgs.lib.makeLibraryPath [ pkgs.stdenv.cc.cc.lib pkgs.glibc ];
        FALLOW_SKIP_BINARY_VERIFY = "1";
      });
    })
    // {
      nixosModules.hub = import ./nixos/hub-module.nix (pkgs:
        self.packages.${pkgs.stdenv.hostPlatform.system}.hub
      );
      nixosModules.planner = import ./nixos/planner-module.nix self;
      nixosModules.proxy = import ./nixos/proxy-module.nix;
      nixosModules.default = self.nixosModules.hub;
    };
}
