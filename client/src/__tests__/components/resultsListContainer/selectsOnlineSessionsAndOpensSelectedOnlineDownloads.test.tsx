import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ResultsList from "../../../pages/ExperimentBuilder/components/ResultsList";

const mocks = vi.hoisted(() => ({
  socketHandlers: {} as Record<string, (...args: any[]) => void>,
  socketEmit: vi.fn(),
  socketDisconnect: vi.fn(),
  experimentID: "exp-123" as string | null,
  collection: vi.fn((...segments: unknown[]) => segments.slice(1).join("/")),
  getDocs: vi.fn(),
  openExternal: vi.fn(),
  getFirebaseAuth: vi.fn(),
}));

vi.mock("socket.io-client", () => ({
  io: vi.fn(() => ({
    on: vi.fn((event: string, callback: (...args: any[]) => void) => {
      mocks.socketHandlers[event] = callback;
    }),
    emit: mocks.socketEmit,
    disconnect: mocks.socketDisconnect,
  })),
}));

vi.mock("firebase/firestore", () => ({
  collection: mocks.collection,
  getDocs: mocks.getDocs,
}));

vi.mock("../../../lib/openExternal", () => ({
  openExternal: mocks.openExternal,
}));

vi.mock("../../../lib/firebase", () => ({
  auth: null,
  getFirebaseDb: async () => ({}),
  getFirebaseAuth: mocks.getFirebaseAuth,
}));

vi.mock("../../../pages/ExperimentBuilder/hooks/useExperimentID", () => ({
  useExperimentID: () => mocks.experimentID,
}));

vi.mock("react-switch", () => ({
  default: ({
    checked,
    onChange,
  }: {
    checked: boolean;
    onChange: (checked: boolean) => void;
  }) => (
    <button
      type="button"
      aria-label="toggle switch"
      data-checked={String(checked)}
      onClick={() => onChange(!checked)}
    />
  ),
}));

function okJson(payload: unknown): Response {
  return {
    ok: true,
    json: vi.fn(async () => payload),
    text: vi.fn(async () => "csv,data"),
    arrayBuffer: vi.fn(async () => new Uint8Array([1, 2, 3]).buffer),
  } as unknown as Response;
}

const sessionsFixture = [
  {
    _id: "preview-1",
    sessionId: "exp_result_preview",
    createdAt: "2026-05-24T08:00:00.000Z",
    state: "completed",
  },
  {
    _id: "local-1",
    sessionId: "local-1",
    createdAt: "2026-05-24T10:00:00.000Z",
    state: "completed",
    metadata: {
      browser: "Chrome",
      browserVersion: "125",
      os: "macOS",
      screenResolution: "1440x900",
    },
  },
  {
    _id: "online-db",
    sessionId: "online_1",
    createdAt: "2026-05-24T09:00:00.000Z",
    state: "completed",
    isOnline: true,
  },
];

const localFiles = [
  {
    id: "file-1",
    sessionId: "local-1",
    filename: "response.png",
    originalName: "response.png",
    mimeType: "image/png",
    sizeBytes: 2048,
    uploadedAt: "2026-05-24T10:01:00.000Z",
    url: "/files/response.png",
  },
];

describe("ResultsList container", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    mocks.socketHandlers = {};
    mocks.experimentID = "exp-123";
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "http://localhost:3000/api/session-results/exp-123") {
        return okJson({ sessions: sessionsFixture });
      }
      if (url === "http://localhost:3000/api/participant-files/exp-123") {
        return okJson(localFiles);
      }
      if (
        url ===
        "http://localhost:3000/api/participant-files/exp-123?sessionId=local-1"
      ) {
        return okJson(localFiles);
      }
      if (
        url === "http://localhost:3000/api/participant-files/exp-123/file-1" &&
        init?.method === "DELETE"
      ) {
        return okJson({ success: true });
      }
      if (url === "http://localhost:3000/api/download-sessions-zip") {
        return okJson({ success: true });
      }
      if (
        String(url).startsWith(
          "http://localhost:3000/api/session-results/local-1/exp-123",
        ) &&
        init?.method === "DELETE"
      ) {
        return okJson({ success: true });
      }
      return okJson({ success: true });
    }) as unknown as typeof fetch;
    mocks.getDocs.mockImplementation(async (collectionPath: string) => {
      if (String(collectionPath).includes("participant_files")) {
        return {
          docs: [
            {
              id: "online-file-1",
              data: () => ({
                fileId: "online-file-1",
                sessionId: "online-session-1",
                filename: "online-upload.txt",
                originalName: "online-upload.txt",
                mimeType: "text/plain",
                sizeBytes: 1024,
                uploadedAt: "2026-05-24T12:01:00.000Z",
                url: "https://storage.test/online-upload.txt",
              }),
            },
          ],
        };
      }

      return {
        docs: [
          {
            id: "online-doc-1",
            data: () => ({
              sessionId: "online-session-1",
              createdAt: "2026-05-24T12:00:00.000Z",
              state: "completed",
              metadata: {
                browser: "Firefox",
                os: "Windows",
                screenResolution: "1920x1080",
              },
              fileUrl: "https://storage.test/session.csv",
            }),
          },
        ],
      };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("selects online sessions and opens selected online downloads", async () => {
    render(<ResultsList activeTab="online" />);

    expect(await screen.findByText("online-session-1")).toBeInTheDocument();
    vi.useFakeTimers();

    fireEvent.click(screen.getByText("Select sessions"));
    fireEvent.click(screen.getAllByLabelText("toggle switch")[1]);
    fireEvent.click(screen.getByText("Download (1)"));

    act(() => {
      vi.runOnlyPendingTimers();
    });

    expect(mocks.openExternal).toHaveBeenCalledWith(
      "https://storage.test/session.csv",
    );

    vi.useRealTimers();
  });

  it("downloads confirmed CSVs from the active backend and continues a batch after a failure", async () => {
    vi.stubEnv("DEV", false);
    mocks.getFirebaseAuth.mockResolvedValue({
      app: { options: { projectId: "active-backend" } },
      authStateReady: async () => {},
      currentUser: { getIdToken: async () => "firebase-id-token" },
    });
    mocks.getDocs.mockResolvedValue({ docs: ["dropbox", "missing", "drive", "pending"].map((id) => ({
      id,
      data: () => ({ sessionId: id, state: "completed", exportStatus: id === "pending" ? "pending" : "confirmed", exportedCount: 1 }),
    })) });
    const url = "https://us-central1-active-backend.cloudfunctions.net/apiData";
    const downloads = vi.fn(async (body: { sessionId: string }) => body.sessionId === "missing"
      ? new Response(JSON.stringify({ message: "The CSV is missing from the original storage provider." }), { status: 404 })
      : new Response(
          `response\n${body.sessionId}`,
          { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="verified_${body.sessionId}.csv"` } },
        ));
    const localFetch = globalThis.fetch;
    const fetchMock = vi.fn(async (request: string, init?: RequestInit) => {
      if (request !== url) return localFetch(request, init);
      expect(init?.headers).toMatchObject({ Authorization: "Bearer firebase-id-token" });
      return downloads(JSON.parse(String(init?.body)));
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = vi.fn(() => "blob:csv");
      static revokeObjectURL = vi.fn();
    });
    const files: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      files.push(this.download);
    });

    render(<ResultsList activeTab="online" />);
    const row = (await screen.findByText("dropbox")).closest("tr")!;
    expect(screen.getByText("CSV pending")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Download" }));
    await waitFor(() => expect(files).toEqual(["verified_dropbox.csv"]));

    fireEvent.click(screen.getByRole("button", { name: "Select sessions" }));
    fireEvent.click(screen.getAllByLabelText("toggle switch")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Download (4)" }));

    expect(await screen.findByText(/missing — The CSV is missing/)).toBeInTheDocument();
    expect(files).toEqual(["verified_dropbox.csv", "verified_dropbox.csv", "verified_drive.csv"]);
    expect(downloads.mock.calls.map(([body]) => body)).toEqual(
      ["dropbox", "dropbox", "missing", "drive"].map((sessionId) => ({ action: "download", experimentID: "exp-123", sessionId })),
    );
    expect(mocks.openExternal).not.toHaveBeenCalled();
  });
});
