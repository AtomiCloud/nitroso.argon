// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
declare global {
  interface Window {
    /** Deadline for revealing server-rendered event text if hydration cannot finish. */
    __viewerTzFailsafe?: number;
  }
  namespace App {
    // interface Error {}
    interface Locals {
      locale: string;
      viewerTimeZone: string | null;
    }
    interface PageData {
      locale: string;
      viewerTimeZone: string | null;
    }
    // interface Platform {}
  }
}

interface Tokens {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
}

declare module '@auth/core/type' {
  interface Session {
    access_token?: string;
    scopes?: string[];
    roles?: string[];
    permissions?: string[];
  }
}

declare module '@auth/core/jwt' {
  interface JWT {
    scopes: string[];
    roles: string[];
    permissions: string[];
    raw?: Tokens;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    error?: any;
  }
}

export {};
