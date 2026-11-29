# Model credibility

A vendor's model of its own robot may be optimistic, and an insurer is asked to rely on it. This
document records how the project will establish and report how far a model's results can be
trusted, following NASA-STD-7009B and the other precedents in
[design question 4](design-questions.md#4-trust-and-model-credibility).

**Status.** Stages 1 and 2 of 4 are done. The standard has been read, and its definitions are
recorded as data in [`src/credibility/nasa-std-7009b.json`](../src/credibility/nasa-std-7009b.json).
Robot models can have a dossier carrying their capability assessment ([below](#the-dossier)). Stages 3
and 4 (context-of-use thresholds and disclosure; spot checks) are to come.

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

## What it means for robot insurance

**Criticality is high.** The decisions concern injury to people: consequence IV (severe injury) or V
(permanent disability or death). And for robots with little claims history, the model's influence is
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

## Also from the standard

- Results used outside a model's permissible uses should be **placarded**: clearly marked as such.
- The versions of results, and of what produced them, are recorded. The project already records
  package and controller versions (question 6).
