// Deja vacía la carpeta donde trabaja el agente durante los E2E.
// En .mjs (JavaScript puro) para que funcione igual en Linux, macOS y Windows.
// La ruta es fija a propósito: un script que borra carpetas no debe aceptar
// rutas desde fuera.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".workspace");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
