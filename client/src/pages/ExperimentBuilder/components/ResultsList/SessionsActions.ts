import { Dispatch, SetStateAction, useEffect, useRef, useState } from "react";
import {
  downloadOnlineSessions,
  downloadSessionCsv,
  downloadSessionsZip,
} from "./services/sessionDownloads";
import {
  loadOnlineSessionFiles,
  loadOnlineSessions,
} from "./services/onlineSessions";
import { sessionTimestamp } from "./services/sessionDates";
import { ParticipantFile, SessionMeta, SessionPresence, TabType } from "./types";
import { getApiBaseUrl } from "../../../../lib/apiBaseUrl";

const API_URL = getApiBaseUrl();

type Props = {
  experimentID: string | undefined;
  localActiveSessions: SessionPresence[];
  activeTab: TabType;
  selected: string[];
  sessions: SessionMeta[];
  setSelected: Dispatch<SetStateAction<string[]>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setOnlineLoading: Dispatch<SetStateAction<boolean>>;
  setSessions: Dispatch<SetStateAction<SessionMeta[]>>;
  setSelectMode: Dispatch<SetStateAction<boolean>>;
};

export default function SessionsActions({
  experimentID,
  localActiveSessions,
  activeTab,
  selected,
  sessions,
  setSelected,
  setLoading,
  setOnlineLoading,
  setSessions,
  setSelectMode,
}: Props) {
  const [allSessions, setAllSessions] = useState<SessionMeta[]>([]);
  const [onlineSessions, setOnlineSessions] = useState<SessionMeta[]>([]);
  const [onlineDownloadErrors, setOnlineDownloadErrors] = useState<string[]>([]);
  const [localLoadError, setLocalLoadError] = useState<string | null>(null);
  const loadedExperimentID = useRef<string | undefined>(undefined);
  const localRequestVersion = useRef(0);
  const onlineExperimentID = useRef<string | undefined>(undefined);
  const onlineRequestVersion = useRef(0);
  const onlineDownloadVersion = useRef(0);

  const fetchOnlineSessions = async () => {
    if (!experimentID) return;
    const requestVersion = ++onlineRequestVersion.current;
    if (onlineExperimentID.current !== experimentID) {
      onlineExperimentID.current = experimentID;
      setOnlineSessions([]);
      setOnlineDownloadErrors([]);
    }
    setOnlineLoading(true);
    try {
      const results = await loadOnlineSessions(experimentID);
      if (requestVersion === onlineRequestVersion.current) setOnlineSessions(results);
    } catch (error) {
      if (requestVersion !== onlineRequestVersion.current) return;
      console.error(
        "Error fetching online session metadata from Firestore:",
        error,
      );
      setOnlineSessions([]);
    } finally {
      if (requestVersion === onlineRequestVersion.current) setOnlineLoading(false);
    }
  };

  const fetchSessions = async () => {
    const requestVersion = ++localRequestVersion.current;
    const requestedExperimentID = experimentID;
    if (!requestedExperimentID) {
      loadedExperimentID.current = undefined;
      setAllSessions([]);
      setLocalLoadError(null);
      setLoading(false);
      setSelected([]);
      setSelectMode(false);
      return;
    }
    if (loadedExperimentID.current !== requestedExperimentID) {
      loadedExperimentID.current = requestedExperimentID;
      setAllSessions([]);
    }
    setLoading(true);
    setLocalLoadError(null);
    try {
      const response = await fetch(
        `${API_URL}/api/session-results/${requestedExperimentID}`,
      );
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.sessions)) {
        throw new Error(`Invalid sessions response (HTTP ${response.status})`);
      }
      if (localRequestVersion.current !== requestVersion) return;
      setAllSessions(data.sessions);
    } catch (error) {
      if (localRequestVersion.current !== requestVersion) return;
      console.error("Error fetching sessions:", error);
      setLocalLoadError(
        "Could not load saved sessions. No data was deleted; try Refresh.",
      );
    }
    if (localRequestVersion.current !== requestVersion) return;
    setLoading(false);
    setSelected([]);
    setSelectMode(false);
  };

  useEffect(() => {
    if (activeTab === "online" && onlineExperimentID.current !== experimentID) {
      fetchOnlineSessions();
    }
    // Load only when opening the online tab for a different experiment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, experimentID]);

  useEffect(() => {
    if (activeTab === "preview") {
      setSessions(
        allSessions
          .filter((session) => session.sessionId.includes("_result_"))
          .sort(
            (left, right) =>
              sessionTimestamp(right.createdAt) -
              sessionTimestamp(left.createdAt),
          ),
      );
      return;
    }
    if (activeTab === "local") {
      const localSessions = allSessions.filter(
        (session) =>
          !session.sessionId.includes("_result_") &&
          !session.sessionId.includes("online_") &&
          !session.isOnline,
      );
      const sessionMap = new Map<string, SessionMeta>();
      localSessions.forEach((session) =>
        sessionMap.set(session.sessionId, session),
      );
      localActiveSessions.forEach((session) => {
        const existing = sessionMap.get(session.sessionId);
        if (!existing) return;
        sessionMap.set(session.sessionId, {
          ...existing,
          presence: session,
        });
      });
      setSessions(
        Array.from(sessionMap.values()).sort(
          (left, right) =>
            sessionTimestamp(right.createdAt) -
            sessionTimestamp(left.createdAt),
        ),
      );
      return;
    }
    setSessions(
      [...onlineSessions].sort(
        (left, right) =>
          sessionTimestamp(right.createdAt) -
          sessionTimestamp(left.createdAt),
      ),
    );
    // State setters are stable and adding them would obscure the data trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, allSessions, onlineSessions, localActiveSessions]);

  useEffect(() => {
    fetchSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [experimentID]);

  const handleDeleteSession = async (sessionId: string) => {
    if (
      !window.confirm("Are you sure you want to delete this session result?")
    ) {
      return;
    }
    try {
      await fetch(
        `${API_URL}/api/session-results/${sessionId}/${experimentID}`,
        { method: "DELETE" },
      );
      fetchSessions();
    } catch (error) {
      console.error("Error deleting session:", error);
    }
  };

  const handleDeleteSelected = async () => {
    if (
      selected.length === 0 ||
      !window.confirm(`Delete ${selected.length} selected session(s)?`)
    ) {
      return;
    }
    try {
      for (const sessionId of selected) {
        await fetch(
          `${API_URL}/api/session-results/${sessionId}/${experimentID}`,
          { method: "DELETE" },
        );
      }
      fetchSessions();
    } catch (error) {
      console.error("Error deleting sessions:", error);
    }
  };

  const toggleSelect = (id: string) => {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((selectedId) => selectedId !== id)
        : [...current, id],
    );
  };
  const toggleSelectAll = () => {
    if (selected.length === sessions.length) setSelected([]);
    else setSelected(sessions.map((session) => session.sessionId));
  };
  const handleCancelSelect = () => {
    setSelectMode(false);
    setSelected([]);
  };
  const handleRefresh = () => {
    if (activeTab === "online") fetchOnlineSessions();
    else fetchSessions();
  };
  const fetchOnlineSessionFiles = async (
    sessionId: string,
  ): Promise<ParticipantFile[]> => {
    if (!experimentID) return [];
    try {
      return await loadOnlineSessionFiles(experimentID, sessionId);
    } catch (error) {
      console.error("Error fetching online participant files:", error);
      return [];
    }
  };

  const downloadOnline = async (ids: string[]) => {
    if (!experimentID || onlineExperimentID.current !== experimentID) return;
    const version = ++onlineDownloadVersion.current;
    if (onlineDownloadErrors.length) setOnlineDownloadErrors([]);
    const failures = await downloadOnlineSessions(
      onlineSessions.filter((session) => ids.includes(session.sessionId)),
      experimentID,
    );
    if (failures.length && version === onlineDownloadVersion.current && onlineExperimentID.current === experimentID) {
      setOnlineDownloadErrors(failures);
    }
  };

  return {
    handleDeleteSession,
    handleDownloadCSV: (sessionId: string) =>
      activeTab === "online" ? downloadOnline([sessionId]) : downloadSessionCsv(sessionId, experimentID),
    handleDeleteSelected,
    handleDownloadSelected: () => downloadSessionsZip(selected, experimentID),
    handleDownloadSelectedOnline: () => downloadOnline(selected),
    toggleSelect,
    toggleSelectAll,
    handleCancelSelect,
    handleRefresh,
    fetchOnlineSessionFiles,
    localLoadError,
    onlineDownloadErrors,
  };
}
