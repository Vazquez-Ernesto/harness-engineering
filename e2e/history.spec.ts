/**
 * Persistencia de conversaciones vista desde la UI: el historial sobrevive
 * a recargar la página y, al reabrir una conversación, el agente tiene todo
 * el contexto anterior.
 */
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function openChat(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByText("conectado", { exact: true })).toBeVisible();
}

/**
 * Envía un mensaje y espera a que el turno TERMINE (aparece su resumen).
 * Esperar al botón "Enviar" no basta: ya está visible antes de que el turno
 * empiece, y el test seguiría antes de tiempo (una carrera = test flaky).
 */
async function send(page: Page, text: string): Promise<void> {
  const turnEnds = page.locator(".turn-end");
  const before = await turnEnds.count();
  await page.getByPlaceholder(/Pide algo al agente/).fill(text);
  await page.keyboard.press("Enter");
  await expect(turnEnds).toHaveCount(before + 1);
}

const history = (page: Page) => page.getByRole("complementary", { name: "Historial de conversaciones" });

test("la conversación se guarda, sobrevive a recargar y conserva el contexto", async ({ page }) => {
  // Texto único: el workspace de los E2E acumula conversaciones de otros tests.
  const firstMessage = `apunta esto ${randomUUID().slice(0, 8)}`;
  await openChat(page);
  await send(page, firstMessage);
  await expect(history(page).getByText(firstMessage)).toBeVisible();

  // Recargar = cerrar la pestaña y volver: la conversación sigue en el historial.
  await page.reload();
  await expect(page.getByText("conectado", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "¿En qué trabajamos?" })).toBeVisible();
  await history(page).getByText(firstMessage).click();

  await expect(page.locator(".msg-user")).toHaveText([firstMessage]);
  await expect(page.locator(".assistant-text")).toHaveText(["Mensaje recibido."]);

  // El modelo recibe la conversación anterior + el mensaje nuevo: 2 mensajes del usuario.
  await send(page, "[contexto]");
  await expect(page.locator(".assistant-text").last()).toHaveText("Veo 2 mensajes tuyos en esta conversación.");
});

test("Nueva conversación empieza sin contexto", async ({ page }) => {
  await openChat(page);
  await send(page, `primera ${randomUUID().slice(0, 8)}`);
  await history(page).getByRole("button", { name: "Nueva conversación" }).click();
  // La limpieza de la pantalla llega desde el servidor un instante después:
  // hay que esperarla antes de seguir, o `send` contaría el turno anterior.
  await expect(page.getByRole("heading", { name: "¿En qué trabajamos?" })).toBeVisible();

  await send(page, "[contexto]");
  await expect(page.locator(".assistant-text").last()).toHaveText("Veo 1 mensajes tuyos en esta conversación.");
});

test("se puede borrar una conversación del historial", async ({ page }) => {
  const title = `para borrar ${randomUUID().slice(0, 8)}`;
  await openChat(page);
  await send(page, title);
  await expect(history(page).getByText(title)).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await history(page).getByRole("button", { name: `Borrar "${title}"` }).click();

  await expect(history(page).getByText(title)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "¿En qué trabajamos?" })).toBeVisible();
});

test("en móvil el historial se abre con ☰ y se cierra con Escape o tocando fuera", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await openChat(page);
  const newButton = history(page).getByRole("button", { name: "Nueva conversación" });
  await expect(newButton).not.toBeInViewport();

  await page.getByRole("button", { name: "Mostrar historial" }).click();
  await expect(newButton).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(newButton).not.toBeInViewport();

  await page.getByRole("button", { name: "Mostrar historial" }).click();
  await expect(newButton).toBeInViewport();
  await page.getByRole("button", { name: "Cerrar historial" }).click({ position: { x: 370, y: 400 } });
  await expect(newButton).not.toBeInViewport();
});
