// From the repository root: node frontend/scripts/avenida/render.mjs
// Requires system Chromium, FFmpeg with libvpx-vp9 and the project's Playwright installation.
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, rename, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require(
  require.resolve("playwright", {
    paths: [process.cwd(), homedir() + "/.local/share/hackathon-tools"],
  }),
);
const files = new Map([
  ["/scene.mjs", new URL("./scene.mjs", import.meta.url)],
  [
    "/three.module.js",
    new URL("../../node_modules/three/build/three.module.js", import.meta.url),
  ],
  [
    "/three.core.js",
    new URL("../../node_modules/three/build/three.core.js", import.meta.url),
  ],
]);
const server = createServer(async (req, res) => {
  if (req.url === "/") {
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<script type="importmap">{"imports":{"three":"/three.module.js"}}</script><canvas></canvas><script type="module">import {createFilm} from "/scene.mjs";window.draw=createFilm(document.querySelector("canvas"));</script>',
    );
  } else if (files.has(req.url)) {
    res.setHeader("Content-Type", "text/javascript");
    res.end(await readFile(files.get(req.url)));
  } else {
    res.writeHead(404);
    res.end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const dest = fileURLToPath(new URL("../../public/media/", import.meta.url));
await mkdir(dest, { recursive: true });
const tmp = fileURLToPath(new URL("./avenida.partial.webm", import.meta.url));
let browser, encoder;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  const page = await browser.newPage();
  page.on("pageerror", console.error);
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.waitForFunction(() => typeof window.draw === "function");
  encoder = spawn(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "image2pipe",
      "-framerate",
      "24",
      "-vcodec",
      "png",
      "-i",
      "pipe:0",
      "-an",
      "-c:v",
      "libvpx-vp9",
      "-crf",
      "34",
      "-b:v",
      "1100k",
      "-g",
      "24",
      "-row-mt",
      "1",
      "-cpu-used",
      "4",
      "-pix_fmt",
      "yuva420p",
      tmp,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const finished = once(encoder, "close");
  for (let frame = 0; frame < 288; frame++) {
    const data = await page.evaluate((t) => {
      window.draw(t);
      return document
        .querySelector("canvas")
        .toDataURL("image/png")
        .split(",")[1];
    }, frame / 24);
    const pixels = Buffer.from(data, "base64");
    if (frame === 0) {
      const poster = await page.evaluate(() => document.querySelector("canvas").toDataURL("image/webp", 0.84).split(",")[1]);
      await writeFile(dest + "avenida-poster.webp", Buffer.from(poster, "base64"));
    }
    if (!encoder.stdin.write(pixels)) await once(encoder.stdin, "drain");
  }
  encoder.stdin.end();
  if ((await finished)[0] !== 0) throw new Error("VP9 encoding failed");
  await rename(tmp, dest + "avenida.webm");
} finally {
  encoder?.kill();
  await browser?.close();
  server.close();
  await rm(tmp, { force: true });
}
