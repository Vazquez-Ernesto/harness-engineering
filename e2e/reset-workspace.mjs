// Deja vacía la carpeta donde trabaja el agente durante los E2E.
// En .mjs (JavaScript puro) para que funcione igual en Linux, macOS y Windows.
import fs from "node:fs";

const dir = process.argv[2] ?? "e2e/.workspace";
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
