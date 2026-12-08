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
      packages.planner = pkgs.callPackage ./nixos/planner-package.nix { };

      devShells.default = pkgs.mkShell ({
        buildInputs = with pkgs; [
          ast-grep
          bun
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
      nixosModules.hub = import ./nixos/hub-module.nix;
      nixosModules.planner = import ./nixos/planner-module.nix self;
      nixosModules.default = self.nixosModules.hub;
    };
}
