import Switch from "react-switch";
import { ParticipantFile, SessionMeta, TabType } from "../types";
import { formatSessionDate } from "../services/sessionDates";
import { getOnlineCsvAction } from "../services/sessionDownloads";
import SessionFilesCell from "./SessionFilesCell";
import StateBadge from "./StateBadge";

type Props = {
  session: SessionMeta;
  activeTab: TabType;
  selectMode: boolean;
  selected: string[];
  files: ParticipantFile[] | null | undefined;
  filesExpanded: boolean;
  onToggleSelect: (sessionId: string) => void;
  onToggleFiles: (sessionId: string) => void;
  onDeleteFile: (sessionId: string, fileId: string) => void;
  onDownloadCsv: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
};

export default function SessionRow({
  session,
  activeTab,
  selectMode,
  selected,
  files,
  filesExpanded,
  onToggleSelect,
  onToggleFiles,
  onDeleteFile,
  onDownloadCsv,
  onDeleteSession,
}: Props) {
  const showsMetadata = activeTab === "local" || activeTab === "online";
  const onlineCsv = activeTab === "online" ? getOnlineCsvAction(session) : undefined;
  return (
    <tr>
      {selectMode && (
        <td>
          <Switch
            checked={selected.includes(session.sessionId)}
            onChange={() => onToggleSelect(session.sessionId)}
            onColor="#FFD600"
            onHandleColor="#ffffff"
            handleDiameter={20}
            uncheckedIcon={false}
            checkedIcon={false}
            height={18}
            width={38}
          />
        </td>
      )}
      <td>{session.displayName || session.sessionId}</td>
      <td>{formatSessionDate(session.createdAt)}</td>
      {showsMetadata && (
        <>
          {activeTab === "local" && (
            <td>{session.presence ? "Connected" : "Offline"}</td>
          )}
          <td>
            <StateBadge state={session.state} />
          </td>
          <td>
            {session.metadata?.browser
              ? `${session.metadata.browser}${
                  session.metadata.browserVersion
                    ? " " + session.metadata.browserVersion
                    : ""
                }`
              : "-"}
          </td>
          <td>{session.metadata?.os || "-"}</td>
          <td>{session.metadata?.screenResolution || "-"}</td>
        </>
      )}
      <SessionFilesCell
        activeTab={activeTab}
        sessionId={session.sessionId}
        files={files}
        expanded={filesExpanded}
        onToggle={onToggleFiles}
        onDelete={onDeleteFile}
      />
      {onlineCsv && (
        <td>
          {onlineCsv.kind === "unavailable" ? (
            onlineCsv.message
          ) : (
            <button
              className="download-csv-btn"
              onClick={() => onDownloadCsv(session.sessionId)}
              style={{ fontSize: 12 }}
            >
              Download
            </button>
          )}
        </td>
      )}
      {activeTab !== "online" && (
        <td>
          <button
            className="download-csv-btn"
            onClick={() => onDownloadCsv(session.sessionId)}
          >
            CSV
          </button>
          {!selectMode && (
            <button
              className="remove-button"
              onClick={() => onDeleteSession(session.sessionId)}
            >
              Delete
            </button>
          )}
        </td>
      )}
      {activeTab === "online" && <td />}
    </tr>
  );
}
