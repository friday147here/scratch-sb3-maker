import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { handleApiRequest } from "./api/generate.js";

try {
  process.loadEnvFile();
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "dist");
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8"
};

const server = createServer(async (request, response) => {
  if (request.url?.startsWith("/api/")) {
    await handleApiRequest(request, response);
    return;
  }
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const candidate = resolve(root, `.${pathname}`);
    const file = candidate.startsWith(`${root}${sep}`) ? candidate : resolve(root, "index.html");
    const filePath = (await stat(file)).isDirectory() ? resolve(file, "index.html") : file;
    response.writeHead(200, {
      "content-type": contentTypes[extname(filePath)] ?? "application/octet-stream",
      "x-content-type-options": "nosniff"
    });
    response.end(await readFile(filePath));
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTDIR") {
      console.error("Could not serve the requested file.", error);
      response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      response.end("Could not load this page.");
      return;
    }
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
});

server.listen(Number(process.env.PORT ?? 3000), "0.0.0.0", () => {
  console.log(`Scratch Project Maker listening on port ${process.env.PORT ?? 3000}`);
});
