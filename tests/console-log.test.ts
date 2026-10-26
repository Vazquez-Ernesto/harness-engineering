import { describe, expect, it } from "vitest";
import { ConsoleLog, parseLogLevel } from "../src/observability/console-log.js";

function capture(level: "off" | "info" | "debug") {
  const lines: string[] = [];
  return { log: new ConsoleLog("s1", level, (l) => lines.push(l)), lines };
}

const assistantEvent = {
  type: "assistant_message",
  step: 1,
  stop_reason: "tool_use",
  content: [
    { type: "text", text: "Voy a leerlo." },
    { type: "tool_use", name: "read_file", input: { path: "a.txt" } },
  ],
  usage: { input_tokens: 120, output_tokens: 15 },
};

describe("ConsoleLog", () => {
  it("info: una línea legible por evento, con la sesión", () => {
    const { log, lines } = capture("info");
    log.record(assistantEvent);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/\[s1\] ◆ modelo: paso 1 · stop=tool_use · 120 in \/ 15 out · pide: read_file$/);
  });

  it("debug: añade el detalle completo debajo", () => {
    const { log, lines } = capture("debug");
    log.record(assistantEvent);
    expect(lines[1]).toBe("      │ Voy a leerlo.");
  });

  it("marca los errores de herramientas", () => {
    const { log, lines } = capture("info");
    log.record({ type: "tool_result", tool: "bash", is_error: true, content: "comando no encontrado" });
    expect(lines[0]).toMatch(/✗ bash ERROR: comando no encontrado$/);
  });

  it("off: no escribe nada", () => {
    const { log, lines } = capture("off");
    log.record(assistantEvent);
    log.info("hola");
    expect(lines).toEqual([]);
  });

  it("parseLogLevel usa info por defecto", () => {
    expect(parseLogLevel(undefined)).toBe("info");
    expect(parseLogLevel("cualquier-cosa")).toBe("info");
    expect(parseLogLevel("debug")).toBe("debug");
  });
});
