import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACTION_REF, WORKFLOW_PATH, detectProject, parseInitArgs, renderWorkflow, runInitCli } from "../src/init/init.js";
import { makeWorkspace } from "./helpers/workspace.js";

describe("harness init: detección del proyecto", () => {
  it("Maven: mvn test y Java con caché de Maven", async () => {
    const dir = await makeWorkspace({ "pom.xml": "<project/>" });
    const p = detectProject(dir)!;
    expect(p).toMatchObject({ kind: "maven", testCommand: "mvn -B -q test", alsoFound: [] });
    expect(p.setupSteps.join("\n")).toContain("cache: maven");
  });

  it("Gradle con wrapper: bash gradlew (anda aunque gradlew no tenga permiso de ejecución)", async () => {
    const dir = await makeWorkspace({ "build.gradle": "", gradlew: "#!/bin/sh" });
    expect(detectProject(dir)).toMatchObject({ kind: "gradle", testCommand: "bash gradlew test --no-daemon" });
  });

  it("Gradle Kotlin sin wrapper: gradle test", async () => {
    const dir = await makeWorkspace({ "build.gradle.kts": "" });
    expect(detectProject(dir)).toMatchObject({ kind: "gradle", testCommand: "gradle test --no-daemon" });
  });

  it("Node: npm ci si hay lockfile, npm install si no", async () => {
    const conLock = await makeWorkspace({ "package.json": "{}", "package-lock.json": "{}" });
    const sinLock = await makeWorkspace({ "package.json": "{}" });
    expect(detectProject(conLock)!.setupSteps).toEqual(["      - run: npm ci"]);
    expect(detectProject(sinLock)!.setupSteps).toEqual(["      - run: npm install"]);
  });

  it("Java con un package.json: elige Java y avisa del resto", async () => {
    const dir = await makeWorkspace({ "pom.xml": "<project/>", "package.json": "{}" });
    expect(detectProject(dir)).toMatchObject({ kind: "maven", alsoFound: ["node"] });
  });

  it("carpeta sin proyecto: null", async () => {
    expect(detectProject(await makeWorkspace({ "README.md": "hola" }))).toBeNull();
  });
});

describe("harness init: workflow generado", () => {
  it("usa la Action @v1, el secret del proveedor y el comando de tests", async () => {
    const yml = renderWorkflow(detectProject(await makeWorkspace({ "pom.xml": "" }))!, "gemini");
    expect(yml).toContain(`uses: ${ACTION_REF}`);
    expect(yml).toContain("api-key: ${{ secrets.GEMINI_API_KEY }}");
    expect(yml).toContain('test-command: "mvn -B -q test"');
    expect(yml).toContain("pull-requests: write");
    expect(yml).not.toContain("pull_request_target"); // le daría secretos al código de un fork
  });

  it("--test reemplaza el comando, con comillas escapadas", async () => {
    const yml = renderWorkflow(detectProject(await makeWorkspace({ "package.json": "{}" }))!, "ollama", 'npm test -- --grep "login"');
    expect(yml).toContain('test-command: "npm test -- --grep \\"login\\""');
    expect(yml).toContain("secrets.OLLAMA_API_KEY");
  });

  it("escribe el archivo, explica los pasos que faltan y no pisa uno existente sin --force", async () => {
    const dir = await makeWorkspace({ "package.json": "{}" });
    const lines: string[] = [];
    expect(runInitCli(["--cwd", dir], (l) => lines.push(l))).toBe(0);
    expect(fs.readFileSync(path.join(dir, WORKFLOW_PATH), "utf8")).toContain(ACTION_REF);
    expect(lines.join("\n")).toContain("GEMINI_API_KEY");

    expect(runInitCli(["--cwd", dir], () => {})).toBe(1);
    expect(runInitCli(["--cwd", dir, "--force", "--provider", "OpenRouter"], () => {})).toBe(0);
    expect(fs.readFileSync(path.join(dir, WORKFLOW_PATH), "utf8")).toContain("secrets.OPENROUTER_API_KEY");
  });

  it("sin proyecto reconocible devuelve 1 y dice qué buscó", async () => {
    const lines: string[] = [];
    expect(runInitCli(["--cwd", await makeWorkspace()], (l) => lines.push(l))).toBe(1);
    expect(lines[0]).toMatch(/pom\.xml, build\.gradle ni package\.json/);
  });

  it("valida los argumentos", () => {
    expect(() => parseInitArgs(["--provider", "skynet"])).toThrow(/Proveedor desconocido/);
    expect(() => parseInitArgs(["--yolo"])).toThrow(/desconocido/);
    expect(() => parseInitArgs(["--test"])).toThrow(/Falta el valor/);
  });
});
