// Reading the model library and the controllers from disk, in Node. The
// browser gathers the same files with Vite (src/library.ts).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import type { ControllerExports, ControllerManifest } from "../src/cosim.ts";
import type { Dossier, Standard } from "../src/credibility.ts";
import type { Library } from "../src/study.ts";

const root = fileURLToPath(new URL("../src/", import.meta.url));

/**
 * The model library: every .mo file and package.order file inside a package
 * folder of src/models (a folder with a package.mo), keyed by its path
 * relative to src/models.
 * Files directly in src/models, such as EmergencyStop.mo, aren't packages and
 * aren't part of the library.
 */
export function readLibrary(): Library {
  const models = join(root, "models");
  const library: Library = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if ((name.endsWith(".mo") || name === "package.order") && dir !== models) {
        library[relative(models, path)] = readFileSync(path, "utf8");
      }
    }
  };
  walk(models);
  return library;
}

/** A controller's model description and compiled module, from src/controllers/<name>. */
export async function readController(name: string): Promise<{ manifest: ControllerManifest; controller: ControllerExports }> {
  const dir = join(root, "controllers", name);
  const manifest = JSON.parse(readFileSync(join(dir, "modelDescription.json"), "utf8"));
  const { instance } = await WebAssembly.instantiate(readFileSync(join(dir, "controller.wasm")));
  // WebAssembly doesn't describe what a module exports, so TypeScript is told.
  return { manifest, controller: instance.exports as unknown as ControllerExports };
}

/**
 * Every model dossier: the JSON files in a package's Resources/Dossiers folder
 * (see src/credibility.ts).
 */
export function readDossiers(): Dossier[] {
  const models = join(root, "models");
  const dossiers: Dossier[] = [];
  for (const pkg of readdirSync(models)) {
    const dir = join(models, pkg, "Resources", "Dossiers");
    let names: string[] = [];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names.filter((n) => n.endsWith(".json"))) dossiers.push(JSON.parse(readFileSync(join(dir, name), "utf8")));
  }
  return dossiers;
}

/** NASA-STD-7009B's credibility factors and criticality matrix. */
export function readStandard(): Standard {
  return JSON.parse(readFileSync(join(root, "credibility", "nasa-std-7009b.json"), "utf8"));
}
