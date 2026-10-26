/**
 * Tests E2E de la UI: un navegador real usa el harness como lo haría una
 * persona, contra el modelo falso de e2e/mock-llm.ts.
 *
 * Cada test abre una pestaña nueva = una sesión nueva del agente.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { WORKSPACE } from "../playwright.config.js";

const workspaceFile = (name: string) => path.join(WORKSPACE, name);
/**
 * Cada escenario del modelo falso crea un archivo fijo. Se borra antes del
 * test para no depender de lo que dejó una ejecución anterior.
 */
function freshFile(name: string): string {
  fs.rmSync(workspaceFile(name), { force: true });
  return name;
}

async function openChat(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByText("conectado", { exact: true })).toBeVisible();
}

async function send(page: Page, text: string): Promise<void> {
  await page.getByPlaceholder(/Pide algo al agente/).fill(text);
  await page.keyboard.press("Enter");
}

test("muestra el proveedor configurado y deshabilita los que no tienen clave", async ({ page }) => {
  await openChat(page);

  const provider = page.getByLabel("Proveedor");
  await expect(provider).toHaveValue("ollama");
  await expect(page.getByLabel("Modelo")).toHaveValue("modelo-e2e");
  await expect(provider.locator("option", { hasText: "Google Gemini" })).toBeDisabled();
});

test("conversación simple: responde y muestra el resumen del turno", async ({ page }) => {
  await openChat(page);
  await send(page, "hola agente");

  await expect(page.locator(".msg-user")).toHaveText("hola agente");
  await expect(page.locator(".assistant-text")).toHaveText("Mensaje recibido.");
  await expect(page.locator(".turn-end")).toContainText("completado · 1 pasos");

  await page.getByRole("button", { name: "Nueva conversación" }).click();
  await expect(page.getByRole("heading", { name: "¿En qué trabajamos?" })).toBeVisible();
});

test("pide permiso antes de escribir y crea el archivo al aprobar", async ({ page }) => {
  const file = freshFile("aprobado.md");
  await openChat(page);
  await send(page, "[crear-aprobado]");

  // La lectura (list_files) no pide permiso; la escritura sí.
  await expect(page.locator(".tool", { hasText: "list_files" })).toHaveClass(/tool-ok/);
  const writeCard = page.locator(".tool", { hasText: "write_file" });
  await expect(writeCard.getByText("¿Permitir esta acción de escritura?")).toBeVisible();
  expect(fs.existsSync(workspaceFile(file))).toBe(false);

  await writeCard.getByRole("button", { name: "Sí", exact: true }).click();

  await expect(writeCard).toHaveClass(/tool-ok/);
  await expect(page.locator(".assistant-text").last()).toHaveText(`Listo: creé ${file}.`);
  await expect(page.locator(".turn-end")).toContainText("completado · 3 pasos");
  expect(fs.readFileSync(workspaceFile(file), "utf8")).toBe(`# ${file}\n`);
});

test("si rechazas el permiso no se escribe nada y el agente lo acepta", async ({ page }) => {
  const file = freshFile("rechazado.md");
  await openChat(page);
  await send(page, "[crear-rechazado]");

  const writeCard = page.locator(".tool", { hasText: "write_file" });
  await writeCard.getByRole("button", { name: "No", exact: true }).click();

  await expect(writeCard).toHaveClass(/tool-error/);
  await expect(page.locator(".assistant-text").last()).toHaveText(`Entendido, no creo ${file}.`);
  expect(fs.existsSync(workspaceFile(file))).toBe(false);
});

test("Detener mientras espera permiso cancela el turno", async ({ page }) => {
  const file = freshFile("cancelado.md");
  await openChat(page);
  await send(page, "[crear-cancelado]");

  await expect(page.getByText("¿Permitir esta acción de escritura?")).toBeVisible();
  await page.getByRole("button", { name: "Detener" }).click();

  await expect(page.locator(".turn-end")).toContainText("cancelado");
  await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
  expect(fs.existsSync(workspaceFile(file))).toBe(false);
});

test("un error del proveedor se muestra y se puede seguir conversando", async ({ page }) => {
  await openChat(page);
  await send(page, "[error]");

  await expect(page.locator(".error")).toContainText("ollama respondió 400");

  await send(page, "sigo aquí");
  await expect(page.locator(".assistant-text").last()).toHaveText("Mensaje recibido.");
});
