/// <reference types="vite/client" />
/// <reference path="./css-tree.d.ts" />

interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  connectionMode?: "owner" | "member";
}

interface OAuthConfig {
  [key: string]: string | undefined;
  githubClientId?: string;
  dropboxClientId?: string;
  googleDriveClientId?: string;
  osfClientId?: string;
}

interface ElectronAPI {
  getApiBaseUrl: () => string;
  openExternal: (url: string) => Promise<void>;
  startOAuthFlow: (config: {
    provider: string;
    clientId: string;
    scope: string;
    state: string;
  }) => Promise<{
    success: boolean;
    code?: string;
    state?: string;
    error?: string;
  }>;
  saveCsvZip: (
    files: Array<{ name: string; content: string }>,
    defaultName: string,
  ) => Promise<{ success: boolean; error?: string }>;
  saveExportedZip: (
    apiPath: string,
    defaultName: string,
  ) => Promise<{ success: boolean; error?: string }>;
  saveJsonFile: (
    content: string,
    defaultName: string,
  ) => Promise<{ success: boolean; error?: string }>;
  readFirebaseConfig: () => Promise<FirebaseConfig | null>;
  writeFirebaseConfig: (
    config: FirebaseConfig,
  ) => Promise<{ success: boolean; error?: string }>;
  deleteFirebaseConfig: () => Promise<{ success: boolean; error?: string }>;
  restartApp: () => Promise<{ success: boolean }>;
  readOauthConfig: () => Promise<OAuthConfig | null>;
  writeOauthConfig: (
    config: OAuthConfig,
  ) => Promise<{ success: boolean; error?: string }>;
  deleteOauthConfig: () => Promise<{ success: boolean; error?: string }>;
  startBackendSetup: (
    args: string[],
    token?: string,
  ) => Promise<{ id?: string; error?: string }>;
  writeBackendSetupInput: (
    id: string,
    text: string,
  ) => Promise<{ success: boolean; error?: string }>;
  killBackendSetup: (
    id: string,
  ) => Promise<{ success: boolean; error?: string }>;
  onBackendSetupOutput: (
    callback: (data: {
      id: string;
      stream: "stdout" | "stderr";
      text: string;
    }) => void,
  ) => () => void;
  onBackendSetupExit: (
    callback: (data: {
      id: string;
      code: number | null;
      error: string | null;
      output: string;
    }) => void,
  ) => () => void;
  writeBackendEnv: (env: Record<string, string>) => Promise<{
    success: boolean;
    error?: string;
    envPath?: string;
  }>;
  backendSetupApi: (payload: {
    action: string;
    token?: string;
    projectId?: string;
    billingAccountName?: string;
    state?: {
      projectId?: string;
      token?: string;
      configSaved?: boolean;
      billingDone?: boolean;
      firestoreDone?: boolean;
      authDone?: boolean;
      deployed?: boolean;
      googleAuthNeedsConsole?: boolean;
    };
  }) => Promise<{
    success: boolean;
    error?: string;
    state?: Record<string, unknown> | null;
    projects?: Array<{
      projectId: string;
      displayName: string;
      projectNumber?: string;
    }>;
    accounts?: Array<{ name: string; displayName: string; open?: boolean }>;
    enabled?: boolean;
    emailEnabled?: boolean;
    googleEnabled?: boolean;
    googleNeedsConsole?: boolean;
  }>;
}

interface Window {
  electron?: ElectronAPI;
}
