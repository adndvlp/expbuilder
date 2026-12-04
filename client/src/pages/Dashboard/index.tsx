import "./index.css";
import "./responsive.css";
import { useEffect, useState } from "react";
import { Outlet, useNavigate } from "react-router";
import { PromptModal } from "./PromptModal";
import { getFirebaseAuth } from "../../lib/firebase";
import { experimentAuthoringClient } from "../ExperimentBuilder/modules/experiment-authoring";
import { getApiBaseUrl } from "../../lib/apiBaseUrl";
const VITE_API = getApiBaseUrl();

type Experiment = {
  experimentID: string;
  name: string;
  description?: string;
  deletionPending?: boolean;
};

type DeletionFeedback = { pending: boolean; message: string };

function Dashboard() {
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [loading, setLoading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showPromptModal, setShowPromptModal] = useState(false);
  const [deletingID, setDeletingID] = useState<string | null>(null);
  const [deletionFeedback, setDeletionFeedback] = useState<Record<string, DeletionFeedback>>({});

  const navigate = useNavigate();

  const loadExperiments = () => {
    fetch(`${VITE_API}/api/load-experiments`)
      .then((res) => res.json())
      .then((data) => setExperiments(data.experiments || []));
  };

  // Load experiments on mount.
  useEffect(() => {
    loadExperiments();
  }, []);

  // Create experiment
  const handleCreate = () => {
    setShowPromptModal(true);
  };

  // Confirm experiment creation with entered name
  const handleConfirmCreate = async (name: string) => {
    setShowPromptModal(false);
    setLoading(true);

    try {
      const experiment = await experimentAuthoringClient.createExperiment({
        name,
      });
      setExperiments((prev) => [...prev, experiment]);
    } catch (error) {
      console.error("Error creating experiment:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (experiment: Experiment) => {
    const id = experiment.experimentID;
    const retrying = experiment.deletionPending || deletionFeedback[id];
    const confirmed = retrying || window.confirm(
      "Delete this experiment?\n\n" +
        "This deletes the experiment and its local results permanently. If published, it also permanently deletes the associated GitHub repository.\n\n" +
        "CSV files and attachments already saved in your storage account will stay there.",
    );
    if (!confirmed) return;
    setDeletingID(id);
    try {
      let token: string | undefined;
      try {
        const firebaseAuth = await getFirebaseAuth();
        await firebaseAuth?.authStateReady();
        token = await firebaseAuth?.currentUser?.getIdToken();
      } catch {
        // The server checks whether this experiment needs Firebase authorization.
      }
      const response = await fetch(`${VITE_API}/api/delete-experiment/${encodeURIComponent(id)}`, {
        method: "DELETE",
        ...(token && { headers: { Authorization: `Bearer ${token}` } }),
      });
      const result = await response.json();
      if (response.status === 200 && result?.success === true) {
        setExperiments(current => current.filter(exp => exp.experimentID !== id));
        setDeletionFeedback(current => {
          const next = { ...current };
          delete next[id];
          return next;
        });
      } else {
        const pending = response.status === 202 && result?.pending === true;
        const detail = result?.message || result?.error;
        const message = typeof detail === "string" ? detail : "Deletion could not be confirmed. Try again.";
        setDeletionFeedback(current => ({ ...current, [id]: { pending, message } }));
      }
    } catch {
      setDeletionFeedback(current => ({
        ...current, [id]: { pending: false, message: "Deletion could not be confirmed. Check your connection and try again." },
      }));
    } finally {
      setDeletingID(null);
    }
  };

  // Navigate to builder
  const handleSelect = (id: string) => {
    navigate(`/home/experiment/${id}`);
  };

  return (
    <div className="dashboard-bg">
      <div className="dashboard-menu">
        <div
          className="menu-icon"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label="Open menu"
          tabIndex={0}
          role="button"
        >
          <div />
          <div />
          <div />
        </div>
        {menuOpen && (
          <div className="menu-dropdown">
            <div
              className="menu-item"
              onClick={() => {
                setMenuOpen(false);
                navigate("/settings");
              }}
            >
              Settings
            </div>
            <div
              className="menu-item"
              onClick={() => {
                setMenuOpen(false);
                navigate("/docs");
              }}
            >
              Documentation
            </div>
          </div>
        )}
      </div>
      <div className="dashboard-actions">
        <button
          className="gradient-btn"
          onClick={handleCreate}
          disabled={loading || deletingID !== null}
        >
          + Create experiment
        </button>
      </div>
      <div className="dashboard-list">
        {experiments.map((exp) => {
          const feedback = deletionFeedback[exp.experimentID];
          const deleting = deletingID === exp.experimentID;
          const retry = Boolean(feedback || exp.deletionPending);
          return (
            <div
              key={exp.experimentID}
              className="experiment-bar"
              onClick={() => handleSelect(exp.experimentID)}
            >
              <div className="experiment-summary">
                {exp.name}
                {deleting ? (
                  <p className="experiment-deletion-status" role="status">Checking deletion…</p>
                ) : retry && (
                  <p className="experiment-deletion-status" role={feedback?.pending === false ? "alert" : "status"}>
                    {feedback?.message || "Deletion is pending. Retry to check progress."}
                  </p>
                )}
              </div>
              <button
                className="gradient-btn right"
                style={{ float: "right", marginLeft: 16 }}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDelete(exp);
                }}
                disabled={loading || deletingID !== null}
              >
                {retry ? "Retry deletion" : "Delete"}
              </button>
            </div>
          );
        })}
      </div>
      <Outlet />
      <PromptModal
        isOpen={showPromptModal}
        title="Experiment name:"
        placeholder="Enter experiment name"
        onConfirm={handleConfirmCreate}
        onCancel={() => setShowPromptModal(false)}
      />
    </div>
  );
}

export default Dashboard;
