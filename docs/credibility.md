# Model credibility

A vendor's model of its own autonomous robot may be optimistic, and with little claims history to
check it against, an insurer is asked to rely on it. This
document records how the project will establish and report how far a model's results can be
trusted, following NASA-STD-7009B and the other precedents in
[design question 4](design-questions.md#4-trust-and-model-credibility).

**Status.** All four stages are done. The standard has been read, and its definitions are
recorded as data in [`src/credibility/nasa-std-7009b.json`](../src/credibility/nasa-std-7009b.json).
Robot models can have a dossier carrying their capability assessment ([below](#the-dossier)). Study
plans name a context of use and carry a results assessment, and their results come with a credibility
report ([below](#context-of-use-and-the-credibility-report)). Models can be spot-checked against
physical tests ([below](#spot-checks)), demonstrated with synthetic test data.

## What NASA-STD-7009B says

[NASA-STD-7009B](https://standards.nasa.gov/sites/default/files/standards/NASA/B/1/NASA-STD-7009B-Final-3-5-2024.pdf),
NASA's Standard for Models and Simulations (approved March 2024), assesses credibility in **two
separate assessments**. Earlier versions combined everything into one eight-factor scale; version B
split it, because some efforts only develop a model and others only use one.

**The M&S capability assessment** covers the model itself, and is done by the time the model is
released. Five factors:

| Factor | The question |
|---|---|
| Data Pedigree | Is the pedigree (and quality) of the data used to develop the model adequate? |
| Verification | Was the model implemented correctly, per its requirements? |
| Validation | Did its results compare favorably with reference data, and how close is that reference to the real system? |
| Development Technical Review | Was the model reviewed, how formally, and how independently? |
| Development Process/Product Management | How well managed were its development processes and products? |

**The M&S results assessment** covers one particular use of the model, and is done when its results
are obtained. Six factors:

| Factor | The question |
|---|---|
| Use Assessment | How well does this use match the model's permissible uses, and how similar is it to previous successful uses? |
| Input Pedigree | Is the pedigree (and quality) of the data used to set up and run the model adequate? |
| Uncertainty Characterization | Is the uncertainty in these results characterized, and are its sources propagated to them? |
| Results Robustness | How thoroughly are the results' sensitivities known? |
| Use/Analysis Technical Review | Were the use and results reviewed, how formally, and how independently? |
| Use Process/Product Management | How well managed were the use processes and products? |

Each factor is assessed at a **level from 0 ("insufficient evidence") to 4 ("gold standard")**,
with a written definition for every level. Three rules matter:

- **A level is all or nothing.** Where a level lists several conditions, all must be met; there is
  no partial credit.
- **Factors are not combined.** They are largely independent, so the standard says to avoid
  combining or comparing them. There is no single "credibility score", and this project won't
  invent one.
- **The standard doesn't say what levels are required.** Those relying on the results set
  *thresholds*, and the achieved levels are reported against them, gaps included. NASA suggests bar
  charts or radar ("spider") plots showing each factor's level beside its threshold.

**Criticality** guides the thresholds. It combines the **consequence** of a wrong decision (I,
negligible, to V, catastrophic; for people, V means permanent disability or death) with the model's
**influence** on the decision (1, negligible, to 5, controlling: the model is the only
information). A matrix colours each combination green, yellow or red. Red cases are clear candidates
for following the standard completely. This is the same idea as ASME V&V 40's *model risk*.

## What it means for insuring autonomous robots

**Criticality is high.** The decisions concern injury to people: consequence IV (severe injury) or V
(permanent disability or death). And for autonomous robots, with little claims history, the model's influence is
high: 4 (significant) or 5 (controlling). On NASA's matrix, pricing a policy from these models is
squarely **red**. A quick screening use, where the model's results are checked against other
information before anything is decided, has lower influence, and may fall in yellow.

**The two assessments map onto two owners**, matching question 3's split:

| Assessment | Covers | Done by | Where it will live |
|---|---|---|---|
| Capability (5 factors) | The robot model | The robot vendor, with evidence; then independent review | The model's **dossier** (stage 2), next to the vendor's specifications |
| Results (6 factors) | One study of the model | Whoever runs the study, usually the insurer | Each study's results (stage 3) |

UL 4600's self-assessment followed by independent assessment fits the review factors directly: a
favorable *internal* review reaches level 1 or 2, an *independent* one level 3 or 4.

**Some results factors connect to what the project already does**, as evidence an assessor can
cite. They are aids to assessment, not automatic levels:

- **Use Assessment:** whether a study's parameter ranges lie within the ranges the model was
  validated over (from the dossier): the robot's operational design domain.
- **Uncertainty Characterization:** a single run characterizes nothing; a stochastic study plan
  propagates the declared uncertainties of the insurer, vendor and operator to the outcomes.
- **Results Robustness:** a grid study plan quantifies how outcomes depend on the varied parameters.

**Spot checks** (stage 4, after Euro NCAP) produce evidence for the capability assessment's
**Validation** factor: each passed comparison of a prediction with a physical test is a validation
point. A failure means the vendor revises the model.

**Thresholds belong to the user of the results**, as the standard says. In this project they will
be set for each *context of use* (such as screening or pricing) in a file the insurer owns, in the
spirit of question 3. Any thresholds the project ships as examples will be marked as examples.

## The dossier

A robot vendor supplies a **dossier** with each robot model, after Euro NCAP's virtual-testing
dossier and UL 4600's safety case: claims, backed by evidence. It is a JSON file in the Modelica
package's `Resources` folder (the Modelica convention for files that aren't Modelica), so it
travels with the package: for example
[`src/models/ExampleRobots/Resources/Dossiers/TwoLayerAMR.json`](../src/models/ExampleRobots/Resources/Dossiers/TwoLayerAMR.json).

| Part | What it says |
|---|---|
| `model`, `modelVersion` | Which model, and which version of its package, it describes |
| `software` | The robot software whose behaviour the model represents. For a robot driven by a compiled controller, the controller's version |
| `intendedUse`, `assumptions`, `limitations` | What the model is for, and where it stops being trustworthy |
| `domain.verified`, `domain.validated` | Parameter ranges covered by verification evidence, and ranges compared with measurements on the real robot. Results assessments will use them to judge whether a study is within the model's domain |
| `evidence` | Each piece of evidence: tests, comparisons with physical tests, reviews, process records |
| `capabilityAssessment` | NASA-STD-7009B's five capability factors, each with a level from 0 to 4, the evidence it cites, and a rationale; who assessed it, and whether independently |

[`src/credibility.js`](../src/credibility.js) checks every dossier
([`tests/credibility.test.mjs`](../tests/credibility.test.mjs)):

- it describes a robot in the library, at its current package version, and, for a robot driven by a
  controller, the controller's current version, so an update to either can't silently leave an old
  assessment in place;
- every capability factor has a whole-number level from 0 to 4, and nothing else is assessed;
- a level above 0 cites evidence, and the evidence exists;
- Development Technical Review at level 3 or 4 cites an independent review, as the standard's
  definitions require.

A robot without a dossier has no capability assessment: every factor is at level 0, insufficient
evidence.

**The example dossier** is for `ExampleRobots.TwoLayerAMR`. It is honest about an example model with
no real robot behind it:

| Factor | Level | Why |
|---|---|---|
| Data Pedigree | 0 | The parameter values are illustrative, not traceable to any robot |
| Verification | 2 | Documented, automated tests check every component and coupling against hand calculations |
| Validation | 1 | The intended use and conceptual model are stated; there's no real robot to compare with |
| Development Technical Review | 0 | Not peer reviewed |
| Development Process/Product Management | 1 | Version control and continuous testing, but an informal process |

Levels this low are correct for an example. A real robot's dossier would raise Data Pedigree and
Validation with measurements on the robot, and Development Technical Review with independent review.

## Context of use and the credibility report

**Contexts of use belong to the insurer.** A file in the insurer's folder,
[`src/plans/insurer/ExampleInsurer.contexts.json`](../src/plans/insurer/ExampleInsurer.contexts.json),
defines each context: its decision consequence and model influence (and so its criticality on NASA's
matrix) and a threshold for each of the eleven factors. The two example contexts:

| Context | Consequence | Influence | Criticality |
|---|---|---|---|
| Screening: a first look, checked against other information | IV (severe injury) | 2 (minor) | yellow |
| Pricing: results set the terms of an insurance product | V (permanent disability or death) | 5 (controlling) | red |

**Their thresholds are examples, not recommendations,** and the file says so: NASA-STD-7009B sets
no required levels.

**A study plan names its context and carries a results assessment:** the six results factors, each
with a level and rationale, stated by whoever runs the study (see
[`src/plans/ExampleStudy.grid.json`](../src/plans/ExampleStudy.grid.json)).

**Claims are checked against the study itself** (`checkResultsAssessment` in
[`src/credibility.js`](../src/credibility.js)), following the standard's definitions:

- Use Assessment 3 needs every robot parameter the plan sets within the dossier's *verified* ranges,
  and 4 within its *validated* ranges;
- Uncertainty Characterization 2 needs a plan that varies a parameter, and 3 or more a stochastic
  plan, which propagates the declared uncertainties to the results;
- Results Robustness 2 or more needs a plan that varies a parameter, so sensitivities are quantified.

**Every study plan's results come with a credibility report** (`credibilityReport`), on the demo page
and from `npm run sweep`:

- the context of use and its criticality;
- each factor's level against its threshold, five capability factors from the dossier and six
  results factors from the plan, shown separately and never combined, with gaps marked;
- problems, such as a robot with no dossier or a claim the study contradicts;
- **placards** for results outside the model's validated domain, or outside its verified domain
  too, naming the parameters;
- **disclosure** of what the results rely on: the vendor's model (its version and software version)
  and claims, whether each assessment was self-assessed or independent, and any example or placeholder
  material.

A single run on the page has no context of use. It shows the robot's capability levels from its
dossier (or that it has none) and what the result relies on.

**The example plans' reports** are honest about example material. The grid plan, for screening
(yellow), falls short on three factors: Data Pedigree, Development Technical Review and Use/Analysis
Technical Review. The random plan, for pricing (red), falls short on all eleven, and goes outside the
model's verified ranges: it varies the safety layer's response time and payloads below 600 kg. That
is the right answer for a model with no real robot behind it.

## Spot checks

After Euro NCAP's verification of manufacturers' virtual testing: the vendor predicts every run of a
study plan, runs chosen at random **after** the predictions are submitted are tested physically, and
the measurements are compared with the predictions within stated tolerances.

**The protocol belongs to the insurer.**
[`src/plans/insurer/ExampleInsurer.spotchecks.json`](../src/plans/insurer/ExampleInsurer.spotchecks.json)
says which quantities are compared, each with a tolerance (stopping distance and closest approach
within 0.1 m, stopping time within 0.1 s, contact speed within 0.15 m/s, the outcome category
exactly), how many runs are checked (5), and a **commitment** to the secret seed that will select
them: the seed's SHA-256 hash. Publishing the hash fixes the seed without revealing it, so the
insurer can't change it after seeing the predictions, and the vendor can't know in advance which
predictions will be checked. This is design question 5c's private sample.

**The workflow** (`npm run spotcheck`, [`scripts/spotcheck.mjs`](../scripts/spotcheck.mjs), with the
logic in [`src/spotcheck.js`](../src/spotcheck.js)):

| Step | Who | Command |
|---|---|---|
| 1. Predict every run, with the model and software versions used | vendor | `npm run spotcheck -- predict <plan> --out predictions.json` |
| 2. Reveal the seed (checked against the commitment) and select the runs | insurer | `npm run spotcheck -- select predictions.json --protocol <protocol> --seed <seed> --out selection.json` |
| 3. Test the selected runs on the real robot | test lab | here: `npm run spotcheck -- synthesize selection.json --truth <json> --noise <n> --out physical.json` |
| 4. Compare, and produce the dossier's evidence | insurer | `npm run spotcheck -- compare predictions.json physical.json --protocol <protocol> --out comparison.json` |

The comparison refuses predictions made by other model versions than the library's. Its result is an
evidence item, of kind `validation-test`, with a validation point for each run tested, to add to the
model's dossier.

**Two dossier rules follow** (`checkDossier`):

- **Validation at level 2 or above needs a passed spot check against real tests.** Synthetic test
  data never counts.
- **A failed spot check means the model must be revised:** the dossier reports it as a problem until
  it is.

**The example** is in [`src/plans/spotchecks/ExampleStudy.grid/`](../src/plans/spotchecks/ExampleStudy.grid/).
The protocol's seed is published here so anyone can repeat it: `example-seed-published-for-the-demo`.
In real use it stays secret until the predictions are in. It selects runs 7, 23, 26, 52 and 53 of the
grid plan. The **synthetic** "physical" results come from simulating a hypothetical real robot whose
braking is 3% weaker and whose safety layer reacts 10 ms more slowly than the vendor claims, with
measurement noise. All five pass. The result is recorded in the example dossier as synthetic evidence,
and its validation level stays at 1.

**What a failure looks like.** Against a "real" robot braking 20% weaker than claimed, three of the
five runs fail. In one, a stop predicted to avoid the person becomes a contact. The other two, where
the person steps out 2.5 m ahead, still pass: navigation stops the robot gently there, the safety
layer's braking never comes into play, and its weakness doesn't show. **Which runs are checked
matters**, which is why the selection must be random and unpredictable, and why a protocol should
make sure the runs it can select exercise what matters.

## Also from the standard

- Results used outside a model's permissible uses should be **placarded**: clearly marked as such.
- The versions of results, and of what produced them, are recorded. The project already records
  package and controller versions (question 6).
