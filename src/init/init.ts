/**
 * `harness init`: genera el workflow de GitHub Actions que corre tus tests con
 * diagnóstico. Detecta el tipo de proyecto (Maven, Gradle o Node) para elegir
 * el comando de tests y cómo preparar el runner.
 *
 *   harness init [--provider gemini] [--test "comando"] [--cwd carpeta] [--force]
 */
import fs from "node:fs";
import path from "node:path";
import { PROVIDERS, isProviderId, type ProviderId } from "../model/providers.js";

/** La versión de la Action que usa el workflow generado (un tag que se mueve con cada 1.x). */
export const ACTION_REF = "Vazquez-Ernesto/harness-engineering@v1";
export const WORKFLOW_PATH = path.join(".github", "workflows", "harness.yml");

export type ProjectKind = "maven" | "gradle" | "node";

export interface DetectedProject {
  kind: ProjectKind;
  /** Comando de tests sugerido. */
  testCommand: string;
  /** Pasos de YAML que preparan el runner (Java, dependencias...). */
  setupSteps: string[];
  /** Otros tipos encontrados en la misma carpeta (p. ej. un front con package.json). */
  alsoFound: ProjectKind[];
}

const exists = (dir: string, file: string) => fs.existsSync(path.join(dir, file));

const SETUP_JAVA = (cache: "maven" | "gradle") => [
  "      - uses: actions/setup-java@v4",
  "        with:",
  "          distribution: temurin",
  "          java-version: 17",
  `          cache: ${cache}`,
];

/** Qué tipo de proyecto hay en `dir`. Java primero: un proyecto Java con un package.json suele ser un extra. */
export function detectProject(dir: string): DetectedProject | null {
  const found: ProjectKind[] = [];
  if (exists(dir, "pom.xml")) found.push("maven");
  if (exists(dir, "build.gradle") || exists(dir, "build.gradle.kts")) found.push("gradle");
  if (exists(dir, "package.json")) found.push("node");
  const kind = found[0];
  if (!kind) return null;
  const alsoFound = found.slice(1);

  if (kind === "maven") {
    return { kind, testCommand: "mvn -B -q test", setupSteps: SETUP_JAVA("maven"), alsoFound };
  }
  if (kind === "gradle") {
    // "bash gradlew": funciona aunque gradlew no tenga permiso de ejecución en el repo.
    const testCommand = exists(dir, "gradlew") ? "bash gradlew test --no-daemon" : "gradle test --no-daemon";
    return { kind, testCommand, setupSteps: SETUP_JAVA("gradle"), alsoFound };
  }
  const install = exists(dir, "package-lock.json") ? "npm ci" : "npm install";
  return { kind, testCommand: "npm test", setupSteps: [`      - run: ${install}`], alsoFound };
}

export function renderWorkflow(project: DetectedProject, provider: ProviderId, testCommand = project.testCommand): string {
  const secret = PROVIDERS[provider].apiKeyEnv;
  return [
    "# Generado por `harness init`. Corre tus tests en cada PR y, si fallan, un agente",
    "# investiga en solo lectura y comenta en el PR la causa, la evidencia y el arreglo.",
    "# Docs: https://github.com/Vazquez-Ernesto/harness-engineering/blob/main/docs/quickstart.md",
    "#",
    `# Secret necesario (Settings → Secrets and variables → Actions): ${secret}`,
    "name: Tests con diagnóstico",
    "",
    "on:",
    "  pull_request:",
    "  push:",
    "    branches: [main]",
    "",
    "permissions:",
    "  contents: read",
    "  pull-requests: write # para comentar el diagnóstico en el PR",
    "",
    "jobs:",
    "  test:",
    "    runs-on: ubuntu-24.04",
    "    timeout-minutes: 30",
    "    steps:",
    "      - uses: actions/checkout@v4",
    "      # El agente corre con Node.",
    "      - uses: actions/setup-node@v4",
    "        with:",
    "          node-version: 22",
    ...project.setupSteps,
    "      - name: Tests, con diagnóstico si fallan",
    `        uses: ${ACTION_REF}`,
    "        with:",
    `          test-command: ${JSON.stringify(testCommand)}`,
    `          provider: ${provider}`,
    `          api-key: \${{ secrets.${secret} }}`,
    "",
  ].join("\n");
}

export interface InitArgs {
  cwd: string;
  provider: ProviderId;
  test: string | null;
  force: boolean;
}

const USAGE = 'Uso: harness init [--provider gemini|ollama|openrouter|anthropic] [--test "comando"] [--cwd carpeta] [--force]';

export function parseInitArgs(argv: string[]): InitArgs {
  const args: InitArgs = { cwd: process.cwd(), provider: "gemini", test: null, force: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force") {
      args.force = true;
      continue;
    }
    const value = argv[i + 1];
    if (!["--provider", "--test", "--cwd"].includes(arg ?? "")) throw new Error(`Argumento desconocido: ${arg}\n${USAGE}`);
    if (value === undefined) throw new Error(`Falta el valor de ${arg}\n${USAGE}`);
    i++;
    if (arg === "--cwd") args.cwd = path.resolve(value);
    else if (arg === "--test") args.test = value;
    else {
      const provider = value.trim().toLowerCase();
      if (!isProviderId(provider)) throw new Error(`Proveedor desconocido: ${value}\n${USAGE}`);
      args.provider = provider;
    }
  }
  return args;
}

export function runInitCli(argv: string[], log: (line: string) => void = console.log): number {
  const args = parseInitArgs(argv);
  const project = detectProject(args.cwd);
  if (!project) {
    log(`No encontré pom.xml, build.gradle ni package.json en ${args.cwd}.`);
    log('Corré `harness init` en la raíz de tu proyecto, o indicá la carpeta con --cwd.');
    return 1;
  }
  const target = path.join(args.cwd, WORKFLOW_PATH);
  if (fs.existsSync(target) && !args.force) {
    log(`Ya existe ${WORKFLOW_PATH}. Usá --force para reemplazarlo.`);
    return 1;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, renderWorkflow(project, args.provider, args.test ?? undefined), "utf8");

  const secret = PROVIDERS[args.provider].apiKeyEnv;
  log(`✓ Proyecto ${project.kind}: creé ${WORKFLOW_PATH}`);
  log(`  Tests: ${args.test ?? project.testCommand}`);
  if (project.alsoFound.length > 0) {
    log(`  También encontré: ${project.alsoFound.join(", ")}. Si querés otro comando de tests, usá --test.`);
  }
  log("");
  log("Faltan dos pasos:");
  log(`  1. En GitHub: Settings → Secrets and variables → Actions → New repository secret → ${secret}`);
  log(`  2. git add ${WORKFLOW_PATH.split(path.sep).join("/")}, commit y abrí un PR: el agente comenta ahí.`);
  return 0;
}
