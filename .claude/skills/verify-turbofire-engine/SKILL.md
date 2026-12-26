---
name: verify-turbofire-engine
description: Prove the call-tree engine of Turbofire (extension/engine.h) with CBMC. Use when a change touches engine.h, or how turbofire.c calls tf_tree_enter, tf_tree_leave, tf_tree_switch or tf_tree_start.
---

# Verify the Turbofire engine

`make prove` runs in about a minute (CBMC 6.11, `brew install cbmc`). It runs on the shipped `extension/engine.h`, not on a model of it.

## What is proved

1. **Nothing is lost or counted twice.** Each event adds exactly the time, memory and peak elapsed since the previous event to exactly one node, the one that was running. So self times add up to the total, for a run of any length. Harm if broken: a report blames the wrong function.
2. **The tree is the calls that happened.** Counts equal calls minus the dropped ones, each node has its real caller, one node per caller and function, a dropped call never closes its caller, the limit is respected. Harm if broken: wrong call counts.

| Check | File | Scope |
|---|---|---|
| `enter-charges-one-node` | `verification/step.c` | one call from any tree of up to 3 nodes |
| `leave-…`, `switch-charges-one-node` | `verification/step.c` | one event from any tree of up to 4 nodes |
| `tree-matches-calls` | `verification/engine.c` | every sequence of 4 events, 2 fibers, 2 functions, any limit |

Out-of-bounds access and signed overflow are checked in all of them.

## What is not proved

- Assumed: the clock and the peak never go back, memory stays under 128 TiB, and sibling links go forward in the arbitrary trees of `step.c`.
- Growing the buffers with `realloc` (the proofs use fixed pools), and trees or sequences beyond the bounds.
- `turbofire.c`: PHP hooks, function identity, fiber lookup, JSON. `make accuracy` and `make test-extension` test those.

## Reading a result

- `PROVED` and `CAUGHT` are good. The script fails unless every check reports.
- `FAILED` prints the broken assertion. Get the steps with `cbmc verification/step.c --unwind 6 -DEVENT=0 -DNODES=3 --trace --stop-on-fail` (0 enter, 1 leave, 2 switch).
- `MISSED`: a deliberately broken engine passed, so the property lost its teeth. Fix the harness.
- `STALE`: the line a broken variant replaces has changed. Update it in `verification/prove.sh`.
- Before you blame the engine, check that the values of the counterexample are possible in PHP. A failure with possible values is a bug: report it, never weaken the assertion.

## Coverage

Covers all of `extension/engine.h`. Last confirmed in step with the code: the commit that last changed this line (`git log -1 -G'Last confirmed' -- .claude/skills/verify-turbofire-engine/SKILL.md`), 2026-12-26. Change the date only after checking that the harness still describes the code.
