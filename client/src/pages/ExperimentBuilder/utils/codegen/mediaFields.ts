import { resolveMediaReference, type MediaFolder } from "../mapFileToUrl";
import type { UploadedFile } from "./types";
import {
  buttonChoiceValues,
  resolveButtonImage,
} from "../../../../../../shared/media/buttonImages";

type MediaField = { mediaType: MediaFolder; multiple?: boolean };
type MediaTrialLocation = { trial: string; row?: number };
export type MediaLocation = MediaTrialLocation & {
  field: string;
  column?: string;
};

export class MediaReferenceError extends Error {
  constructor(
    reference: string,
    status: "missing" | "ambiguous",
    location: MediaLocation,
  ) {
    const csv = location.row == null ? "" : `, CSV data row ${location.row}`;
    const column =
      location.column == null
        ? ""
        : `, column ${JSON.stringify(location.column)}`;
    super(
      `Trial ${JSON.stringify(location.trial)}, ${location.field}${csv}${column}: media file ${JSON.stringify(reference)} is ${status === "missing" ? "missing from the experiment" : "ambiguous"}.`,
    );
    this.name = "MediaReferenceError";
  }
}

export function mediaLocation(
  trial: MediaTrialLocation | undefined,
  field: string,
  mapping?: { source?: unknown; value?: unknown },
): MediaLocation | undefined {
  if (!trial) return undefined;
  const isCsv = mapping?.source === "csv";
  const column =
    isCsv && mapping.value != null ? String(mapping.value) : undefined;
  return {
    trial: trial.trial,
    field,
    row: isCsv ? trial.row : undefined,
    column,
  };
}

const nativeMediaTypes = new Map<string, MediaFolder>([
  ["image", "img"],
  ["audio", "aud"],
  ["video", "vid"],
]);

export function getPluginMediaField(
  plugin: string,
  field?: { key?: string; type?: unknown; metadataType?: string },
): MediaField | undefined {
  if (!field?.key) return undefined;
  const type = String(field.metadataType ?? field.type ?? "");
  const multiple = type.endsWith("_array");
  const mediaType = nativeMediaTypes.get(type.replace(/_array$/, ""));
  if (mediaType)
    return {
      mediaType,
      multiple: multiple || (mediaType === "vid" && field.key === "stimulus"),
    };

  if (
    field.key !== "stimulus" ||
    !["", "string", "string_array"].includes(type)
  )
    return undefined;
  const family = /^(?:plugin-)?(audio|image|video)-/.exec(plugin)?.[1];
  const fallbackType = family && nativeMediaTypes.get(family);
  return fallbackType
    ? { mediaType: fallbackType, multiple: multiple || fallbackType === "vid" }
    : undefined;
}

const dynamicStimuli = new Map<string, MediaField>([
  ["ImageComponent", { mediaType: "img" }],
  ["AudioComponent", { mediaType: "aud" }],
  ["VideoComponent", { mediaType: "vid", multiple: true }],
]);

export function getComponentMediaField(
  type: string,
  key: string,
): MediaField | undefined {
  if (type === "SketchpadComponent" && key === "background_image")
    return { mediaType: "img" };
  return key === "stimulus" ? dynamicStimuli.get(type) : undefined;
}

export function isComponentHtmlField(type: string, key: string): boolean {
  return (
    (type === "HtmlComponent" && key === "stimulus") ||
    (type === "InputResponseComponent" && key === "text") ||
    (type === "SketchpadComponent" && key === "prompt")
  );
}

export function readMediaBinding(
  entry: unknown,
  row?: Record<string, unknown>,
): unknown {
  if (
    !entry ||
    typeof entry !== "object" ||
    !("source" in entry) ||
    !("value" in entry)
  )
    return entry;
  if (entry.source === "none") return undefined;
  if (entry.source !== "csv") return entry.value;
  const readColumn = (column: unknown) =>
    (typeof column === "string" || typeof column === "number") &&
    row &&
    Object.prototype.hasOwnProperty.call(row, column)
      ? row[column]
      : undefined;
  return Array.isArray(entry.value)
    ? entry.value.map(readColumn).filter((value) => value != null)
    : readColumn(entry.value);
}

export function resolveBoundMedia(
  value: unknown,
  files: readonly UploadedFile[],
  field: MediaField,
  location?: MediaLocation,
): unknown {
  if (Array.isArray(value)) {
    const single = { mediaType: field.mediaType };
    return value.map((entry) =>
      resolveBoundMedia(entry, files, single, location),
    );
  }
  if (typeof value !== "string") return value;
  if (!value.trim()) return field.multiple ? [] : "";
  const resolution = resolveMediaReference(value, files, field);
  if (
    resolution.status === "missing" &&
    field.multiple &&
    value.includes(",")
  ) {
    return resolveBoundMedia(
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean),
      files,
      field,
      location,
    );
  }
  if (!("url" in resolution) && location) {
    throw new MediaReferenceError(value, resolution.status, location);
  }
  const url = "url" in resolution ? resolution.url : value;
  return field.multiple ? [url] : url;
}

export function validateButtonImages(
  choices: unknown,
  files: readonly UploadedFile[],
  location?: MediaLocation,
): void {
  if (!location) return;
  for (const choice of buttonChoiceValues(choices)) {
    const image = resolveButtonImage(choice, files);
    if (image && !("url" in image)) {
      throw new MediaReferenceError(choice, image.status, location);
    }
  }
}
