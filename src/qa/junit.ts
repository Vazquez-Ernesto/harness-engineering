/**
 * Lectura de reportes JUnit XML.
 *
 * Maven (Surefire/Failsafe) y Gradle los generan siempre, y Jest, Vitest,
 * pytest o Playwright pueden generarlos con una opción. Son mucho mejores
 * que la salida de consola para diagnosticar:
 *   - Dicen exactamente qué test falló, con su mensaje y su stack trace.
 *   - No traen ruido (descargas de Maven, logs, colores).
 *   - Ocupan poco: menos tokens y menos coste por diagnóstico.
 */
import fs from "node:fs";
import path from "node:path";
import { XMLParser } from "fast-xml-parser";

export interface JUnitFailure {
  suite: string;
  test: string;
  kind: "fallo" | "error";
  message: string;
  /** Primeras líneas útiles del stack trace (sin frames de JUnit, del JDK, de Maven...). */
  trace: string[];
}

export interface JUnitSummary {
  files: string[];
  tests: number;
  failures: number;
  errors: number;
  skipped: number;
  failed: JUnitFailure[];
}

/** Carpetas donde las herramientas suelen dejar los reportes. */
const REPORT_DIRS = new Set(["surefire-reports", "failsafe-reports", "test-results", "test-reports", "junit-reports"]);
const SKIP_DIRS = new Set([".git", "node_modules", ".harness", ".gradle", ".idea"]);
const MAX_FILES = 200;
const MAX_FILE_BYTES = 5_000_000;
const MAX_DEPTH = 7;
const MAX_FAILURES = 20;
const MAX_TRACE_LINES = 6;

/** Frames que no son del proyecto: no ayudan a encontrar el problema. */
const NOISE_FRAME = /^at (org\.junit|org\.opentest4j|org\.apiguardian|org\.assertj|java\.|javax\.|jdk\.|sun\.|org\.apache\.maven|org\.gradle|worker\.org\.gradle|kotlin\.|node:internal)/;

function isReportFile(file: string, parentDir: string): boolean {
  if (!file.endsWith(".xml")) return false;
  return REPORT_DIRS.has(parentDir) || /^(TEST-.*|junit.*|.*-junit)\.xml$/i.test(file);
}

/**
 * Busca reportes JUnit en el proyecto. Solo devuelve los modificados desde
 * `since` (ms): un reporte de una ejecución anterior mentiría.
 */
export function findJUnitReports(root: string, since: number): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > MAX_DEPTH || found.length >= MAX_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full, depth + 1);
      } else if (entry.isFile() && isReportFile(entry.name, path.basename(dir))) {
        const stat = fs.statSync(full);
        // 1 s de margen: algunos sistemas de archivos guardan el mtime redondeado.
        if (stat.mtimeMs >= since - 1000 && stat.size <= MAX_FILE_BYTES) found.push(full);
      }
    }
  };
  walk(root, 0);
  return found.sort();
}

interface XmlCase {
  name?: string;
  classname?: string;
  failure?: XmlProblem | XmlProblem[] | string;
  error?: XmlProblem | XmlProblem[] | string;
}
interface XmlProblem {
  message?: string;
  type?: string;
  "#text"?: string;
}
interface XmlSuite {
  name?: string;
  testcase?: XmlCase[];
  testsuite?: XmlSuite[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  isArray: (name) => name === "testsuite" || name === "testcase",
  // Las entidades de un DOCTYPE no se expanden: el XML puede venir de código ajeno (un PR).
  processEntities: false,
  htmlEntities: false,
});

function cleanTrace(text: string): string[] {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const [first, ...rest] = lines;
  const frames = rest.filter((l) => l.startsWith("at ") && !NOISE_FRAME.test(l));
  return [first!, ...frames].slice(0, MAX_TRACE_LINES);
}

/** Decodifica las entidades XML básicas (las únicas que esperamos en un reporte). */
function decode(text: string): string {
  return text
    .split("&lt;").join("<")
    .split("&gt;").join(">")
    .split("&quot;").join('"')
    .split("&apos;").join("'")
    .split("&amp;").join("&");
}

function problemsOf(testCase: XmlCase, key: "failure" | "error"): XmlProblem[] {
  const value = testCase[key];
  if (value === undefined) return [];
  if (typeof value === "string") return [{ "#text": value }];
  return Array.isArray(value) ? value : [value];
}

function collectSuites(node: { testsuite?: XmlSuite[] }): XmlSuite[] {
  const suites: XmlSuite[] = [];
  for (const suite of node.testsuite ?? []) {
    suites.push(suite, ...collectSuites(suite));
  }
  return suites;
}

export function parseJUnitXml(xml: string): Omit<JUnitSummary, "files"> {
  const doc = parser.parse(xml) as { testsuites?: { testsuite?: XmlSuite[] }; testsuite?: XmlSuite[] };
  const suites = [...collectSuites(doc.testsuites ?? {}), ...collectSuites(doc)];
  const summary: Omit<JUnitSummary, "files"> = { tests: 0, failures: 0, errors: 0, skipped: 0, failed: [] };

  for (const suite of suites) {
    for (const testCase of suite.testcase ?? []) {
      summary.tests++;
      if ("skipped" in testCase) summary.skipped++;
      for (const key of ["failure", "error"] as const) {
        for (const problem of problemsOf(testCase, key)) {
          if (key === "failure") summary.failures++;
          else summary.errors++;
          const text = decode(problem["#text"] ?? "");
          const message = decode(problem.message ?? "") || text.split("\n")[0] || problem.type || "";
          summary.failed.push({
            suite: testCase.classname || suite.name || "",
            test: testCase.name ?? "",
            kind: key === "failure" ? "fallo" : "error",
            message,
            trace: cleanTrace(text),
          });
        }
      }
    }
  }
  return summary;
}

/** Lee y combina todos los reportes. Un archivo ilegible se ignora, no tumba el diagnóstico. */
export function readJUnitReports(files: string[]): JUnitSummary {
  const total: JUnitSummary = { files: [], tests: 0, failures: 0, errors: 0, skipped: 0, failed: [] };
  for (const file of files) {
    try {
      const part = parseJUnitXml(fs.readFileSync(file, "utf8"));
      total.files.push(file);
      total.tests += part.tests;
      total.failures += part.failures;
      total.errors += part.errors;
      total.skipped += part.skipped;
      total.failed.push(...part.failed);
    } catch {
      // XML corrupto o de otro formato: seguimos con los demás.
    }
  }
  return total;
}

/** Resumen compacto para el prompt del modelo. */
export function formatJUnitSummary(summary: JUnitSummary, root: string): string {
  const header =
    `Reportes JUnit (${summary.files.length}): ${summary.tests} tests, ${summary.failures} fallos, ` +
    `${summary.errors} errores, ${summary.skipped} omitidos.`;
  const items = summary.failed.slice(0, MAX_FAILURES).map((f, i) => {
    const trace = f.trace.slice(1).map((l) => `     ${l}`);
    return [`${i + 1}. ${f.suite} › ${f.test} (${f.kind})`, `   ${f.message}`, ...trace].join("\n");
  });
  const more = summary.failed.length > MAX_FAILURES ? `\n… y ${summary.failed.length - MAX_FAILURES} fallos más.` : "";
  const files = summary.files.map((f) => path.relative(root, f)).join(", ");
  return `${header}\nArchivos: ${files}\n\n${items.join("\n\n")}${more}`;
}
