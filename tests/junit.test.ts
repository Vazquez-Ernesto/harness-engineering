import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findJUnitReports, formatJUnitSummary, parseJUnitXml, readJUnitReports } from "../src/qa/junit.js";
import { buildDiagnosePrompt } from "../src/qa/report.js";
import { diagnose } from "../src/qa/diagnose.js";
import { shellInvocation, shellName } from "../src/tools/shell.js";
import { buildSystemPrompt } from "../src/prompts/system.js";
import { loadConfig } from "../src/config.js";
import { FakeModel, message, readFile, text } from "./helpers/fake-model.js";
import { makeWorkspace } from "./helpers/workspace.js";

const fixture = (name: string) => fs.readFileSync(path.resolve("tests/fixtures/junit", name), "utf8");

describe("parseJUnitXml", () => {
  it("lee un reporte real de Maven Surefire con un fallo", () => {
    const summary = parseJUnitXml(fixture("surefire-fallo.xml"));
    expect(summary).toMatchObject({ tests: 2, failures: 1, errors: 0, skipped: 0 });
    expect(summary.failed[0]).toEqual({
      suite: "com.ejemplo.EstadisticasTest",
      test: "promedioConDecimales",
      kind: "fallo",
      message: "expected: <1.5> but was: <1.0>",
      // Sin frames de JUnit ni del JDK: solo lo que ayuda a encontrar el problema.
      trace: [
        "org.opentest4j.AssertionFailedError: expected: <1.5> but was: <1.0>",
        "at com.ejemplo.EstadisticasTest.promedioConDecimales(EstadisticasTest.java:12)",
      ],
    });
  });

  it("distingue errores (excepciones) de fallos (aserciones)", () => {
    const summary = parseJUnitXml(fixture("surefire-error.xml"));
    expect(summary).toMatchObject({ tests: 1, failures: 0, errors: 1 });
    expect(summary.failed[0]).toMatchObject({ kind: "error", message: "Falta la variable de entorno DB_URL" });
    expect(summary.failed[0]!.trace).toContain("at com.ejemplo.Configuracion.urlBaseDeDatos(Configuracion.java:13)");
  });

  it("entiende <testsuites>, fallos sin texto y tests omitidos (formato de Jest, pytest, Gradle)", () => {
    const summary = parseJUnitXml(`<?xml version="1.0"?>
<testsuites>
  <testsuite name="carrito">
    <testcase classname="carrito" name="suma el total"><failure message="esperaba 30 y fue 20"/></testcase>
    <testcase classname="carrito" name="vacío"/>
    <testcase classname="carrito" name="pendiente"><skipped/></testcase>
  </testsuite>
  <testsuite name="otra"><testcase name="ok"/></testsuite>
</testsuites>`);
    expect(summary).toMatchObject({ tests: 4, failures: 1, skipped: 1 });
    expect(summary.failed[0]).toMatchObject({ test: "suma el total", message: "esperaba 30 y fue 20" });
  });

  it("no expande entidades de un DOCTYPE (el XML puede venir de un PR malicioso)", () => {
    const xml = `<?xml version="1.0"?>
<!DOCTYPE t [<!ENTITY a "AAAAAAAAAA"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]>
<testsuite name="s"><testcase name="x"><failure message="&b;">&b;</failure></testcase></testsuite>`;
    const summary = parseJUnitXml(xml);
    expect(summary.failed[0]!.message.length).toBeLessThan(20);
  });
});

describe("findJUnitReports y resumen", () => {
  it("encuentra reportes de Maven y Gradle, e ignora los de ejecuciones anteriores y node_modules", async () => {
    const root = await makeWorkspace({
      "target/surefire-reports/TEST-a.xml": fixture("surefire-fallo.xml"),
      "build/test-results/test/TEST-b.xml": fixture("surefire-error.xml"),
      "node_modules/pkg/test-results/TEST-c.xml": "<testsuite/>",
      "target/surefire-reports/viejo.xml": "<testsuite/>",
      "src/datos.xml": "<config/>",
    });
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(root, "target/surefire-reports/viejo.xml"), old, old);

    const found = findJUnitReports(root, Date.now() - 5_000).map((f) => path.relative(root, f));
    expect(found).toEqual(["build/test-results/test/TEST-b.xml", "target/surefire-reports/TEST-a.xml"]);
  });

  it("un XML corrupto se ignora y no tumba el resto", async () => {
    const root = await makeWorkspace({ "a.xml": "<testsuite><roto", "b.xml": fixture("surefire-fallo.xml") });
    const summary = readJUnitReports([path.join(root, "a.xml"), path.join(root, "b.xml")]);
    expect(summary).toMatchObject({ failures: 1 });
    expect(summary.files).toHaveLength(1);
  });

  it("el resumen es compacto y legible", async () => {
    const root = await makeWorkspace({ "target/surefire-reports/TEST-a.xml": fixture("surefire-fallo.xml") });
    const text = formatJUnitSummary(readJUnitReports(findJUnitReports(root, 0)), root);
    expect(text).toBe(
      "Reportes JUnit (1): 2 tests, 1 fallos, 0 errores, 0 omitidos.\n" +
        "Archivos: target/surefire-reports/TEST-a.xml\n\n" +
        "1. com.ejemplo.EstadisticasTest › promedioConDecimales (fallo)\n" +
        "   expected: <1.5> but was: <1.0>\n" +
        "     at com.ejemplo.EstadisticasTest.promedioConDecimales(EstadisticasTest.java:12)",
    );
  });
});

describe("diagnose con JUnit", () => {
  it("el prompt incluye <junit_report> y recorta más la salida de consola", () => {
    const prompt = buildDiagnosePrompt("mvn test", 1, "x".repeat(50_000), "Reportes JUnit (1): ...");
    expect(prompt).toContain("<junit_report>\nReportes JUnit (1): ...\n</junit_report>");
    expect(prompt).toContain("Usa <junit_report> como fuente principal");
    expect(prompt.length).toBeLessThan(10_000);
  });

  it("si los tests generan reportes JUnit, el modelo los recibe", async () => {
    const root = await makeWorkspace({ "reporte.xml": fixture("surefire-fallo.xml") });
    const model = new FakeModel([readFile("reporte.xml"), message("end_turn", [text("## Diagnóstico\n**Tipo:** test incorrecto")])]);
    // El "comando de tests" genera el reporte como lo haría Maven, y falla.
    await diagnose({
      config: loadConfig({ OLLAMA_BASE_URL: "http://127.0.0.1:1/v1" }),
      workspaceRoot: root,
      testCommand: "mkdir -p target/surefire-reports && cp reporte.xml target/surefire-reports/TEST-x.xml && exit 1",
      model,
    });
    const prompt = model.requests[0]!.messages[0]!.content as string;
    expect(prompt).toContain("<junit_report>");
    expect(prompt).toContain("com.ejemplo.EstadisticasTest › promedioConDecimales (fallo)");
  });
});

describe("shell según el sistema", () => {
  it("Linux/macOS usan bash; Windows usa PowerShell", () => {
    expect(shellInvocation("npm test", "linux")).toEqual({ file: "bash", args: ["-c", "npm test"] });
    expect(shellInvocation("mvn test", "win32")).toEqual({
      file: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "mvn test"],
    });
    expect(shellName("win32")).toBe("PowerShell");
    expect(shellName("darwin")).toBe("bash");
  });

  it("el system prompt le dice al modelo qué shell tiene", () => {
    const win = buildSystemPrompt({ workspaceRoot: "C:\\proyecto", platform: "win32", date: "2026-11-22" });
    expect(win).toContain("PowerShell (escribe los comandos en sintaxis de PowerShell)");
    expect(buildSystemPrompt({ workspaceRoot: "/p", platform: "linux", date: "2026-11-22" })).toContain("Shell de la herramienta bash: bash");
  });
});
