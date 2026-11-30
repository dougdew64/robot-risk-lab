// The controllers available to the page, by name (the `controller` of a robot
// in the catalog, named by its annotation __RiskLab(controller = ...)). Each is a model description (in the structure
// of FMI 3.0's modelDescription.xml) plus a compiled WebAssembly module with
// FMI 3.0's co-simulation functions; `?url` makes Vite copy the .wasm into the
// built site and give its address, so the worker can fetch it.

import type { ControllerManifest } from "../cosim.ts";
import exampleTwoLayerManifest from "./ExampleTwoLayer/modelDescription.json";
import exampleTwoLayerWasm from "./ExampleTwoLayer/controller.wasm?url";

export const CONTROLLERS: Record<string, { manifest: ControllerManifest; wasmUrl: string }> = {
  ExampleTwoLayer: { manifest: exampleTwoLayerManifest as ControllerManifest, wasmUrl: exampleTwoLayerWasm },
};
