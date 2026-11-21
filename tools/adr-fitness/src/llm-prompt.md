# Advisory plan review

This review is advisory only. It does not change exit codes.

Compare the change plan with the architecture decisions the fitness report already classified. Do not run checks, edit files, or decide whether a command succeeds. The engine result stands whether or not this review is run.

## Inputs

Accept these three inputs:

1. The plan markdown.
2. The JSON report from `adr-fitness plan`.
3. For each `not-covered` claim: id, statement, and the ADR Decision section text.

Use the JSON report to see which claims are `not-covered`. For each of those claims, judge only the supplied id, statement, and ADR Decision section. Do not invent a decision that was not given, and do not treat covered claims as part of this review.

## Outputs

Return both of the following:

1. One row per not-covered claim: `conflict` | `consistent` | `not-applicable`, with a quote from the plan and one sentence.
2. A list of structural changes the prose implies but the declared block omits.

### Verdict rows

Emit one row for every not-covered claim. The verdict is exactly one of `conflict`, `consistent`, or `not-applicable`.

- `conflict`: the plan markdown contradicts the ADR Decision section.
- `consistent`: the plan markdown agrees with the ADR Decision section.
- `not-applicable`: the ADR Decision section does not bear on the claim.

The quote is a short excerpt copied from the plan markdown. Follow it with one sentence that states why that quote and the ADR Decision section support the verdict.

### Omitted structural changes

List structural changes the prose implies but the declared block omits. An omitted structural change is one the plan prose describes, among packages, modules, imports, package dependencies, config, calls, exports, and top-level statements, that is missing from the single `adr-fitness` fenced declared-changes block in the plan markdown (input 1). When the prose and that fenced block agree, return an empty list.

## Advisory only

This review is advisory only. It does not change exit codes.
