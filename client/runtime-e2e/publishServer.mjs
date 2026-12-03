import { createServer } from "node:http";
import process from "node:process";
import { Buffer } from "node:buffer";

// Isolated replacement for the external publisher; never contacts GitHub/Firebase.
const artifacts = new Map();
const port = Number(process.env.RUNTIME_PUBLISH_PORT);
if (!port)
  throw new Error("Runtime publication tests require an allocated port");
const baseUrl = `http://127.0.0.1:${port}`;
const server = createServer(async (request, response) => {
  try {
    if (request.method === "POST" && request.url === "/publishExperiment") {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const payload = JSON.parse(Buffer.concat(chunks).toString());
      artifacts.set(String(payload.experimentID), {
        html: payload.htmlContent,
        media: new Map(
          (payload.mediaFiles ?? []).map(({ type, filename, content }) => [
            `${type}/${encodeURIComponent(filename)}`,
            Buffer.from(content, "base64"),
          ]),
        ),
      });
      response.setHeader("Content-Type", "application/json");
      response.end(
        JSON.stringify({
          success: true,
          pagesUrl: `${baseUrl}/${payload.experimentID}/`,
          repoUrl: baseUrl,
        }),
      );
      return;
    }
    if (request.url === "/") {
      response.end("Runtime publisher ready");
      return;
    }
    const [, experimentId, ...segments] = new URL(
      request.url,
      baseUrl,
    ).pathname.split("/");
    const artifact = artifacts.get(experimentId);
    const mediaPath = segments.join("/");
    const content = mediaPath ? artifact?.media.get(mediaPath) : artifact?.html;
    response.statusCode = content === undefined ? 404 : 200;
    response.setHeader(
      "Content-Type",
      mediaPath ? "application/octet-stream" : "text/html",
    );
    response.end(content ?? "Artifact not found");
  } catch (error) {
    response.statusCode = 400;
    response.end(error.message);
  }
});
server.listen(port, "127.0.0.1");
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => server.close(() => process.exit()));
}
