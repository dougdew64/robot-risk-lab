// The model library, gathered by Vite at build time: every .mo file and
// package.order file inside a package folder of src/models (Modelica's standard layout), keyed by its path
// relative to src/models, as registerLibrary and discoverCatalog expect.
// Files directly in src/models, such as EmergencyStop.mo, aren't packages and
// aren't included. Node reads the same files from disk (scripts/library.mjs).

import { discoverCatalog } from "./study.js";

const FILES = import.meta.glob<string>(["./models/*/**/*.mo", "./models/*/**/package.order"], {
  query: "?raw",
  import: "default",
  eager: true,
});

export const LIBRARY: Record<string, string> = Object.fromEntries(
  Object.entries(FILES).map(([path, text]) => [path.replace(/^\.\/models\//, ""), text]),
);

/** The robots and scenarios in the library, discovered from the models. */
export const CATALOG = discoverCatalog(LIBRARY);

/** Every model dossier: the JSON files in a package's Resources/Dossiers folder (see src/credibility.js). */
export const DOSSIERS = Object.values(
  import.meta.glob<unknown>("./models/*/Resources/Dossiers/*.json", { import: "default", eager: true }),
);
