import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dashboard from "../../pages/Dashboard";
import { PromptModal } from "../../pages/Dashboard/PromptModal";
import { auth, getFirebaseAuth } from "../../lib/firebase";

const routerMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
}));

vi.mock("react-router", async () => {
  const actual = await vi.importActual<any>("react-router");
  return {
    ...actual,
    useNavigate: () => routerMocks.navigate,
    Outlet: () => <div data-testid="outlet" />,
  };
});

function okJson(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn(async () => payload),
  } as unknown as Response;
}

function fetchMock() {
  return vi.mocked(globalThis.fetch);
}

describe("PromptModal", () => {
  it("confirms trimmed values, blocks blank input and cancels from overlay or Escape", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { rerender, container } = render(
      <PromptModal
        isOpen={false}
        title="Experiment name:"
        placeholder="Enter name"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    expect(screen.queryByText("Experiment name:")).not.toBeInTheDocument();

    rerender(
      <PromptModal
        isOpen
        title="Experiment name:"
        placeholder="Enter name"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
    fireEvent.submit(container.querySelector("form")!);
    fireEvent.keyDown(container.querySelector(".prompt-modal-content")!, {
      key: "ArrowDown",
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText("Enter name"), {
      target: { value: "  Memory Task  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    expect(onConfirm).toHaveBeenCalledWith("Memory Task");

    fireEvent.keyDown(container.querySelector(".prompt-modal-content")!, {
      key: "Escape",
    });
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector(".prompt-modal-overlay")!);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});

describe("Dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (auth as any).currentUser = { uid: "user-123", getIdToken: vi.fn(async () => "test-id-token") };
    (auth as any).authStateReady = vi.fn(async () => {});
    vi.mocked(getFirebaseAuth).mockResolvedValue(auth);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "http://localhost:3000/api/load-experiments") {
        return okJson({
          experiments: [
            { experimentID: "exp-1", name: "Memory Task" },
            { experimentID: "exp-2", name: "Visual Search" },
          ],
        });
      }
      if (url === "http://localhost:3000/api/create-experiment") {
        return okJson({
          success: true,
          experiment: { experimentID: "exp-3", name: "New Study" },
        });
      }
      if (
        url === "http://localhost:3000/api/delete-experiment/exp-1" &&
        init?.method === "DELETE"
      ) {
        return okJson({ success: true });
      }
      return okJson({});
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (auth as any).currentUser = null;
  });

  it("loads experiments, opens selected experiments and menu routes", async () => {
    render(<Dashboard />);

    expect(await screen.findByText("Memory Task")).toBeInTheDocument();
    expect(screen.getByText("Visual Search")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Memory Task"));
    expect(routerMocks.navigate).toHaveBeenCalledWith("/home/experiment/exp-1");

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    fireEvent.click(screen.getByText("Settings"));
    expect(routerMocks.navigate).toHaveBeenCalledWith("/settings");

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    fireEvent.click(screen.getByText("Documentation"));
    expect(routerMocks.navigate).toHaveBeenCalledWith("/docs");
  });

  it("creates an experiment from the prompt modal and appends it to the list", async () => {
    render(<Dashboard />);

    await screen.findByText("Memory Task");
    fireEvent.click(screen.getByText("+ Create experiment"));
    fireEvent.change(screen.getByPlaceholderText("Enter experiment name"), {
      target: { value: "  New Study  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => {
      expect(fetchMock()).toHaveBeenCalledWith(
        "http://localhost:3000/api/create-experiment",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "New Study" }),
        },
      );
    });
    expect(await screen.findByText("New Study")).toBeInTheDocument();
  });

  it("closes the create experiment prompt without creating when cancelled", async () => {
    render(<Dashboard />);

    await screen.findByText("Memory Task");
    fireEvent.click(screen.getByText("+ Create experiment"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByPlaceholderText("Enter experiment name")).not.toBeInTheDocument();
    expect(fetchMock()).not.toHaveBeenCalledWith(
      "http://localhost:3000/api/create-experiment",
      expect.anything(),
    );
  });

  it("does not delete experiments when confirmation is cancelled", async () => {
    vi.mocked(window.confirm).mockReturnValueOnce(false);

    render(<Dashboard />);

    await screen.findByText("Memory Task");
    fireEvent.click(screen.getAllByText("Delete")[0]);

    expect(fetchMock()).not.toHaveBeenCalledWith(
      "http://localhost:3000/api/delete-experiment/exp-1",
      expect.anything(),
    );
    expect(screen.getByText("Memory Task")).toBeInTheDocument();
  });

  it("deletes a confirmed experiment with a Firebase ID token without triggering navigation", async () => {
    render(<Dashboard />);

    await screen.findByText("Memory Task");
    fireEvent.click(screen.getAllByText("Delete")[0]);

    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining("permanently deletes the associated GitHub repository"),
    );
    await waitFor(() => {
      expect(fetchMock()).toHaveBeenCalledWith(
        "http://localhost:3000/api/delete-experiment/exp-1",
        {
          method: "DELETE",
          headers: { Authorization: "Bearer test-id-token" },
        },
      );
    });
    await waitFor(() => {
      expect(screen.queryByText("Memory Task")).not.toBeInTheDocument();
    });
    expect(routerMocks.navigate).not.toHaveBeenCalledWith(
      "/home/experiment/exp-1",
    );
  });

  it("keeps a pending experiment visible and allows retrying until deletion is confirmed", async () => {
    render(<Dashboard />);
    await screen.findByText("Memory Task");
    fetchMock()
      .mockResolvedValueOnce(okJson({ success: false, pending: true, message: "Waiting for exports" }, 202))
      .mockRejectedValueOnce(new Error("Network unavailable"));
    fireEvent.click(screen.getAllByText("Delete")[0]);

    expect((await screen.findByText("Waiting for exports")).getAttribute("role")).toBe("status");
    expect(screen.getByText("Memory Task")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry deletion" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Check your connection");
    expect(screen.getByText("Memory Task")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry deletion" }));

    await waitFor(() => expect(screen.queryByText("Memory Task")).not.toBeInTheDocument());
    expect(window.confirm).toHaveBeenCalledTimes(1);
  });

  it("handles an empty experiment response and unsuccessful creation", async () => {
    globalThis.fetch = vi.fn(async (url: string) => {
      if (url === "http://localhost:3000/api/load-experiments") {
        return okJson({});
      }
      if (url === "http://localhost:3000/api/create-experiment") {
        return okJson({ success: false });
      }
      return okJson({});
    }) as unknown as typeof fetch;

    render(<Dashboard />);

    await waitFor(() => {
      expect(fetchMock()).toHaveBeenCalledWith(
        "http://localhost:3000/api/load-experiments",
      );
    });
    expect(screen.queryByText("Memory Task")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("+ Create experiment"));
    fireEvent.change(screen.getByPlaceholderText("Enter experiment name"), {
      target: { value: "Rejected Study" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => {
      expect(fetchMock()).toHaveBeenCalledWith(
        "http://localhost:3000/api/create-experiment",
        expect.any(Object),
      );
    });
    expect(screen.queryByText("Rejected Study")).not.toBeInTheDocument();
  });

  it("keeps an experiment when unauthenticated deletion fails", async () => {
    (auth as any).currentUser = null;
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "http://localhost:3000/api/load-experiments") {
        return okJson({
          experiments: [{ experimentID: "exp-fail", name: "Keep Study" }],
        });
      }
      if (
        url === "http://localhost:3000/api/delete-experiment/exp-fail" &&
        init?.method === "DELETE"
      ) {
        return okJson({ success: false, message: "Sign in to delete this published experiment." }, 401);
      }
      return okJson({});
    }) as unknown as typeof fetch;

    render(<Dashboard />);

    expect(await screen.findByText("Keep Study")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Delete"));

    await waitFor(() => {
      expect(fetchMock()).toHaveBeenCalledWith(
        "http://localhost:3000/api/delete-experiment/exp-fail",
        { method: "DELETE" },
      );
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in to delete this published experiment.");
    expect(screen.getByText("Keep Study")).toBeInTheDocument();
  });
});
