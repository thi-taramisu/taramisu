---
title: Impact rating
sidebar_position: 7
---

<!-- guidance: impact-rating -->

## What the impact rating says

The impact rating says how bad the damage scenario is for road users if it happens. It does not consider how likely or how difficult an
attack is. That follows later with the attack feasibility.

Rate four categories independently of each other:

- **Safety:** injuries
- **Financial:** financial loss
- **Operational:** vehicle functions that are lost or limited
- **Privacy:** misuse of personal data

Each category has four levels: **Severe**, **Major**, **Moderate** and **Negligible**. Rate the consequence that you described in the
damage scenario. Do not choose a lower level because an attack seems unlikely.

**Example.** "Headlamp turns off while driving at night" is severe for safety and at the same time negligible for privacy.

**Reference.** ISO/SAE 21434:2021, clause 15.5 (RQ-15-04, RQ-15-05, WP-15-04).

## Rate a damage scenario

1. Open the damage scenario and select the **Impact** tab.
2. Choose a level for each category.
3. Open **Rationale** below a category and note why you chose the level.
4. Select **Save**.

A category without a level counts as not rated. It gets no risk value and is shown as open work on the **Risks** tab of the threat scenario.
The eraser button clears the level and the rationale of a category.

<!-- guidance: impact-rating.safety -->

## Safety

How badly could people be injured?

- **Severe:** life-threatening injuries that people may not survive, or fatal injuries.
- **Major:** severe or life-threatening injuries that people will probably survive.
- **Moderate:** light or moderate injuries.
- **Negligible:** no injuries.

If functional safety has already assessed the same consequence, use its severity class instead of rating again: S3 corresponds to
**Severe**, S2 to **Major**, S1 to **Moderate** and S0 to **Negligible**. Name the source in the rationale.

**Example.** The headlamps turn off on an unlit road. A collision can be fatal, so the level is **Severe**.

**Reference.** ISO/SAE 21434:2021, RQ-15-06 and Annex F (example criteria); ISO 26262-3 for the severity classes.

<!-- guidance: impact-rating.financial -->

## Financial

How hard would the financial loss hit the affected road user?

- **Severe:** the loss is catastrophic, and the person may not recover from it.
- **Major:** the loss is substantial, but the person can recover from it.
- **Moderate:** the loss is inconvenient and can be covered with limited means.
- **Negligible:** there is no noticeable loss.

Rate the loss of the road user, for example the owner or driver. Costs of the manufacturer, such as a recall, are a different question. If
your team wants to consider them, note them separately.

**Example.** The headlamps fail while the vehicle is parked. The owner pays for a workshop visit and a replacement part. That is
annoying but affordable, so the level is **Moderate**.

**Reference.** ISO/SAE 21434:2021, Annex F (example criteria).

<!-- guidance: impact-rating.operational -->

## Operational

Which vehicle function is lost or limited?

- **Severe:** a core function is lost, impaired or behaves unexpectedly, for example because the vehicle no longer works or only runs in
  an emergency mode.
- **Major:** an important function is lost or impaired.
- **Moderate:** a function works only partly or less well.
- **Negligible:** nobody notices a difference.

**Example.** The headlamps do not switch on, so the vehicle cannot be driven at night until it is repaired. An important function is
lost, so the level is **Major**.

**Reference.** ISO/SAE 21434:2021, Annex F (example criteria).

<!-- guidance: impact-rating.privacy -->

## Privacy

Which personal data is affected, and how easily can it be linked to a person?

- **Severe:** highly sensitive data that is easy to link to a person, with significant or permanent consequences.
- **Major:** highly sensitive data that is hard to link to a person, or sensitive data that is easy to link, with serious consequences.
- **Moderate:** sensitive data that is hard to link to a person, or less sensitive data that is easy to link, with inconvenient
  consequences.
- **Negligible:** data that is not sensitive and hard to link to a person, or no personal data at all.

**Example.** An attacker reads the stored trips of a navigation system together with the name of the owner. They show where the person lives
and which doctor they visit, so the level is **Severe**.

**Reference.** ISO/SAE 21434:2021, Annex F (example criteria).

<!-- guidance: impact-rating.omitted -->

## Omitted

Is it already clear that this category is less critical than another one that you have rated?

**Omitted** means that you deliberately do not analyse a category any further. It is not a fifth level, and it does not mean "no impact" or
"unknown":

- Choose **Negligible** if you looked at the category and found no relevant consequence, for example no personal data for privacy.
- Choose **Omitted** if another category is clearly more critical and a closer look would not change the result.
- Leave the category without a level if you still have to rate it.

Omitting a category requires a rationale and at least one other category with a level. An omitted category gets no risk value.

**Example.** Safety is rated **Severe**. Financial is omitted with the rationale "A collision also causes financial loss, but this is less
critical than possible fatal injuries."

**Reference.** ISO/SAE 21434:2021, PM-15-07.

<!-- guidance: impact-rating.rationale -->

## Rationale

Why does this level fit, and would a colleague come to the same result?

Name the consequence that decided the level, your assumptions and any source, such as a hazard analysis. A rationale is only mandatory for
**Omitted**, but without one it is hard to review the rating or repeat it later.

If you hesitate between two levels, note what speaks for each and decide in the team.

**Example.** "Severity S3 from the hazard analysis of the headlamp system: collision with a pedestrian at country road speed."

## Complete example

Impact rating for "Headlamp turns off while driving at night":

| Category | Level | Rationale |
| --- | --- | --- |
| Safety | Severe | Severity S3 from the hazard analysis of the headlamp system. |
| Financial | Omitted | A collision also causes financial loss, but this is less critical than possible fatal injuries. |
| Operational | Major | The low beam, an important function, is lost while driving. |
| Privacy | Negligible | No personal data is involved. |

Next, describe the threat scenarios that can lead to this damage.

## About the references

The references name the part of ISO/SAE 21434:2021 that a section relates to. The explanations are written in our own words and do not
replace the standard. See also the [TARA context](../concepts/tara.md).
