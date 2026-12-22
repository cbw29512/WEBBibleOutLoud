# Penny execution queue — story-led web MVP

Owner direction: prioritize web app, Genesis 1 first, greatest stories in canonical order, free playable samples of educationally justified formats. No KDP or live commerce. This queue is a planning document, not permission to bypass local task admission. The repository-root AGENTS.md is the mandatory execution contract; read it at every new task admission. A task cannot be admitted unless its dependencies, acceptance criteria, scope, revision and time budget are explicit.

States: queued -> ready (dependencies and workspace validated, approved local admission) -> running -> review -> accepted or blocked. Independent QC and owner release remain gates. Record commit, tests, scope, blocker and next ready task. One bounded task at a time per local worker. Suggested runtime 20–45 minutes per task, split further if necessary; use existing scheduler limits, no unbounded retry. After failure park and select independent approved work. Do not change permissions or scheduler security to force completion.

| ID | Depends on | Deliverable / acceptance |
|---|---|---|
| P01 | none | Pin exact WEB edition and Genesis 1 source/hash; reconcile crossword edition; source validation test |
| P02 | P01 | Genesis 1 learning-objective map and coverage matrix; versioned activity and progress schemas; ten distinct source-grounded Genesis 1 quiz records; validators and evidence; independent QC pending |
| P03 | P02 | Pure selection evaluator and tests; correct/incorrect/empty/retry cases; true/false reuse |
| P04 | P03 | Responsive local /learn/ prototype with playable G01 and G02; mobile and keyboard tests |
| P05 | P04 | Local progress, reset, corruption recovery and review tests |
| P06 | P05 | Cloze and flashcard samples G03/G04/G11/G15/G17; one format per bounded task |
| P07 | P05 | Match and memory G05/G06; tap and keyboard |
| P08 | P05 | Sequence G10/G12/G16; button-based reorder |
| P09 | P05 | Selection variants G07/G08/G09/G14/G19/G32; choose suitable source story; one task each |
| P10 | P05 | Classification G13/G18; explicit unique criteria |
| P11 | P05 | Grid engine G22/G24/G25/G31; one sample each; clue/tap alternatives |
| P12 | P11 | Full crossword G23 after obtaining structured verified source; preserve crossword project |
| P13 | P05 | Deduction G26/G27/G30; solver validation |
| P14 | P05 | Media G20/G21/G28/G29; approved assets and alternatives |
| P15 | P04 | Arcade catalog, canonical story navigation, existing video links, daily challenge; expose only accepted samples |
| P16 | P06–P15 | Review disposition of all 32 candidate formats; verify accepted samples playable and aligned to learning objectives; independent source and educational QC, layout/accessibility/browser/performance/regression tests; owner release review |

Parallel planning is allowed; execution is governed by the existing local scheduler and resource limits. No requirement to idle at night, but no repeated blocked task loops. Use bounded sub-tasks for multi-format rows and prioritize repairing regression failures before new code. Do not count mockups as completed games. Before each format task, apply LEARNING_STANDARD.md: if the mechanic does not meaningfully teach an approved objective, document why and defer rather than generate filler.

## Story roadmap
Genesis 1 (Creation) first, Genesis 2 (Garden), Genesis 3 (Fall), Genesis 4 (Cain and Abel), Genesis 6–9 (Flood), Genesis 11 (Babel), then Abraham, Jacob, Joseph, Exodus and subsequent canonical stories. Proposed boundaries subject to editorial and source checks. Existing data/videos.json Genesis 1–3 video https://youtu.be/P4Pv-9XiHW4 is available; link without inventing timestamps. Use later stories for samples where needed, but no unverified or premature public release.

Initial assignment: P01 only. Before starting, verify authorized workspace read/write capability with one scoped probe; do not audit unrelated paths. If denied, report once and stop. Next eligible P02 after source pinning. Do not generate questions from model memory.
