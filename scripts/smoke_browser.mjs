// Requiere frontend/dist (pnpm build), el entorno uv del backend, Playwright y Chromium.
// Variables: CHROMIUM_PATH (binario; respaldo: búsqueda en PATH) y PLAYWRIGHT_DIR
// (carpeta con node_modules/playwright; respaldo: raíz, frontend/, NODE_PATH).
// `--check` solo comprueba que Playwright y Chromium existen (exit 0/1) y no arranca nada.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { accessSync, constants, existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);

function resolvePlaywright() {
  const dirs = [process.env.PLAYWRIGHT_DIR, root, join(root, "frontend"),
    ...(process.env.NODE_PATH ?? "").split(delimiter)].filter(Boolean);
  try {
    return require(require.resolve("playwright", { paths: dirs }));
  } catch {
    return null;
  }
}

function resolveChromium() {
  const isExecutable = file => {
    try { accessSync(file, constants.X_OK); return true; } catch { return false; }
  };
  const fromEnv = process.env.CHROMIUM_PATH;
  if (fromEnv) return isExecutable(fromEnv) ? fromEnv : null;
  for (const name of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"]) {
    for (const dir of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
      const file = join(dir, name);
      if (existsSync(file) && isExecutable(file)) return file;
    }
  }
  return null;
}

const playwright = resolvePlaywright();
const chromiumPath = resolveChromium();
if (!playwright || !chromiumPath) {
  console.error(`smoke omitido: falta ${[!chromiumPath && "chromium (CHROMIUM_PATH o PATH)",
    !playwright && "playwright (PLAYWRIGHT_DIR o NODE_PATH)"].filter(Boolean).join(" y ")}`);
  process.exit(process.argv.includes("--check") ? 1 : 2);
}
if (process.argv.includes("--check")) process.exit(0);
if (!existsSync(join(root, "frontend/dist/index.html"))) {
  console.error("Falta frontend/dist: ejecuta `pnpm build` en frontend/ antes del smoke.");
  process.exit(3);
}
const { chromium } = playwright;
const host = "127.0.0.1";
const processes = [];

async function freePort() {
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

async function start(command, args, cwd, url, env = process.env) {
  const child = spawn(command, args, { cwd, env, detached: true, stdio: "inherit" });
  const exited = new Promise(resolve => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
    child.once("error", error => resolve({ error }));
  });
  processes.push({ child, exited });
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await Promise.race([exited, delay(100)]);
    assert(!result, `${command} terminó antes de responder: ${JSON.stringify(result)}`);
    const response = await fetch(url, { signal: AbortSignal.timeout(500) }).catch(() => null);
    if (response?.ok) return;
  }
  throw new Error(`${command} no respondió en ${url}`);
}

async function stop({ child, exited }) {
  if (!child.pid) return;
  function signalGroup(signal) {
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  signalGroup("SIGTERM");
  if (!(await Promise.race([exited, delay(2000, null, { ref: false })]))) {
    signalGroup("SIGKILL");
    await exited;
  }
}

let browser;
let page;
const routeFailures = [];
try {
  const apiPort = await freePort();
  const api = `http://${host}:${apiPort}`;
  await start("uv", ["run", "--no-sync", "uvicorn",
    "digital_twin.interfaces.http.app:create_app", "--factory", "--host", host,
    "--port", String(apiPort), "--no-access-log",
  ], join(root, "backend"), `${api}/health`, {
    ...process.env,
    CASES_DIR: join(root, "cases"),
    CROMA_CACHE_DIR: join(root, "cases/cache"),
    CROMA_API_KEY: "",
    INKLING_API_KEY: "",
    MISTRAL_API_KEY: "",
    FIRECRAWL_API_KEY: "",
    MERCADO_PUBLICO_TICKET: "",
  });

  const previewPort = await freePort();
  const preview = `http://${host}:${previewPort}`;
  await start(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host",
    host, "--port", String(previewPort), "--strictPort", "--bypass-lock"], join(root, "frontend"), preview);

  browser = await chromium.launch({
    executablePath: chromiumPath,
    args: ["--enable-unsafe-swiftshader"],
  });
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  // Peticiones abortadas tras fallar el reenvío a la API temporal: si el smoke falla después, se adjuntan al error.
  const abortedUrls = new Set();
  page.on("console", message => {
    if (message.type() !== "error") return;
    // route.abort() genera "Failed to load resource: net::ERR_FAILED" con la URL abortada: no es un error de la app.
    if (message.text().includes("net::ERR_FAILED") && abortedUrls.has(message.location().url)) return;
    errors.push(message.text());
  });
  // El bundle fija localhost:8000. Enviar esas peticiones a la API temporal real.
  await page.route(url => url.origin === (process.env.SMOKE_BUILD_API_ORIGIN ?? "http://localhost:8000"),
    async route => {
      const request = route.request();
      const url = new URL(request.url());
      const target = `${api}${url.pathname}${url.search}`;
      const closed = error => /Target closed|has been closed/i.test(String(error?.message));
      let response = null, lastError = null;
      for (let attempt = 1; attempt <= 2 && !response; attempt++) {
        try {
          // route.fetch reenvía método y cuerpo originales: un POST reintentado puede duplicar efectos en la API temporal.
          response = await route.fetch({ url: target });
        } catch (error) {
          if (closed(error)) return; // teardown: la página ya no existe
          lastError = error;
        }
      }
      try {
        if (response) {
          await route.fulfill({ response });
          return;
        }
        routeFailures.push({ method: request.method(), path: url.pathname, error: String(lastError?.message ?? lastError) });
        abortedUrls.add(request.url());
        await route.abort();
      } catch (error) {
        if (!closed(error)) routeFailures.push({ method: request.method(), path: url.pathname, error: String(error?.message ?? error) });
      }
    }).catch(() => {});

  // La portada recorre el flujo y lleva al inicio de un proyecto o a un caso.
  await page.goto(`${preview}/`);
  await page.getByRole("heading", { level: 1, name: "No planifiques a ciegas. Prueba Remus.", exact: true }).waitFor();
  await page.locator("main canvas").waitFor({ state: "visible" });
  for (const step of ["Comparar", "Rastrear", "Decidir", "Definir"]) {
    const control = page.getByRole("button", { name: new RegExp(step) })
      .or(page.getByRole("tab", { name: new RegExp(step) }));
    await control.click();
    const selected = await control.getAttribute("aria-pressed") ?? await control.getAttribute("aria-selected");
    assert.equal(selected, "true", `paso visible: ${step}`);
  }
  await page.getByRole("link", { name: "Validar un proyecto", exact: false }).first().click();
  await page.waitForURL("**/proyectos?nuevo=1");
  await page.getByRole("dialog").waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${preview}/`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "sin desbordamiento horizontal en móvil");
  await page.locator('a[href="/mesa?p=demo%3Acostanera_holanda_hospital"]').click();
  await page.waitForURL("**/mesa?p=demo%3Acostanera_holanda_hospital");
  await page.getByRole("heading", { level: 1, name: "Costanera Center · Obra en Holanda frente al Hospital Metropolitano", exact: true }).waitFor();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  console.log("Landing: escena 3D, flujo, acceso a nuevo proyecto y caso móvil OK");

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${preview}/mesa`);
  await page.waitForURL("**/proyectos");

  for (const id of ["costanera_nueva_tajamar", "costanera_holanda_hospital", "el_cortijo_patagonica"]) {
    const detail = await fetch(`${api}/api/cases/${id}`).then(response => response.json());
    if (!page.url().includes("/proyectos")) await page.goto(`${preview}/proyectos`);
    await page.locator(`a[href="/mesa?p=${encodeURIComponent(`demo:${id}`)}"]`).click();
    await page.waitForURL(`**/mesa?p=demo%3A${id}`);
    assert.equal(await page.getByRole("combobox").count(), 0, "selector de proyecto eliminado");
    await page.getByRole("heading", { level: 1, name: detail.name, exact: true }).waitFor();
    const [response] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === "/api/simulate/compare" &&
        response.request().method() === "POST" && response.request().postDataJSON().case_id === id),
      page.getByRole("button", { name: "Simular propuesta del estudio" }).click(),
    ]);
    assert.equal(response.status(), 200, `${id}: comparación HTTP`);
    const { comparisons } = await response.json();
    assert.equal(comparisons.length, 3, `${id}: cargas`);

    const maps = page.locator("canvas.maplibregl-canvas");
    await maps.first().waitFor({ state: "visible" });
    const dimensions = await maps.evaluateAll(nodes => nodes.map(canvas => ({
      width: canvas.clientWidth, height: canvas.clientHeight,
    })));
    assert(dimensions.every(({ width, height }) => width > 0 && height > 0), `${id}: tamaño del mapa`);

    const personHours = page.locator('[aria-label="Demora en horas-persona"]');
    await personHours.waitFor({ state: "visible" });
    const hoursText = await personHours.innerText();
    assert.match(hoursText, /Ocupación\s*Supuesto/);
    const { base, proposal, delta_person_delay_hours } = comparisons[1];
    for (const hours of [base.total_person_delay_hours, proposal.total_person_delay_hours, delta_person_delay_hours]) {
      assert(Number.isFinite(hours), `${id}: horas-persona numéricas`);
      assert(hoursText.includes(hours.toLocaleString("es-CL", { maximumFractionDigits: 1 })),
        `${id}: falta el valor ${hours} en el KPI`);
    }
    const balance = page.locator("summary", { hasText: /viajes en ambos|no cuadran/ }).first();
    if (!(await balance.evaluate((el) => el.parentElement?.hasAttribute("open")))) await balance.click();
    const balances = page.getByRole("group", { name: /^Balance / }).filter({ hasText: "solicitados" });
    await balances.nth(1).waitFor({ state: "visible" });
    assert.equal(await balances.count(), 2);
    for (const balance of await balances.all()) assert.match(await balance.innerText(), /✓ cuadra/);

    for (const [format, item] of [["html", "Informe imprimible (HTML)"], ["md", "Texto con formato (Markdown)"]]) {
      await page.getByRole("button", { name: "Exportar informe" }).click();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: item }).click(),
      ]);
      const filename = download.suggestedFilename();
      assert(filename.startsWith(`informe_${id}_`) && filename.endsWith(`.${format}`), filename);
      const content = await readFile(await download.path(), "utf8");
      assert.match(content, format === "html" ? /^<!doctype html>/i : /^# /m);
      for (const section of [detail.name, "KPIs Base vs Propuesta", "horas-persona"]) {
        assert(content.includes(section), `${filename}: falta ${section}`);
      }
    }
    console.log(`${id}: mapa ${dimensions.map(({ width, height }) => `${width}×${height}`).join(" / ")}, horas-persona, 2 balances, informe HTML y MD OK`);
  }

  await page.goto(`${preview}/proyectos?nuevo=1`);
  await page.getByRole("button", { name: /Buscar una obra o proyecto existente/ }).click();
  assert.equal(await page.getByRole("tab", { name: "Subir PDF / URL" }).count(), 0, "no duplicar la opción de subir en búsqueda");
  await page.getByRole("tab", { name: /^Recientes/ }).waitFor();
  assert(!(await page.getByText("Cómo funciona REMUS", { exact: true }).count()), "el onboarding no repite cómo funciona");
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByRole("button", { name: "Nuevo proyecto" }).click();
  await page.getByRole("button", { name: /Subir documentos o pegar URL oficial/ }).click();
  await page.getByRole("tab", { name: "Subir PDF / URL" }).waitFor();
  assert.equal(await page.getByRole("tab", { name: "Buscar proyecto" }).count(), 0, "el flujo de subida no ofrece buscar proyecto");
  await page.getByRole("tab", { name: /^Recientes/ }).waitFor();
  console.log("Onboarding: opciones de fuente y caché recientes OK");

  if (routeFailures.length) console.warn(`Aviso: ${routeFailures.length} petición(es) a la API temporal fallaron y se abortaron: ${JSON.stringify(routeFailures)}`);
  assert.deepEqual(errors, [], "Errores de Chromium");
  console.log("0 pageerror / console.error");
} catch (error) {
  // Solo se adjuntan al fallo: si el smoke pasó, las peticiones abortadas no eran necesarias.
  if (routeFailures.length && error instanceof Error) {
    error.message += `\nPeticiones a la API temporal abortadas tras reintentar: ${JSON.stringify(routeFailures)}`;
  }
  throw error;
} finally {
  try {
    await page?.unrouteAll({ behavior: "ignoreErrors" });
    await browser?.close();
  } finally {
    await Promise.all(processes.map(stop));
    console.log("Procesos temporales cerrados");
  }
}
