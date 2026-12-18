
// this file is generated — do not edit it


/// <reference types="@sveltejs/kit" />

/**
 * Environment variables [loaded by Vite](https://vitejs.dev/guide/env-and-mode.html#env-files) from `.env` files and `process.env`. Like [`$env/dynamic/private`](https://kit.svelte.dev/docs/modules#$env-dynamic-private), this module cannot be imported into client-side code. This module only includes variables that _do not_ begin with [`config.kit.env.publicPrefix`](https://kit.svelte.dev/docs/configuration#env) _and do_ start with [`config.kit.env.privatePrefix`](https://kit.svelte.dev/docs/configuration#env) (if configured).
 * 
 * _Unlike_ [`$env/dynamic/private`](https://kit.svelte.dev/docs/modules#$env-dynamic-private), the values exported from this module are statically injected into your bundle at build time, enabling optimisations like dead code elimination.
 * 
 * ```ts
 * import { API_KEY } from '$env/static/private';
 * ```
 * 
 * Note that all environment variables referenced in your code should be declared (for example in an `.env` file), even if they don't have a value until the app is deployed:
 * 
 * ```
 * MY_FEATURE_FLAG=""
 * ```
 * 
 * You can override `.env` values from the command line like so:
 * 
 * ```bash
 * MY_FEATURE_FLAG="enabled" npm run dev
 * ```
 */
declare module '$env/static/private' {
	export const TMUX: string;
	export const OCI_CLI_REGION: string;
	export const STUDIO_AGENT_ID: string;
	export const USER: string;
	export const AI_AGENT: string;
	export const CLAUDE_CODE_ENTRYPOINT: string;
	export const npm_config_user_agent: string;
	export const STUDIO_AGENT_SECRET: string;
	export const GIT_EDITOR: string;
	export const CLAUDE_SECURESTORAGE_CONFIG_DIR: string;
	export const npm_node_execpath: string;
	export const SHLVL: string;
	export const DISABLE_INSTALLATION_CHECKS: string;
	export const CLAUDE_CODE_MESSAGING_TOKEN: string;
	export const CLAUDE_CODE_SESSION_ATTENDED: string;
	export const COMPARTMENT_ID: string;
	export const VAULT_ADDR: string;
	export const npm_config_noproxy: string;
	export const HOME: string;
	export const OLDPWD: string;
	export const FY_PACK_ROUTING: string;
	export const TERM_PROGRAM_VERSION: string;
	export const npm_package_json: string;
	export const ANTHROPIC_DEFAULT_SONNET_MODEL: string;
	export const FY_SESSION_MODE: string;
	export const OCI_OKE_ENDPOINT: string;
	export const FY_QUESTION_FILE: string;
	export const MANAGERPID: string;
	export const CLAUDE_CODE_CHILD_SESSION: string;
	export const npm_config_userconfig: string;
	export const npm_config_local_prefix: string;
	export const DBUS_SESSION_BUS_ADDRESS: string;
	export const SYSTEMD_EXEC_PID: string;
	export const FY_RUNTIME: string;
	export const npm_config_engine_strict: string;
	export const COLORTERM: string;
	export const FY_HYPERMEDIA: string;
	export const FY_SESSION_BOARD_CAPABILITY: string;
	export const USE_BUILTIN_RIPGREP: string;
	export const SOPS_AGE_KEY_FILE: string;
	export const COLOR: string;
	export const FY_SESSION_ID: string;
	export const CLAUDE_CONFIG_DIR: string;
	export const FY_MCP_MOBBIN_4AAC6B305165A018_TOKEN: string;
	export const FY_SUB_FERRET: string;
	export const LOGNAME: string;
	export const FY_MEDIA_DIR: string;
	export const _: string;
	export const npm_config_prefix: string;
	export const npm_config_npm_version: string;
	export const MEMORY_PRESSURE_WATCH: string;
	export const CLAUDE_CODE_CHILD_NOTES_DIR: string;
	export const CU_TEAM_ID: string;
	export const TERM: string;
	export const npm_config_cache: string;
	export const BUN_JSC_sampleInterval: string;
	export const ANTHROPIC_DEFAULT_OPUS_MODEL: string;
	export const npm_config_node_gyp: string;
	export const PATH: string;
	export const INVOCATION_ID: string;
	export const NODE: string;
	export const npm_package_name: string;
	export const XDG_RUNTIME_DIR: string;
	export const COREPACK_ENABLE_AUTO_PIN: string;
	export const K8S_EKS_EXTRA_CLUSTER_SPECS: string;
	export const FY_PACK: string;
	export const FY_SESSION_TOKEN: string;
	export const CLAUDE_EFFORT: string;
	export const LANG: string;
	export const ANTHROPIC_DEFAULT_HAIKU_MODEL: string;
	export const NoDefaultCurrentDirectoryInExePath: string;
	export const CLAUDE_PID: string;
	export const GNUPGHOME: string;
	export const __HM_ZSH_SESS_VARS_SOURCED: string;
	export const TERM_PROGRAM: string;
	export const npm_lifecycle_script: string;
	export const FY_LEARNING_PASSIVE: string;
	export const SSH_AUTH_SOCK: string;
	export const SHELL: string;
	export const npm_package_version: string;
	export const npm_lifecycle_event: string;
	export const LOCALE_ARCHIVE_2_27: string;
	export const REPOS: string;
	export const CLAUDE_CODE_SESSION_ID: string;
	export const CLAUDECODE: string;
	export const npm_config_globalconfig: string;
	export const npm_config_init_module: string;
	export const FY_HOME: string;
	export const PWD: string;
	export const DISABLE_AUTOUPDATER: string;
	export const npm_execpath: string;
	export const FY_CLOUDFLARED: string;
	export const XDG_DATA_DIRS: string;
	export const CLAUDE_CODE_EXECPATH: string;
	export const npm_config_global_prefix: string;
	export const FY_AGENDA: string;
	export const __HM_SESS_VARS_SOURCED: string;
	export const OCI_OKE_CONTROL_PLANE_NSG_ID: string;
	export const npm_config_allow_scripts: string;
	export const npm_command: string;
	export const MEMORY_PRESSURE_WRITE: string;
	export const TMUX_PANE: string;
	export const BUN_JSC_numberOfGCMarkers: string;
	export const FY_CREDENTIAL: string;
	export const CLAUDE_CODE_MESSAGING_SOCKET: string;
	export const EDITOR: string;
	export const INIT_CWD: string;
	export const TEST: string;
	export const VITEST: string;
	export const NODE_ENV: string;
	export const PROD: string;
	export const DEV: string;
	export const BASE_URL: string;
	export const MODE: string;
}

/**
 * Similar to [`$env/static/private`](https://kit.svelte.dev/docs/modules#$env-static-private), except that it only includes environment variables that begin with [`config.kit.env.publicPrefix`](https://kit.svelte.dev/docs/configuration#env) (which defaults to `PUBLIC_`), and can therefore safely be exposed to client-side code.
 * 
 * Values are replaced statically at build time.
 * 
 * ```ts
 * import { PUBLIC_BASE_URL } from '$env/static/public';
 * ```
 */
declare module '$env/static/public' {
	
}

/**
 * This module provides access to runtime environment variables, as defined by the platform you're running on. For example if you're using [`adapter-node`](https://github.com/sveltejs/kit/tree/main/packages/adapter-node) (or running [`vite preview`](https://kit.svelte.dev/docs/cli)), this is equivalent to `process.env`. This module only includes variables that _do not_ begin with [`config.kit.env.publicPrefix`](https://kit.svelte.dev/docs/configuration#env) _and do_ start with [`config.kit.env.privatePrefix`](https://kit.svelte.dev/docs/configuration#env) (if configured).
 * 
 * This module cannot be imported into client-side code.
 * 
 * Dynamic environment variables cannot be used during prerendering.
 * 
 * ```ts
 * import { env } from '$env/dynamic/private';
 * console.log(env.DEPLOYMENT_SPECIFIC_VARIABLE);
 * ```
 * 
 * > In `dev`, `$env/dynamic` always includes environment variables from `.env`. In `prod`, this behavior will depend on your adapter.
 */
declare module '$env/dynamic/private' {
	export const env: {
		TMUX: string;
		OCI_CLI_REGION: string;
		STUDIO_AGENT_ID: string;
		USER: string;
		AI_AGENT: string;
		CLAUDE_CODE_ENTRYPOINT: string;
		npm_config_user_agent: string;
		STUDIO_AGENT_SECRET: string;
		GIT_EDITOR: string;
		CLAUDE_SECURESTORAGE_CONFIG_DIR: string;
		npm_node_execpath: string;
		SHLVL: string;
		DISABLE_INSTALLATION_CHECKS: string;
		CLAUDE_CODE_MESSAGING_TOKEN: string;
		CLAUDE_CODE_SESSION_ATTENDED: string;
		COMPARTMENT_ID: string;
		VAULT_ADDR: string;
		npm_config_noproxy: string;
		HOME: string;
		OLDPWD: string;
		FY_PACK_ROUTING: string;
		TERM_PROGRAM_VERSION: string;
		npm_package_json: string;
		ANTHROPIC_DEFAULT_SONNET_MODEL: string;
		FY_SESSION_MODE: string;
		OCI_OKE_ENDPOINT: string;
		FY_QUESTION_FILE: string;
		MANAGERPID: string;
		CLAUDE_CODE_CHILD_SESSION: string;
		npm_config_userconfig: string;
		npm_config_local_prefix: string;
		DBUS_SESSION_BUS_ADDRESS: string;
		SYSTEMD_EXEC_PID: string;
		FY_RUNTIME: string;
		npm_config_engine_strict: string;
		COLORTERM: string;
		FY_HYPERMEDIA: string;
		FY_SESSION_BOARD_CAPABILITY: string;
		USE_BUILTIN_RIPGREP: string;
		SOPS_AGE_KEY_FILE: string;
		COLOR: string;
		FY_SESSION_ID: string;
		CLAUDE_CONFIG_DIR: string;
		FY_MCP_MOBBIN_4AAC6B305165A018_TOKEN: string;
		FY_SUB_FERRET: string;
		LOGNAME: string;
		FY_MEDIA_DIR: string;
		_: string;
		npm_config_prefix: string;
		npm_config_npm_version: string;
		MEMORY_PRESSURE_WATCH: string;
		CLAUDE_CODE_CHILD_NOTES_DIR: string;
		CU_TEAM_ID: string;
		TERM: string;
		npm_config_cache: string;
		BUN_JSC_sampleInterval: string;
		ANTHROPIC_DEFAULT_OPUS_MODEL: string;
		npm_config_node_gyp: string;
		PATH: string;
		INVOCATION_ID: string;
		NODE: string;
		npm_package_name: string;
		XDG_RUNTIME_DIR: string;
		COREPACK_ENABLE_AUTO_PIN: string;
		K8S_EKS_EXTRA_CLUSTER_SPECS: string;
		FY_PACK: string;
		FY_SESSION_TOKEN: string;
		CLAUDE_EFFORT: string;
		LANG: string;
		ANTHROPIC_DEFAULT_HAIKU_MODEL: string;
		NoDefaultCurrentDirectoryInExePath: string;
		CLAUDE_PID: string;
		GNUPGHOME: string;
		__HM_ZSH_SESS_VARS_SOURCED: string;
		TERM_PROGRAM: string;
		npm_lifecycle_script: string;
		FY_LEARNING_PASSIVE: string;
		SSH_AUTH_SOCK: string;
		SHELL: string;
		npm_package_version: string;
		npm_lifecycle_event: string;
		LOCALE_ARCHIVE_2_27: string;
		REPOS: string;
		CLAUDE_CODE_SESSION_ID: string;
		CLAUDECODE: string;
		npm_config_globalconfig: string;
		npm_config_init_module: string;
		FY_HOME: string;
		PWD: string;
		DISABLE_AUTOUPDATER: string;
		npm_execpath: string;
		FY_CLOUDFLARED: string;
		XDG_DATA_DIRS: string;
		CLAUDE_CODE_EXECPATH: string;
		npm_config_global_prefix: string;
		FY_AGENDA: string;
		__HM_SESS_VARS_SOURCED: string;
		OCI_OKE_CONTROL_PLANE_NSG_ID: string;
		npm_config_allow_scripts: string;
		npm_command: string;
		MEMORY_PRESSURE_WRITE: string;
		TMUX_PANE: string;
		BUN_JSC_numberOfGCMarkers: string;
		FY_CREDENTIAL: string;
		CLAUDE_CODE_MESSAGING_SOCKET: string;
		EDITOR: string;
		INIT_CWD: string;
		TEST: string;
		VITEST: string;
		NODE_ENV: string;
		PROD: string;
		DEV: string;
		BASE_URL: string;
		MODE: string;
		[key: `PUBLIC_${string}`]: undefined;
		[key: `${string}`]: string | undefined;
	}
}

/**
 * Similar to [`$env/dynamic/private`](https://kit.svelte.dev/docs/modules#$env-dynamic-private), but only includes variables that begin with [`config.kit.env.publicPrefix`](https://kit.svelte.dev/docs/configuration#env) (which defaults to `PUBLIC_`), and can therefore safely be exposed to client-side code.
 * 
 * Note that public dynamic environment variables must all be sent from the server to the client, causing larger network requests — when possible, use `$env/static/public` instead.
 * 
 * Dynamic environment variables cannot be used during prerendering.
 * 
 * ```ts
 * import { env } from '$env/dynamic/public';
 * console.log(env.PUBLIC_DEPLOYMENT_SPECIFIC_VARIABLE);
 * ```
 */
declare module '$env/dynamic/public' {
	export const env: {
		[key: `PUBLIC_${string}`]: string | undefined;
	}
}
