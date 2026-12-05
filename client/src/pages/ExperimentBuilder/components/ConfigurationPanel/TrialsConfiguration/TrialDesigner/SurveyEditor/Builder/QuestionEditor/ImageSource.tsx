import { useId, useState } from "react";
import { normalizeSurveyImageLink } from "../../../../utils/surveyImageLinks";
import type { UploadedFile } from "../types";

type Props = {
  label: string;
  imageLink?: string;
  imageLinkColumn?: string;
  uploadedFiles: UploadedFile[];
  csvColumns: string[];
  onFileChange: (file: string) => void;
  onColumnChange: (column: string) => void;
};

export default function ImageSource({
  label,
  imageLink,
  imageLinkColumn = "",
  uploadedFiles,
  csvColumns,
  onFileChange,
  onColumnChange,
}: Props) {
  const id = useId();
  const [choosingColumn, setChoosingColumn] = useState(false);
  const usesColumn = choosingColumn || Boolean(imageLinkColumn);
  const missingColumn =
    Boolean(imageLinkColumn) && !csvColumns.includes(imageLinkColumn);
  const fileLink = normalizeSurveyImageLink(imageLink);
  const imageFiles = uploadedFiles.filter(
    ({ type }) =>
      type === "img" ||
      type === "vid" ||
      type.startsWith("image/") ||
      type.startsWith("video/"),
  );

  return (
    <div style={{ display: "grid", gap: 4 }}>
      <label htmlFor={id} style={labelStyle}>
        {label}
      </label>
      <select
        id={id}
        value={usesColumn ? "csv" : "file"}
        style={selectStyle}
        onChange={(event) => {
          const chooseColumn = event.target.value === "csv";
          setChoosingColumn(chooseColumn);
          if (!chooseColumn && imageLinkColumn) onColumnChange("");
        }}
      >
        <option value="file">File</option>
        <option value="csv">CSV Column</option>
      </select>
      {usesColumn ? (
        <select
          aria-label={`${label} CSV Column`}
          aria-invalid={missingColumn || undefined}
          value={imageLinkColumn}
          style={selectStyle}
          onChange={(event) => {
            onColumnChange(event.target.value);
            setChoosingColumn(false);
          }}
        >
          <option value="" disabled>
            {csvColumns.length ? "Select Column" : "No CSV columns available"}
          </option>
          {missingColumn && (
            <option value={imageLinkColumn} disabled>
              {imageLinkColumn} (unavailable)
            </option>
          )}
          {csvColumns.map((column) => (
            <option key={column} value={column}>
              {column}
            </option>
          ))}
        </select>
      ) : (
        <select
          aria-label={`${label} File`}
          value={fileLink}
          style={selectStyle}
          onChange={(event) => onFileChange(event.target.value)}
        >
          <option value="">Select File</option>
          {fileLink && !imageFiles.some((file) => file.url === fileLink) && (
            <option value={fileLink}>{fileLink}</option>
          )}
          {imageFiles.map((file) => (
            <option key={file.url} value={file.url}>
              {file.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

const labelStyle = { fontWeight: 500, fontSize: 13, color: "var(--text-dark)" };
const selectStyle = {
  width: "100%",
  padding: "8px 12px",
  border: "1px solid #d1d5db",
  borderRadius: 6,
  fontSize: 14,
  backgroundColor: "var(--neutral-light)",
  color: "var(--text-dark)",
};
