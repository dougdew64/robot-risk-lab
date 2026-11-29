// The controllers available to the page, by name (the `controller` of a robot
// in CATALOG, in src/study.js). Each is a manifest plus a compiled WebAssembly
// module; `?url` makes Vite copy the .wasm into the built site and give its
// address, so the worker can fetch it.

import type { ControllerManifest } from "../cosim.js";
import exampleTwoLayerManifest from "./ExampleTwoLayer/controller.json";
import exampleTwoLayerWasm from "./ExampleTwoLayer/controller.wasm?url";

export const CONTROLLERS: Record<string, { manifest: ControllerManifest; wasmUrl: string }> = {
  ExampleTwoLayer: { manifest: exampleTwoLayerManifest as ControllerManifest, wasmUrl: exampleTwoLayerWasm },
};
