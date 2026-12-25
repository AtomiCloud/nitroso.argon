{
  inputs = {
    # util
    flake-utils.url = "github:numtide/flake-utils";
    treefmt-nix.url = "github:numtide/treefmt-nix";
    pre-commit-hooks.url = "github:cachix/pre-commit-hooks.nix";

    # registry
    nixpkgs.url = "nixpkgs/88195a94f390381c6afcdaa933c2f6ff93959cb4";
    nixpkgs-2411.url = "nixpkgs/nixos-24.11";
    atomipkgs.url = "github:AtomiCloud/nix-registry/v6";
    # swagger_typescript_api 13.6.8 (registry v6) has a different CLI and writes a different
    # client than the 13.0.3 the committed src/lib/api/core was generated with: keep 13.0.3.
    atomipkgs-sdk.url = "github:kirinnee/test-nix-repo/v28.0.0";
  };
  outputs =
    { self

      # utils
    , flake-utils
    , treefmt-nix
    , pre-commit-hooks

      # registries
    , atomipkgs
    , atomipkgs-sdk
    , nixpkgs
    , nixpkgs-2411

    } @inputs:
    (flake-utils.lib.eachDefaultSystem
      (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          pkgs-2411 = nixpkgs-2411.legacyPackages.${system};
          atomi = atomipkgs.packages.${system};
          atomi-sdk = atomipkgs-sdk.packages.${system};
          pre-commit-lib = pre-commit-hooks.lib.${system};
        in
        with rec {
          pre-commit = import ./nix/pre-commit.nix {
            inherit packages pre-commit-lib formatter;
          };
          formatter = import ./nix/fmt.nix {
            inherit treefmt-nix pkgs;
          };
          packages = import ./nix/packages.nix
            {
              inherit pkgs pkgs-2411 atomi atomi-sdk;
            };
          env = import ./nix/env.nix {
            inherit pkgs packages;
          };
          devShells = import ./nix/shells.nix {
            inherit pkgs env packages;
            shellHook = checks.pre-commit-check.shellHook;
          };
          checks = {
            pre-commit-check = pre-commit;
            format = formatter;
          };
        };
        {
          inherit checks formatter packages devShells;
        }
      )
    )
  ;

}
