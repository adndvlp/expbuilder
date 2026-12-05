import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { getIntegration } from "../../../lib/integrations";
import {
  connectStorageOAuth,
  disconnectStorageProvider,
  getStorageCatalog,
  type StorageCatalog,
  type StorageConnection,
} from "../../../lib/storageConnections";
import DropboxToken from "../Dropbox/DropboxToken";
import GoogleDriveToken from "../GoogleDrive/GoogleDriveToken";
import OsfToken from "../OsfToken";

export function StorageConnections({ user }: { user: User }) {
  const [catalog, setCatalog] = useState<StorageCatalog | null>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const requestVersion = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++requestVersion.current;
    try {
      const next = await getStorageCatalog(user);
      if (request === requestVersion.current) {
        setCatalog(next);
        setError("");
      }
      return next;
    } catch (failure) {
      if (request === requestVersion.current) {
        setError(failure instanceof Error ? failure.message : "Could not load storage accounts");
      }
      throw failure;
    }
  }, [user]);

  useEffect(() => {
    const load = () => { void refresh().catch(() => {}); };
    load();
    window.addEventListener("focus", load);
    return () => {
      requestVersion.current++;
      window.removeEventListener("focus", load);
    };
  }, [refresh, attempt]);

  if (error) {
    return (
      <div className="token-item">
        <span role="alert">{error}</span>
        <button className="token-button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>Retry</button>
      </div>
    );
  }
  if (catalog === undefined) return <span className="loading-message">Loading storage accounts...</span>;
  if (catalog === null) return <><GoogleDriveToken /><DropboxToken /><OsfToken /></>;

  return catalog.providers.map((connection) => connection.id === "osf" && connection.actions.includes("manual-token") ? (
    <OsfToken key={connection.id} connection={connection} onChange={refresh} />
  ) : (
    <StorageConnectionRow key={connection.id} user={user} connection={connection} onChange={refresh} />
  ));
}

function StorageConnectionRow({ user, connection, onChange }: {
  user: User;
  connection: StorageConnection;
  onChange: () => Promise<StorageCatalog | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canConnect = connection.actions.includes("oauth") && Boolean(getIntegration(connection.id));
  const canDisconnect = connection.actions.includes("disconnect");

  async function run(action: "connect" | "disconnect") {
    setBusy(true);
    setError("");
    try {
      if (action === "disconnect") {
        await disconnectStorageProvider(user, connection.id);
        await onChange();
      } else if ((await connectStorageOAuth(connection)) === "completed") {
        const updated = await onChange();
        if (!updated?.providers.some(({ id, connected }) => id === connection.id && connected)) {
          throw new Error("The provider did not report a connected account");
        }
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update this connection");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="token-item">
      <div className="token-info">
        <span className="token-name">{connection.name}</span>
        <span className={`token-status ${connection.connected ? "connected" : "not-connected"}`}>
          {connection.connected ? "✓ Connected" : canConnect ? "⚠ Not connected" : "OAuth unavailable"}
        </span>
        {error && <span role="alert">{error}</span>}
      </div>
      {connection.connected && canDisconnect ? (
        <button className="token-button disconnect" onClick={() => void run("disconnect")} disabled={busy}>
          {busy ? "Disconnecting..." : "Disconnect"}
        </button>
      ) : !connection.connected && canConnect && (
        <button className="token-button connect" onClick={() => void run("connect")} disabled={busy}>
          {busy ? "Connecting..." : "Connect"}
        </button>
      )}
    </div>
  );
}
