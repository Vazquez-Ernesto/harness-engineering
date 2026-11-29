import { describe, expect, it } from "vitest";
import { autoProviderNotice, configuredProviders, createModelClient, resolveProvider } from "../src/model/providers.js";
import { dotEnvProblems, loadConfig } from "../src/config.js";

describe("selección de proveedor", () => {
  it("usa HARNESS_PROVIDER si está definido", () => {
    expect(resolveProvider({ HARNESS_PROVIDER: "gemini" })).toBe("gemini");
  });

  it("acepta el proveedor en mayúsculas o con espacios", () => {
    expect(resolveProvider({ HARNESS_PROVIDER: "OLLAMA" })).toBe("ollama");
    expect(resolveProvider({ HARNESS_PROVIDER: " Gemini " })).toBe("gemini");
  });

  it("avisa si eligió el proveedor solo habiendo varios con clave", () => {
    expect(autoProviderNotice({ GEMINI_API_KEY: "x", OLLAMA_API_KEY: "y" })).toMatch(/uso gemini.*HARNESS_PROVIDER=ollama/);
    expect(autoProviderNotice({ GEMINI_API_KEY: "x", OLLAMA_API_KEY: "y", HARNESS_PROVIDER: "ollama" })).toBeNull();
    expect(autoProviderNotice({ OLLAMA_API_KEY: "y" })).toBeNull();
  });

  it("rechaza un proveedor desconocido", () => {
    expect(() => resolveProvider({ HARNESS_PROVIDER: "skynet" })).toThrow(/inválido/);
  });

  it("sin HARNESS_PROVIDER elige el primero que tenga clave", () => {
    expect(resolveProvider({ OPENROUTER_API_KEY: "x", OLLAMA_API_KEY: "y" })).toBe("openrouter");
  });

  it("Ollama local cuenta como configurado con solo OLLAMA_BASE_URL", () => {
    expect(configuredProviders({ OLLAMA_BASE_URL: "http://localhost:11434/v1" })).toEqual(["ollama"]);
  });

  it("el modelo por defecto depende del proveedor y HARNESS_MODEL lo sobrescribe", () => {
    expect(loadConfig({ GEMINI_API_KEY: "x" })).toMatchObject({ provider: "gemini", model: "gemini-4-hydrogen" });
    expect(loadConfig({ GEMINI_API_KEY: "x", HARNESS_MODEL: "otro" }).model).toBe("otro");
  });

  it("falla con un mensaje claro si falta la clave", () => {
    expect(() =>
      createModelClient({ provider: "gemini", model: "m", maxTokens: 1, effort: "high" }, {}),
    ).toThrow(/Falta GEMINI_API_KEY/);
  });
});

describe("configuración", () => {
  it("HARNESS_REASONING_EFFORT se valida y se normaliza", () => {
    expect(loadConfig({ OLLAMA_BASE_URL: "u" }).reasoningEffort).toBeNull();
    expect(loadConfig({ OLLAMA_BASE_URL: "u", HARNESS_REASONING_EFFORT: "None" }).reasoningEffort).toBe("none");
    expect(() => loadConfig({ OLLAMA_BASE_URL: "u", HARNESS_REASONING_EFFORT: "nada" })).toThrow(/HARNESS_REASONING_EFFORT inválido/);
  });

  it("detecta variables duplicadas y líneas mal formadas en el .env", () => {
    const env = "\uFEFF# comentario\r\nOPENROUTER_API_KEY=a\n\nHARNESS_PROVIDER=ollama\nOPENROUTER_API_KEY=b\nesto no es nada\n";
    expect(dotEnvProblems(env)).toEqual([
      "OPENROUTER_API_KEY aparece dos veces (líneas 2 y 5); deja solo una para no confundirte",
      "línea 6: no tiene la forma NOMBRE=valor, se ignora",
    ]);
    expect(dotEnvProblems("A=1\n# A=2\nB=\n")).toEqual([]);
  });
});
