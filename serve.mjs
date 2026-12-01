import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";

const root = process.cwd();
const port = Number(process.env.PORT) || 5000;

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".webp": "image/webp",
  ".wav": "audio/wav",
  ".woff2": "font/woff2",
};

// Binary assets are safe to reuse for a while: the preloader fetches each of
// them once, and re-downloading on first display is what made art pop in late
// on slow connections. Documents keep revalidating so edits show up on reload.
const longLived = new Set([".png", ".webp", ".svg", ".wav", ".woff2", ".ico"]);

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);
    const pathname = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const filePath = normalize(join(root, pathname));

    if (!filePath.startsWith(root + sep)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }

    const extension = extname(filePath).toLowerCase();
    const cacheControl = longLived.has(extension)
      ? "public, max-age=3600"
      : "no-cache";
    const info = await stat(filePath);
    const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    const headers = {
      "content-type": contentTypes[extension] ?? "application/octet-stream",
      "cache-control": cacheControl,
      etag,
    };

    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304, headers);
      response.end();
      return;
    }

    const body = await readFile(filePath);
    response.writeHead(200, headers);
    response.end(body);
  } catch {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
});

server.listen(port, () => {
  console.log(`Canfield Solitaire running at http://localhost:${port}`);
});
