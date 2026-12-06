# Risk calculation

Status: implemented for [#360](https://github.com/thi-taramisu/taramisu/issues/360). Technical details (API, locking,
tests) are in the [risk API](../dev-workflow/risk-api.md#risk-calculation).

## TL;DR

- The backend **calculates every risk value**; nobody types them in, and the API rejects writes to them.
- A threat scenario gets **one risk value per rated impact** of its linked damage scenarios, from its **most feasible
  attack path** and the **risk matrix** of ISO/SAE 21434 15.8.
- Risk values **update immediately** when a rating or a link they depend on changes.
- A treatment decision whose risk value disappears **stays**, but loses its link to it; the audit history records that.

## Rules

1. **Attack feasibility of a threat scenario:** the most feasible of its linked, rated attack paths (ISO/SAE 21434
   15.8.2 NOTE 2). Unrated paths do not count; partial early-stage paths count like the others. On a tie, the path with
   the lowest number decides.
2. **Impacts:** every rated impact (safety, financial, operational, privacy) of every linked damage scenario gives one
   risk value (15.8.2 NOTE 1). Impacts that are not rated or are omitted (PM-15-07) give none.
3. **Risk value:** from the matrix below, 1 (lowest) to 5 (highest). Without a rated attack path, a threat scenario has
   no risk values.
4. **Risk of the threat scenario:** the highest of its risk values.

| Impact \ Feasibility | Very low | Low | Medium | High |
| --- | --- | --- | --- | --- |
| Severe | 2 | 3 | 4 | 5 |
| Major | 1 | 2 | 3 | 4 |
| Moderate | 1 | 2 | 2 | 3 |
| Negligible | 1 | 1 | 1 | 1 |

The matrix is fixed; the frontend shows the same one.

**Example (headlamp):** a threat scenario has two attack paths, rated *low* and *medium*, so its feasibility is
*medium*. Its damage scenario has a *severe* safety impact and a *moderate* operational impact, so it gets the risk
values 4 and 2, and its risk is 4.

## When risk values change

They are recalculated together with every change they depend on:

- an impact rating is created, changed, or deleted;
- an attack path's feasibility rating is created, changed, or deleted;
- a damage scenario or an attack path is linked to or unlinked from the threat scenario, or deleted;
- a project is imported.

A risk value whose score stays the same is left untouched. Changes to the same item definition are processed one after
the other, so two people editing at the same time cannot leave outdated risk values behind.

## Treatment decisions

A treatment decision can refer to one risk value. If that risk value disappears, for example because the impact was set
to *omitted* or the damage scenario was unlinked, the decision stays with its threat scenario and only loses the
reference. The audit history records this as a change of the decision.

The reference is not restored automatically when the risk value comes back later; someone has to link the decision again.
If only the score of a risk value changes, the decision keeps its reference.

## Existing projects and import

A one-time migration replaced the risk values of existing projects with calculated ones. A project import ignores the
risk values in the file and calculates them from the imported ratings.

## Follow-up decisions

The behavior above is a cautious default: nothing is changed or linked without a person deciding it. These questions are
decided later, separately from #360:

- Should a treatment decision be flagged for review when the score of its risk value changes (e.g. from 3 to 5)?
- Should a treatment decision be linked again automatically when its lost risk value comes back (e.g. an impact set to
  *omitted* and rated again)?

## Follow-up work

The Risks tab in the frontend still calculates its own risks and leaves damage scenarios that none of the threat's
targets lead to out of its maximum. The backend counts every linked damage scenario, as agreed; the frontend should only
warn. Switching the tab to the backend's values is a follow-up.
