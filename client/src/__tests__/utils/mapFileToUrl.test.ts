import { describe, it, expect } from "vitest";
import { mapFileToUrl, resolveMediaReference, type UploadedFile } from "../../pages/ExperimentBuilder/utils/mapFileToUrl";

describe("mapFileToUrl", () => {
  const uploadedFiles: UploadedFile[] = [
    { name: "image1.png", url: "https://cdn.example.com/img/image1.png", type: "image/png" },
    { name: "audio1.mp3", url: "https://cdn.example.com/aud/audio1.mp3", type: "audio/mpeg" },
    { name: "video1.mp4", url: "https://cdn.example.com/vid/video1.mp4", type: "video/mp4" },
  ];

  it("returns the same value if falsy", () => {
    expect(mapFileToUrl(null, uploadedFiles)).toBeNull();
    expect(mapFileToUrl(undefined, uploadedFiles)).toBeUndefined();
    expect(mapFileToUrl("", uploadedFiles)).toBe("");
    expect(mapFileToUrl(0, uploadedFiles)).toBe(0);
  });

  it("returns the URL if value is already a full URL", () => {
    expect(mapFileToUrl("https://example.com/file.png", uploadedFiles)).toBe("https://example.com/file.png");
    expect(mapFileToUrl("http://localhost/img/test.jpg", uploadedFiles)).toBe("http://localhost/img/test.jpg");
  });

  it("maps filename to URL when matching by name", () => {
    expect(mapFileToUrl("image1.png", uploadedFiles)).toBe("https://cdn.example.com/img/image1.png");
    expect(mapFileToUrl("audio1.mp3", uploadedFiles)).toBe("https://cdn.example.com/aud/audio1.mp3");
  });

  it("matches the complete filename in a legacy partial path", () => {
    expect(mapFileToUrl("/path/to/image1.png", uploadedFiles)).toBe("https://cdn.example.com/img/image1.png");
  });

  it("returns original value when no match found", () => {
    expect(mapFileToUrl("nonexistent.jpg", uploadedFiles)).toBe("nonexistent.jpg");
    expect(mapFileToUrl("no-match.png", uploadedFiles)).toBe("no-match.png");
  });

  it("maps arrays recursively", () => {
    const input = ["image1.png", "audio1.mp3", "nonexistent.jpg"];
    const expected = [
      "https://cdn.example.com/img/image1.png",
      "https://cdn.example.com/aud/audio1.mp3",
      "nonexistent.jpg",
    ];
    expect(mapFileToUrl(input, uploadedFiles)).toEqual(expected);
  });

  it("handles empty uploadedFiles array", () => {
    expect(mapFileToUrl("image1.png", [])).toBe("image1.png");
  });

  it("handles mixed string types in array", () => {
    const input = ["image1.png", "https://already-a-url.com/file.png"];
    expect(mapFileToUrl(input, uploadedFiles)).toEqual([
      "https://cdn.example.com/img/image1.png",
      "https://already-a-url.com/file.png",
    ]);
  });

  const experimentFiles = [
    { name: "a.png", url: "img/a.png", type: "img" },
    { name: "face-a.png", url: "img/face-a.png", type: "img" },
    { name: "face-a.png", url: "others/face-a.png", type: "others" },
  ];

  it("resolves a complete filename and honors the explicit folder", () => {
    expect(mapFileToUrl("face-a.png", experimentFiles, { mediaType: "img" })).toBe("img/face-a.png");
    expect(mapFileToUrl("./img/face-a.png", experimentFiles)).toBe("img/face-a.png");
    expect(mapFileToUrl("/old/img/face-a.png", experimentFiles)).toBe("img/face-a.png");
    expect(resolveMediaReference("img/missing-a.png", experimentFiles)).toEqual({
      status: "missing", reference: "img/missing-a.png",
    });
    expect(resolveMediaReference("vid/face-a.png", experimentFiles, { mediaType: "img" })).toEqual({
      status: "missing", reference: "vid/face-a.png",
    });
  });

  it("reports ambiguity for a bare name and preserves the original value for existing callers", () => {
    expect(resolveMediaReference("face-a.png", experimentFiles)).toEqual({
      status: "ambiguous", reference: "face-a.png",
    });
    expect(mapFileToUrl("face-a.png", experimentFiles)).toBe("face-a.png");
  });

  it("uses the catalog encoding and gives literal filenames and canonical paths priority", () => {
    const filename = "foto á #100%.png";
    const uri = `img/${encodeURIComponent(filename)}`;
    const literalFilename = encodeURIComponent(filename);
    const literalUri = `img/${encodeURIComponent(literalFilename)}`;
    const files = [
      { name: filename, url: uri, type: "img" },
      { name: literalFilename, url: literalUri, type: "img" },
    ];

    expect(mapFileToUrl(` ${filename} `, files)).toBe(uri);
    expect(mapFileToUrl(`img/${filename}`, files)).toBe(uri);
    expect(mapFileToUrl(uri, files)).toBe(uri);
    expect(mapFileToUrl(literalFilename, files)).toBe(literalUri);
    expect(mapFileToUrl(literalFilename, files.slice(0, 1))).toBe(uri);
    expect(mapFileToUrl(literalUri, files.slice(0, 1))).toBe(literalUri);
  });

  it("preserves external URLs with query parameters and embedded sources", () => {
    for (const url of ["//cdn.example.test/a.png?x=%23#frame", "data:image/png;base64,abc="]) {
      expect(resolveMediaReference(url, experimentFiles)).toEqual({ status: "literal", url });
    }
  });
});
