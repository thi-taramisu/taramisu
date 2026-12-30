---
title: Risk values
sidebar_position: 9
---

Look up how Taramisu calculates the risk of a threat scenario and why a risk value can be missing. To read the risk of your own threat
scenario, see [Review the risk](../user-guide/review-risk.md).

<!-- guidance: risk -->

## What the risk value says

The risk value combines how bad the damage is (impact) with how easy the attack is (attack feasibility). It ranges from **1** (lowest) to
**5** (highest) and helps you decide which threat scenarios to treat first.

Taramisu calculates every risk value. You cannot enter or change one directly. If a value looks wrong, check the ratings it is based on.

**Example.** Severe safety impact and medium attack feasibility give a risk value of 4.

**Reference.** ISO/SAE 21434:2021, clause 15.8 (RQ-15-15, RQ-15-16, WP-15-07).

<!-- guidance: risk.calculation -->

## How the risk is calculated

1. **Attack feasibility:** the threat scenario takes the [feasibility](attack-paths.md#attack-feasibility-rating) of its most feasible
   rated attack path, because an attacker can choose the easiest way. Attack paths without a complete rating do not count.
2. **Risk values:** every rated impact category of every linked damage scenario gets its own risk value from the risk matrix. Categories
   that are omitted or not rated get none.
3. **Highest risk:** the highest of these values is the risk of the threat scenario. Every linked damage scenario counts. If no
   selected [target](threat-scenarios.md#targeted-assets-and-compromised-properties) leads to one, the **Risks** tab shows a warning.

The values are updated as soon as a rating or a link changes.

**Example.** Two attack paths are rated **Low** and **Medium**, so the feasibility is **Medium**. The impact is **Severe** for safety,
**Major** for operational and **Negligible** for privacy; financial is omitted. This gives the risk values 4, 3 and 1, and the highest risk
is 4.

**Reference.** ISO/SAE 21434:2021, clause 15.8.2, notes 1 and 2.

## Risk matrix

| Impact | Very low feasibility | Low feasibility | Medium feasibility | High feasibility |
| --- | --- | --- | --- | --- |
| **Severe** | 2 | 3 | 4 | 5 |
| **Major** | 1 | 2 | 3 | 4 |
| **Moderate** | 1 | 2 | 2 | 3 |
| **Negligible** | 1 | 1 | 1 | 1 |

The matrix is the same for all projects and cannot be changed. Select a risk value on the **Risks** tab to see where it comes from in the
matrix.

## If there is no risk value

Open the **Risks** tab of the threat scenario. It lists what is missing:

- **No damage scenario is linked yet:** link one on the **Relations** tab.
- **No attack path is linked yet:** link one on the **Relations** tab.
- **None of the linked attack paths is rated yet:** rate all five factors of at least one [attack path](attack-paths.md).

If a category is shown as **Not rated**, complete the rating on the **Impact** tab of the damage scenario.
