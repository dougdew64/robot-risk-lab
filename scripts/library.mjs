// Reading the model library and the controllers from disk, in Node. The
// browser gathers the same files with Vite (src/library.ts).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../src/", import.meta.url));

/**
 * The model library: every .mo file and package.order file inside a package
 * folder of src/models (a folder with a package.mo), keyed by its path
 * relative to src/models.
 * Files directly in src/models, such as EmergencyStop.mo, aren't packages and
 * aren't part of the library.
 *
 * @returns {Record<string, string>}
 */
export function readLibrary() {
  const models = join(root, "models");
  /** @type {Record<string, string>} */
  const library = {};
  const walk = (dir) => {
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
export async function readController(name) {
  const dir = join(root, "controllers", name);
  const manifest = JSON.parse(readFileSync(join(dir, "modelDescription.json"), "utf8"));
  const { instance } = await WebAssembly.instantiate(readFileSync(join(dir, "controller.wasm")));
  return { manifest, controller: instance.exports };
}
