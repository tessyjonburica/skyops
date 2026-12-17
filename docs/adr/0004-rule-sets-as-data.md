# 4. Crew rules are data, the engine is a pure package

**Status:** accepted

**Context.** Duty and rest limits differ by regulator and change over time. The engine is the most interview-worthy code in the project.

**Decision.** Limits live in versioned rule sets (JSON in `crew_rule_sets`, typed by `@skyops/legality`). The engine in `packages/legality` is framework-free TypeScript with no I/O, and explains every breach in plain words.

**Consequences.** Easy to test exhaustively and to add an EASA or NCAA set. The default FAA Part 117 set is a labelled simplification.
