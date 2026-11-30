// The study plans available to the page, and the insurer's, vendor's and
// operator's files they refer to (including the insurer's contexts of use). Vite gathers every JSON file in this folder
// at build time; a plan names its three files by path, relative to here.

import type { InsurerFile, OperatorFile, StudyPlan, VendorFile } from "../sweep.ts";
import type { ContextsFile } from "../credibility.ts";

const FILES = import.meta.glob<unknown>("./**/*.json", { import: "default", eager: true });

/** Every plan: the JSON files at the top of this folder. */
export const PLANS: StudyPlan[] = Object.entries(FILES)
  .filter(([path]) => path.split("/").length === 2)
  .map(([, plan]) => plan as StudyPlan)
  .sort((a, b) => a.name.localeCompare(b.name));

/** A plan with its three files, ready for expandPlan. */
export function planFiles(name: string) {
  const plan = PLANS.find((p) => p.name === name);
  if (!plan) throw new Error(`no study plan named ${name}`);
  const file = (path: string) => {
    const found = FILES[`./${path}`];
    if (!found) throw new Error(`the plan ${name} refers to ${path}, which doesn't exist`);
    return found;
  };
  return {
    plan,
    insurer: file(plan.insurer) as InsurerFile,
    vendor: file(plan.vendor) as VendorFile,
    operator: file(plan.operator) as OperatorFile,
    contexts: plan.contexts ? (file(plan.contexts) as ContextsFile) : null,
  };
}
