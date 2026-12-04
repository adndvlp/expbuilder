import { fireEvent, render, screen } from "@testing-library/react";
import type { User } from "firebase/auth";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getStorageCatalog, connectStorageOAuth, exchangeStorageOAuth } from "../../lib/storageConnections";
import { getUserTokens } from "../../pages/ExperimentBuilder/components/Timeline/hooks/useUserTokens";
import { StorageSelectModal } from "../../pages/ExperimentBuilder/components/Timeline/StorageSelectModal";
import { StorageConnections } from "../../pages/Settings/components/StorageConnections";

const { user, getDoc } = vi.hoisted(() => ({
  user: { uid: "account", getIdToken: vi.fn(async () => "account-token") },
  getDoc: vi.fn(),
}));
vi.mock("../../lib/firebase", () => ({ auth: { currentUser: user }, db: {} }));
vi.mock("firebase/firestore", () => ({ doc: vi.fn(), getDoc }));
vi.mock("../../lib/oauthState", () => ({ fetchOAuthState: vi.fn(async () => "signed-state") }));

const provider = {
  id: "googledrive", name: "Google Drive", configured: true, connected: true,
  publishable: true, actions: ["oauth", "disconnect"], clientId: "active-backend-client-id",
};

afterEach(() => {
  vi.unstubAllGlobals();
  delete window.electron;
  getDoc.mockReset();
});

describe("the active backend's storage catalog", () => {
  it("uses catalog IDs and names for publish without reading old credential fields", async () => {
    const fetch = vi.fn(async () => Response.json({
      success: true, githubConnected: true, providers: [
        { ...provider, id: "another-storage", name: "Another Storage" },
        { ...provider, connected: false },
        { ...provider, id: "read-only", publishable: false },
      ],
    }));
    vi.stubGlobal("fetch", fetch);
    await expect(getUserTokens(user.uid)).resolves.toMatchObject({
      github: true, storageOptions: [{ id: "another-storage", name: "Another Storage" }],
    });
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/getStorageProviders"), {
      headers: { Authorization: "Bearer account-token" },
    });
    expect(getDoc).not.toHaveBeenCalled();
  });

  it("falls back when the endpoint is absent and surfaces authentication failures", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ message: "Sign in again" }, { status: 401 })));
    await expect(getStorageCatalog(user as User)).resolves.toBeNull();
    await expect(getUserTokens(user.uid)).rejects.toThrow("Sign in again");
    expect(getDoc).not.toHaveBeenCalled();
  });

  it("probes the existing backend contract when a missing function cannot be read across origins", async () => {
    const getCatalog = () => getStorageCatalog(user as User);
    vi.stubGlobal("fetch", vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ success: true, clientIds: {} })));
    await expect(getCatalog()).resolves.toBeNull();

    vi.stubGlobal("fetch", vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ success: true, clientIds: {} }, {
        headers: { "X-ExpBuilder-Storage-Catalog": "1" },
      })));
    await expect(getCatalog()).rejects.toThrow("Failed to fetch");
  });

  it("starts the installed OAuth integration and completes with an explicit JSON response", async () => {
    const startOAuthFlow = vi.fn(async () => ({ success: true, code: "authorization-code", state: "signed-state" }));
    window.electron = { startOAuthFlow } as unknown as typeof window.electron;
    const fetch = vi.fn(async (_url: URL) => Response.json({ success: true }));
    vi.stubGlobal("fetch", fetch);
    await expect(connectStorageOAuth(provider)).resolves.toBe("completed");
    expect(startOAuthFlow).toHaveBeenCalledWith(expect.objectContaining({
      provider: "google-drive", clientId: provider.clientId, state: "signed-state",
    }));
    const [callback] = fetch.mock.calls[0];
    expect(callback.pathname).toMatch(/\/storageOAuthCallback$/);
    expect(Object.fromEntries(callback.searchParams)).toMatchObject({
      provider: "googledrive", code: "authorization-code", state: "signed-state", response: "json",
      redirect_uri: "http://localhost:8888/callback",
    });
  });

  it("retains the provider's web callback on older backends", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    const { legacyUrl } = await exchangeStorageOAuth("dropbox", "code", "signed-state", "http://localhost:5173/dropbox-callback");
    expect(new URL(legacyUrl!).pathname).toMatch(/\/dropboxOAuthCallback$/);
  });

  it("allows the user to select a provider with only catalog metadata", () => {
    const confirm = vi.fn();
    render(<StorageSelectModal isOpen availableStorages={[provider, { id: "another-storage", name: "Another Storage" }]}
      onConfirm={confirm} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Another Storage" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(confirm).toHaveBeenCalledWith("another-storage");
  });

  it("refreshes Settings after disconnecting the active account's provider", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ success: true, githubConnected: true, providers: [provider] }))
      .mockResolvedValueOnce(Response.json({ success: true }))
      .mockResolvedValueOnce(Response.json({ success: true, githubConnected: true, providers: [
        { ...provider, connected: false, actions: ["oauth"] },
      ] }));
    vi.stubGlobal("fetch", fetch);
    render(<StorageConnections user={user as User} />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    expect(await screen.findByRole("button", { name: "Connect" })).toBeInTheDocument();
    expect(fetch).toHaveBeenNthCalledWith(2, expect.stringContaining("/disconnectStorageProvider"),
      expect.objectContaining({ body: JSON.stringify({ provider: provider.id }) }));
  });
});
