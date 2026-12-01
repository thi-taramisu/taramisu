# Risk API: frontend handoff

Implements [issue #163](https://github.com/thi-taramisu/taramisu/issues/163) using the existing
`risk_value` and `risk_treatment_decision` tables. Since [issue #360](https://github.com/thi-taramisu/taramisu/issues/360),
the backend calculates the risk values (see [Risk calculation](#risk-calculation)); the API only reads them.

## Routes and authentication

All routes are under `/api/v1/threat-scenarios/{threat_scenario_id}`:

| Resource | Suffix | Methods |
| --- | --- | --- |
| Risk value | `/risk-values`, `/risk-values/{id}` | GET only; POST, PUT, PATCH, and DELETE return 405 |
| Risks of the threat scenario | `/risks` | GET |
| Risk treatment decision | `/risk-treatment-decisions`, `/risk-treatment-decisions/{id}` | All methods below |

| Method | Target | Result |
| --- | --- | --- |
| GET | Collection | Array, ordered by ID; empty results return `[]` |
| POST | Collection | Create; return 201 with the record and a `Location` header |
| GET | Collection plus `/{id}` | Read one record |
| PUT | Collection plus `/{id}` | Replace all editable fields |
| PATCH | Collection plus `/{id}` | Update only supplied fields |
| DELETE | Collection plus `/{id}` | Delete; return 204 |

Lists accept `limit` (default 50, range 1–100) and `offset` (default 0, nonnegative).
Requests require `Authorization: Bearer <JWT>` from the existing Authentik OIDC PKCE login.
The caller must have a role in the threat scenario's project, directly or through an assignable Authentik group
from the signed `taramisu_groups` token claim. Viewers can read; Editors and Owners can write.
Routes use the [shared project authorization](../architecture/iam/project-roles.md) before entering the handler.

## Risk calculation

The backend calculates one risk value per threat scenario and rated impact rating of a linked damage scenario
(ISO/SAE 21434 15.8.2 NOTE 1):

1. **Attack feasibility of the threat scenario:** the highest `feasibility_rating` of its linked attack paths
   (15.8.2 NOTE 2). Unrated paths do not count; partial early-stage paths count like the others (the frontend marks
   them). On equal feasibility, the path with the lowest display number decides.
   The rating method of each path ([#234](https://github.com/thi-taramisu/taramisu/issues/234)) derives its feasibility.
2. **Damage scenarios:** every damage scenario linked through `threat_damage_link` counts. Whether one of the threat's
   targets leads to it does not change the risk; the frontend shows that as a warning. The Risks tab currently still leaves
   such damage scenarios out of its overall maximum (`riskView.ts`), so it can show a lower maximum than `max_risk_score`
   until it reads `GET /risks`.
3. **Risk value:** the risk matrix below, with `determination_method` `RISK_MATRIX`. Impact ratings without a value or
   omitted per PM-15-07 get no risk value, and a threat scenario without a rated attack path has none.

| Impact \ Feasibility | VERY_LOW | LOW | MEDIUM | HIGH |
| --- | --- | --- | --- | --- |
| SEVERE | 2 | 3 | 4 | 5 |
| MAJOR | 1 | 2 | 3 | 4 |
| MODERATE | 1 | 2 | 2 | 3 |
| NEGLIGIBLE | 1 | 1 | 1 | 1 |

The matrix is fixed in `backend/internal/db/risk_calculation.go`; the frontend shows the same one
(`frontend/src/api/riskMatrix.ts`).

### When it runs

`Store.RecalculateRisks` runs in the audit transaction of every change the risk values depend on: creating, replacing,
or changing an impact rating; creating, changing, or deleting a feasibility rating; deleting an attack path; linking or
unlinking a damage scenario or an attack path; and importing a project. Deleting an impact rating or a damage scenario
deletes their risk values with them. A risk value keeps its `id` across recalculations, and its `version` unless the
score changes; risk values that no longer apply are deleted.

Each of these changes except the import, whose project nobody else can see yet, first takes a transaction-level advisory
lock of its item (`Store.LockRiskInputs`). Creating and changing treatment decisions take it too
(`LockRiskInputsOfThreatScenario`).
Changes of the same item's ratings, links, and decisions therefore run one after the other, and each reads what the earlier
one committed: a link created while its attack path is being rated cannot be missed by both recalculations, and a decision
cannot be written to a risk value that a recalculation is removing. Deleting an item takes the lock as well, because its
cascade would lock the same rows as a recalculation in the opposite order; a future deletion of threat scenarios
([#366](https://github.com/thi-taramisu/taramisu/issues/366)) has to take it too. Threat scenarios, links, damage
scenarios, and attack paths always belong to one item, so the item is the unit of the lock. Changes of other items and
all reads do not wait.

### Treatment decisions

A treatment decision whose risk value is deleted keeps its threat scenario and loses only the reference: its
`risk_value_id` becomes null and its `version` rises. The change is recorded as `risk_treatment_decision.updated` in the
same transaction as the change that caused it (`db.Change.Also`). The reference does not come back: if the ratings give
a risk value for the same impact rating again, for example after an impact was set to `OMITTED` and back, it is a new risk
value, and the decision has to be linked to it again. This is deliberate: the risk the decision was taken for no longer
existed in between. Whether a decision should also be flagged for review when the score of its risk value changes is open.
The foreign key (`ON DELETE SET NULL (risk_value_id)`) only protects direct SQL deletes.

### Existing data and import

The migration `20261130203005_calculate_existing_risks.sql` calculated the risk values of existing projects once, with
the same rules in SQL; `TestCalculateExistingRisksMatchesRecalculation` checks that both give the same result. It raised the
version of the decisions it released, but wrote no audit events, as no user made that change. The project
import calculates the risk values from the imported ratings and ignores the scores of the document; a decision refers to
the calculated risk value of the same impact rating, or to none.

The aggregated feasibility and the highest risk value of a threat scenario are calculated when read, not stored, so rating
changes do not raise the threat scenario's version.

## Risk value fields

`id`, `threat_scenario_id`, `impact_rating_id`, `risk_score` (1–5), `determination_method`, and `version`.

`GET /risks` returns everything the Risks tab needs in one response:

```json
{
  "feasibility": { "rating": "MEDIUM", "attack_path_id": "…" },
  "max_risk_score": 4,
  "attack_paths": [{ "id": "…", "feasibility_rating": "MEDIUM", "is_partial_early_stage": false }],
  "risk_values": [{ "id": "…", "impact_rating_id": "…", "risk_score": 4, "determination_method": "RISK_MATRIX" }]
}
```

`feasibility` is missing while no linked attack path is rated, and `max_risk_score` while there is no risk value. (The
export writes both as `null`, because it reuses the threat scenario's flat fields; `feasibility` here is an object.)

## Treatment decision fields

- `treatment_option` (required): `AVOIDING`, `REDUCING`, `SHARING`, or `RETAINING`.
- `risk_value_id` (optional, nullable): UUID of a risk value belonging to this same threat scenario.
- `decision_rationale` (optional, nullable): text explaining the decision.
- `is_cybersecurity_claim` (optional): boolean, defaults to false for POST and PUT.

`SHARING` and `RETAINING` require `is_cybersecurity_claim: true`, including when PATCH changes either field.
The response also includes generated `id` and the URL's `threat_scenario_id`.

Example POST body:

```json
{
  "treatment_option": "RETAINING",
  "decision_rationale": "Risk accepted with a documented cybersecurity claim",
  "is_cybersecurity_claim": true
}
```

PUT clears omitted optional fields and resets an omitted claim flag to false.
PATCH preserves omitted fields; explicit null clears `risk_value_id` or `decision_rationale`.
Explicit false updates the claim flag. Other PATCH fields cannot be null.
IDs and the owning threat scenario are not editable.

## Errors and deletion

| Status | Meaning |
| --- | --- |
| 401 | Missing, invalid, or expired Bearer token |
| 403 | Project member whose role does not permit this operation |
| 404 | Missing or inaccessible scenario/resource, or a related record outside its allowed scope |
| 405 | Write to a risk value; the backend calculates them |
| 409 | Concurrent foreign-key conflict |
| 422 | Invalid UUID, enum, pagination, required field, or treatment claim |
| 500 | Unexpected database error; response omits database details |

Deleting a treatment decision preserves the associated risk value and threat scenario.
Responses use the API's existing problem JSON format.

## Generated contract and verification

The source of truth is the handlers registered by `backend/internal/httpapi/router.go`.
Regenerate `backend/openapi.json` with `make openapi` and the frontend client types with `npm run generate:api`.
The frontend mock still calculates the risks itself; switching the Risks tab to `GET /risks` is separate work.

Route tests use `httpapi.New` with fake stores and signed JWT fixtures. PostgreSQL fixtures create projects through
the API using `authtest.NewFixture(t, db.New(tx))`, making the caller Owner.
PostgreSQL tests exercise reads, pagination, project/group roles, cross-item/scenario isolation, treatment decision
PATCH semantics and claim constraints inside a rolled-back transaction. `TestRiskCalculationPostgres` changes every input
of the calculation through the API and checks the risks and released decisions after each change;
`TestRiskInputsAreSerializedPostgres` checks that each of these changes waits for the item's lock.
Run them with a migrated, isolated `TEST_DATABASE_URL` and the backend README's race/coverage commands.
