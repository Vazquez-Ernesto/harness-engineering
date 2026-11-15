/**
 * Configuración de los tests E2E (de punta a punta) con Playwright.
 *
 * Playwright arranca dos servidores antes de los tests:
 *   1. Un modelo de IA falso (e2e/mock-llm.ts): respuestas guionizadas, sin red.
 *   2. El harness real (UI web + servidor + agente) apuntando a ese modelo.
 * Después abre un navegador de verdad y usa la UI como lo harías tú.
 */
import { defineConfig, devices } from "@playwright/test";

export const HARNESS_PORT = 4399;
export const MOCK_LLM_PORT = 11998;
export const WORKSPACE = "e2e/.workspace";

export default defineConfig({
  testDir: "e2e",
  // Todos los tests comparten un servidor y una carpeta de trabajo: uno detrás de otro.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 30_000,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${HARNESS_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Opcional: usar un Chromium ya instalado en vez del que descarga Playwright
        // (útil en máquinas sin red para descargarlo). En CI no se define.
        launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
      },
    },
  ],
  webServer: [
    {
      command: "node --import tsx e2e/mock-llm.ts",
      url: `http://127.0.0.1:${MOCK_LLM_PORT}`,
      env: { MOCK_LLM_PORT: String(MOCK_LLM_PORT) },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npm run build && node e2e/reset-workspace.mjs && node dist/server/server.js --cwd ${WORKSPACE}`,
      url: `http://127.0.0.1:${HARNESS_PORT}`,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
      env: {
        HARNESS_PORT: String(HARNESS_PORT),
        HARNESS_PROVIDER: "ollama",
        HARNESS_MODEL: "modelo-e2e",
        OLLAMA_BASE_URL: `http://127.0.0.1:${MOCK_LLM_PORT}/v1`,
        // Vacías a propósito: aunque tengas claves en tu .env, los tests
        // deben ver siempre el mismo estado (solo Ollama configurado).
        OLLAMA_API_KEY: "",
        GEMINI_API_KEY: "",
        OPENROUTER_API_KEY: "",
        ANTHROPIC_API_KEY: "",
        HARNESS_LOG: "info",
      },
    },
  ],
});
