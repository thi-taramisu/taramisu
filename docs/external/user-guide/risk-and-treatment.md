---
title: Risk and treatment
sidebar_position: 10
---

<!-- guidance: risk -->

## What the risk value says

The risk value combines how bad the damage is (impact) with how easy the attack is (attack feasibility). It ranges from **1** (lowest) to
**5** (highest) and helps you decide which threat scenarios to treat first.

Taramisu calculates every risk value. You cannot enter or change one directly. If a value looks wrong, check the ratings it is based on.

**Example.** Severe safety impact and medium attack feasibility give a risk value of 4.

**Reference.** ISO/SAE 21434:2021, clause 15.8 (RQ-15-15, RQ-15-16, WP-15-07).

<!-- guidance: risk.calculation -->

## How the risk is calculated

1. **Attack feasibility:** the threat scenario takes the feasibility of its most feasible rated attack path, because an attacker can choose
   the easiest way. Attack paths without a complete rating do not count.
2. **Risk values:** every rated impact category of every linked damage scenario gets its own risk value from the risk matrix. Categories
   that are omitted or not rated get none.
3. **Highest risk:** the highest of these values is the risk of the threat scenario. On the **Risks** tab, a damage scenario only counts if
   at least one selected target leads to it.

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

## Treat a risk

:::info Not available in the app yet
The **Treatment** tab of a threat scenario is still a placeholder, so you cannot record decisions there yet. The following sections explain
the decision and the information that will be recorded.
:::

<!-- guidance: treatment -->

## What a treatment decision is

A treatment decision says what you do about the risk of a threat scenario and why. Every threat scenario needs at least one decision, even
if you accept the risk.

Look at the highest risk first, then check whether a single category needs a decision of its own. Decide together with the people who are
responsible for the item.

**Example.** The risk of "Spoofed headlamp command on the CAN bus" is 4. The team decides to reduce it.

**Reference.** ISO/SAE 21434:2021, clause 15.9 (RQ-15-17, WP-15-08).

<!-- guidance: treatment.option -->

## Treatment option

What will you do about the risk?

- **Avoid:** remove the cause of the risk, for example by leaving out a function or an interface.
- **Reduce:** lower the impact or the attack feasibility with a countermeasure.
- **Share:** transfer part of the risk, for example by contract or insurance.
- **Retain:** accept the risk as it is and give reasons.

You can combine options by recording several decisions.

If you choose **Reduce**, also specify at least one cybersecurity goal: a requirement that says what has to be protected against the threat
scenario. Taramisu has no field for it, so record it in your project documentation and name it in the decision rationale.

**Example.** **Reduce:** headlamp commands get a message authentication code, so that the actuator rejects forged commands. The
cybersecurity goal is "The integrity of the headlamp on/off command is protected against spoofing."

**Reference.** ISO/SAE 21434:2021, RQ-15-17 and RQ-09-05 (cybersecurity goals).

<!-- guidance: treatment.risk-value -->

## Risk value

Does the decision apply to one impact category or to the whole threat scenario?

Select a risk value if the decision only applies to that category. Leave the field empty if it applies to the threat scenario as a whole.
If the selected risk value disappears later, for example because the category is omitted, the decision stays but is no longer connected to
a risk value. Review it in that case.

**Example.** For a threat scenario that leads to vehicle theft, insurance covers only the financial loss. The decision **Share** refers to
the risk value of the financial category.

<!-- guidance: treatment.rationale -->

## Decision rationale

Why is this option appropriate, and what happens next?

Name the measure or the reason for accepting the risk, who is responsible and the conditions under which you will review the decision.

**Example.** "Message authentication for headlamp commands is specified as a cybersecurity requirement. The attack path will be rated again
after implementation."

<!-- guidance: treatment.cybersecurity-claim -->

## Cybersecurity claim

Are you keeping or sharing a risk for a reason that has to stay true?

A cybersecurity claim is a statement about a risk that you rely on. It is mandatory for **Share** and **Retain**. Make sure that someone
monitors whether the claim still holds and repeats the assessment if it does not.

**Example.** "The risk is retained because the diagnostic function is only active while the vehicle is standing still." If a later software
version also allows it while driving, the claim no longer holds.

**Reference.** ISO/SAE 21434:2021, RQ-09-06, note to RQ-15-17 and clause 8 (monitoring).

<!-- guidance: treatment.after-decision -->

## After the decision

What changes once the risk has been treated?

A decision does not change the risk value. When a countermeasure is specified or implemented, update the affected attack paths and impact
ratings. Taramisu then calculates the remaining risk. Check whether it is acceptable or needs another decision.

**Example.** With message authentication, an attacker also needs a secret key. **Knowledge of the item** changes from **Restricted** to
**Strictly confidential**, which raises the sum from 17 to 25 points. The feasibility becomes **Very low**, and the risk value for the severe
safety impact falls from 4 to 2.

## About the references

The references name the part of ISO/SAE 21434:2021 that a section relates to. The explanations are written in our own words and do not
replace the standard. See also the [TARA context](../concepts/tara.md).
