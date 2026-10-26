/**
 * Seguridad del servidor, probada desde fuera como lo haría un atacante.
 */
import { expect, test } from "@playwright/test";
import WebSocket from "ws";
import { HARNESS_PORT } from "../playwright.config.js";

/** Intenta abrir el WebSocket del harness con un Origin concreto. */
function tryConnect(origin: string): Promise<"conectado" | "rechazado"> {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${HARNESS_PORT}/ws`, { origin });
    socket.on("open", () => {
      socket.close();
      resolve("conectado");
    });
    socket.on("error", () => resolve("rechazado"));
  });
}

test("el WebSocket rechaza conexiones desde otras webs (Cross-Site WebSocket Hijacking)", async () => {
  expect(await tryConnect("https://web-maliciosa.com")).toBe("rechazado");
  expect(await tryConnect(`http://localhost:${HARNESS_PORT}`)).toBe("conectado");
});

test("el servidor no sirve archivos fuera de la carpeta de la web", async ({ request }) => {
  // %2e%2e es ".." codificado: el navegador no lo normaliza, así que llega tal cual al servidor.
  const response = await request.get("/%2e%2e/%2e%2e/package.json");
  // Si intentas salir de la carpeta, recibes la app (index.html), nunca el archivo.
  expect(await response.text()).not.toContain('"name": "harness-engineering"');
});
