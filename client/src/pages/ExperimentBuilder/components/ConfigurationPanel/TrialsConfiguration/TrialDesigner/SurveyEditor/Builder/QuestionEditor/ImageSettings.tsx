import { Question, UploadedFile } from "../types";
import ImageSource from "./ImageSource";

type Props = {
  question: Question;
  onUpdate: (updates: Partial<Question>) => void;
  uploadedFiles: UploadedFile[];
  csvColumns: string[];
};

function ImageSettings({ question, onUpdate, uploadedFiles, csvColumns }: Props) {
  return (
    <>
      <div style={{ marginBottom: "12px" }}>
        <ImageSource
          label="Image/Video Source"
          imageLink={question.imageLink}
          imageLinkColumn={question.imageLinkColumn}
          csvColumns={csvColumns}
          uploadedFiles={uploadedFiles}
          onFileChange={(imageLink) => onUpdate({ imageLink })}
          onColumnChange={(imageLinkColumn) => onUpdate({ imageLinkColumn })}
        />
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "12px",
          marginBottom: "12px",
        }}
      >
        <div>
          <label
            style={{
              display: "block",
              marginBottom: "6px",
              fontWeight: 500,
              fontSize: "13px",
              color: "var(--text-dark)",
            }}
          >
            Width
          </label>
          <input
            type="text"
            value={question.imageWidth || ""}
            onChange={(e) => onUpdate({ imageWidth: e.target.value })}
            placeholder="300 or 100%"
            style={{
              width: "100%",
              padding: "8px 12px",
              border: "1px solid #d1d5db",
              borderRadius: "6px",
              fontSize: "14px",
              backgroundColor: "var(--neutral-light)",
              color: "var(--text-dark)",
            }}
          />
        </div>
        <div>
          <label
            style={{
              display: "block",
              marginBottom: "6px",
              fontWeight: 500,
              fontSize: "13px",
              color: "var(--text-dark)",
            }}
          >
            Height
          </label>
          <input
            type="text"
            value={question.imageHeight || ""}
            onChange={(e) => onUpdate({ imageHeight: e.target.value })}
            placeholder="200 or auto"
            style={{
              width: "100%",
              padding: "8px 12px",
              border: "1px solid #d1d5db",
              borderRadius: "6px",
              fontSize: "14px",
              backgroundColor: "var(--neutral-light)",
              color: "var(--text-dark)",
            }}
          />
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "12px",
          marginBottom: "12px",
        }}
      >
        <div>
          <label
            style={{
              display: "block",
              marginBottom: "6px",
              fontWeight: 500,
              fontSize: "13px",
              color: "var(--text-dark)",
            }}
          >
            Image Fit
          </label>
          <select
            aria-label="Image Fit"
            value={question.imageFit || "contain"}
            onChange={(e) =>
              onUpdate({
                imageFit: e.target.value as
                  | "none"
                  | "contain"
                  | "cover"
                  | "fill",
              })
            }
            style={{
              width: "100%",
              padding: "8px 12px",
              border: "1px solid #d1d5db",
              borderRadius: "6px",
              fontSize: "14px",
              backgroundColor: "var(--neutral-light)",
              color: "var(--text-dark)",
            }}
          >
            <option value="contain">Contain</option>
            <option value="cover">Cover</option>
            <option value="fill">Fill</option>
            <option value="none">None</option>
          </select>
        </div>
        <div>
          <label
            style={{
              display: "block",
              marginBottom: "6px",
              fontWeight: 500,
              fontSize: "13px",
              color: "var(--text-dark)",
            }}
          >
            Content Mode
          </label>
          <select
            aria-label="Content Mode"
            value={question.contentMode || "auto"}
            onChange={(e) =>
              onUpdate({
                contentMode: e.target.value as
                  | "auto"
                  | "image"
                  | "video"
                  | "youtube",
              })
            }
            style={{
              width: "100%",
              padding: "8px 12px",
              border: "1px solid #d1d5db",
              borderRadius: "6px",
              fontSize: "14px",
              backgroundColor: "var(--neutral-light)",
              color: "var(--text-dark)",
            }}
          >
            <option value="auto">Auto</option>
            <option value="image">Image</option>
            <option value="video">Video</option>
            <option value="youtube">YouTube</option>
          </select>
        </div>
      </div>
    </>
  );
}

export default ImageSettings;
