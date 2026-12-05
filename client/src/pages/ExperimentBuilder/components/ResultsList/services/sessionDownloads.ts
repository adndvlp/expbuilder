import { openExternal } from "../../../../../lib/openExternal";
import { SessionMeta } from "../types";
import { getApiBaseUrl } from "../../../../../lib/apiBaseUrl";
import { getFirebaseAuth } from "../../../../../lib/firebase";
import { buildFunctionsBaseUrl } from "../../../../../lib/oauthConfig";

const API_URL = getApiBaseUrl();

function saveCsv(csv: string, filename: string) {
  const urlApi = URL;
  const url = urlApi.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => urlApi.revokeObjectURL(url), 0);
  }
}

export async function downloadSessionsZip(
  selected: string[],
  experimentID: string | undefined,
) {
  if (selected.length === 0) return;
  try {
    const response = await fetch(`${API_URL}/api/download-sessions-zip`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionIds: selected, experimentID }),
    });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    // @ts-expect-error - Electron API not typed
    const result = await window.electron.saveZipFile(
      Array.from(new Uint8Array(arrayBuffer)),
      "sessions.zip",
    );
    if (result.success) {
      alert("ZIP saved successfully.");
    } else {
      alert("Failed to save ZIP: " + (result.error || "Unknown error"));
    }
  } catch (error) {
    console.error("Error downloading sessions:", error);
    alert("Failed to download selected sessions");
  }
}

export async function downloadSessionCsv(
  sessionId: string,
  experimentID: string | undefined,
) {
  try {
    const response = await fetch(
      `${API_URL}/api/download-session/${sessionId}/${experimentID}`,
    );
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    saveCsv(await response.text(), `${experimentID}_${sessionId}.csv`);
  } catch (error) {
    console.error("Error downloading session:", error);
    alert("Failed to download session data");
  }
}

type OnlineCsvAction = { kind: "download" } | { kind: "link"; url: string }
  | { kind: "unavailable"; message: string };

export function getOnlineCsvAction(session: SessionMeta): OnlineCsvAction {
  if (session.exportStatus === "confirmed" && (session.exportedCount ?? 0) > 0) {
    return { kind: "download" };
  }
  if (session.exportStatus === "needs_attention") {
    return { kind: "unavailable", message: "Export needs attention" };
  }
  if (session.exportStatus === "empty" || session.exportStatus === "confirmed") {
    return { kind: "unavailable", message: "No CSV data" };
  }
  if (session.exportStatus) return { kind: "unavailable", message: "CSV pending" };

  if (session.fileUrl) {
    try {
      const url = new URL(session.fileUrl);
      if (url.protocol === "https:" && !url.username && !url.password) {
        return { kind: "link", url: session.fileUrl };
      }
    } catch {
      // A historical link can be missing or malformed. Let the API look up its recorded destination.
    }
  }
  if (session.state === "completed" || session.state === "abandoned") return { kind: "download" };
  return { kind: "unavailable", message: "CSV pending" };
}

async function getDownloadConnection() {
  const firebaseAuth = await getFirebaseAuth();
  await firebaseAuth?.authStateReady();
  const user = firebaseAuth?.currentUser;
  if (!user) throw new Error("Sign in to download online results.");

  const projectId = firebaseAuth.app.options.projectId;
  const url = import.meta.env.DEV && import.meta.env.VITE_DATA_API_URL
    ? import.meta.env.VITE_DATA_API_URL
    : projectId && `${buildFunctionsBaseUrl(projectId)}/apiData`;
  if (!url) throw new Error("Firebase is not configured for online results.");
  return { url, token: await user.getIdToken() };
}

export async function downloadOnlineSessions(sessions: SessionMeta[], experimentID: string) {
  let connection: ReturnType<typeof getDownloadConnection> | undefined;
  const failures: string[] = [];
  let linkIndex = 0;
  const downloads: SessionMeta[] = [];

  for (const session of sessions) {
    const action = getOnlineCsvAction(session);
    if (action.kind === "link") {
      if (linkIndex === 0) openExternal(action.url);
      else setTimeout(() => openExternal(action.url), linkIndex * 400);
      linkIndex++;
    } else if (action.kind === "download") {
      downloads.push(session);
    } else {
      failures.push(`${session.displayName || session.sessionId} — ${action.message}`);
    }
  }

  for (const session of downloads) {
    try {
      connection ??= getDownloadConnection();
      const { url, token } = await connection;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "download", experimentID, sessionId: session.sessionId }),
      });
      if (!response.ok) {
        if (response.status === 401) throw new Error("Sign in again to download online results.");
        const result = await response.json().catch(() => null);
        throw new Error(typeof result?.message === "string" ? result.message : "Could not download the CSV. Try again shortly.");
      }
      if (!response.headers.get("Content-Type")?.toLowerCase().startsWith("text/csv")) {
        throw new Error("The download service did not return a CSV.");
      }
      const disposition = response.headers.get("Content-Disposition");
      const filename = disposition?.match(/filename="([A-Za-z0-9._-]+\.csv)"/i)?.[1]
        ?? `${experimentID}_${session.sessionId}.csv`.replace(/[^A-Za-z0-9._-]/g, "_");
      saveCsv(await response.text(), filename);
    } catch (error) {
      const message = error instanceof Error && !(error instanceof TypeError)
        ? error.message : "Could not download the CSV. Try again shortly.";
      failures.push(`${session.displayName || session.sessionId} — ${message}`);
    }
  }

  return failures;
}
