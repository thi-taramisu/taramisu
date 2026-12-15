---
title: Damage scenarios
sidebar_position: 6
---

<!-- guidance: damage-scenario -->

## Describe the damage scenario

A damage scenario describes what goes wrong for people when a cybersecurity property of an asset is lost. It connects a function of the
item with its effect on road users, such as the driver, passengers, pedestrians or other drivers.

Start with the vehicle function that is affected. Describe what changes for the people using the vehicle and for others nearby. Leave out
how an attacker causes it; that belongs to the threat scenario.

**Example.** "Headlamp turns off while driving at night" is a damage scenario. "Spoofed headlamp command on the CAN bus" is not, because
it describes an attack.

**Reference.** ISO/SAE 21434:2021, clause 15.3 (RQ-15-01, WP-15-01).

## Create and complete a damage scenario

You need an item first, and at least one asset with a cybersecurity property if you want to link it.

1. Select **New → Damage scenario**, or select **Add damage scenario** on the **Relations** tab of an asset.
2. Enter a name and check the item.
3. Under **Link to**, add the assets whose compromise leads to this damage and select the affected properties.
4. Select **Create & open**, complete the **Definition** tab and select **Save**.
5. Rate the consequences on the **Impact** tab. See [Impact rating](impact-rating.md).

Only the name is required. A damage scenario without an asset appears under **Unassigned** of the item until you link it.

<!-- guidance: damage-scenario.name -->

## Name

What happens, and in which situation?

Name the effect and the driving situation in a few words. The situation matters because the same failure can be harmless while parked and
dangerous while driving. If two situations have clearly different consequences, create two damage scenarios.

**Example.** "Headlamp turns off while driving at night", not "Headlamp problem".

<!-- guidance: damage-scenario.functionality-relation -->

## Relation to item functionality

Which function of the item fails or behaves wrongly, and what does that lead to?

Use a function from the item definition. Say whether it is missing, starts unexpectedly or works incorrectly.

**Example.** "The low beam switches off although the driver has requested it. The road ahead is no longer lit while the vehicle is moving."

**Reference.** ISO/SAE 21434:2021, clause 15.3.2, note 1 to RQ-15-01.

<!-- guidance: damage-scenario.road-user-harm -->

## Harm to road user

Who could be harmed if the function fails, and under what driving conditions?

Think of everyone on the road and not only of the driver. Harm is not limited to injuries. It can also be a financial loss, a vehicle that
cannot be used or a loss of privacy. Describe a realistic consequence that you can rate on the **Impact** tab.

**Example.** If the headlamps turn off on an unlit road, the driver may see a pedestrian too late to stop. Record the harm to the
pedestrian as well as the loss of visibility for the driver.

**Reference.** ISO/SAE 21434:2021, clause 15.3.2, note 1 to RQ-15-01.

<!-- guidance: damage-scenario.assets -->

## Assets and affected properties

Which asset has to be compromised for this damage to happen, and which of its properties is lost?

Link the assets on the **Relations** tab. Use the **C**, **I** and **A** buttons to keep only the properties whose loss leads to exactly
this damage. At least one property must stay selected. A damage scenario can have several assets, and an asset can lead to several damage
scenarios.

If an asset is missing from the list, it belongs to another item or has no cybersecurity property yet. If a property cannot be selected,
tick it on the **Definition** tab of the asset first.

The choice matters later: a threat scenario can only target properties that you linked here.

**Example.** "Headlamp on/off command" is linked to "Headlamp turns off while driving at night" with integrity only, because a forged
command switches the headlamps off. A blocked command keeps them off before the journey starts. That is a different damage scenario,
"Vehicle cannot be driven at night", which is linked with integrity and availability.

**Reference.** ISO/SAE 21434:2021, RQ-15-02.

## Complete example

| Field | Entry |
| --- | --- |
| Name | Headlamp turns off while driving at night |
| Relation to item functionality | The low beam switches off although the driver has requested it. The road ahead is no longer lit. |
| Harm to road user | The driver sees the road, other road users and obstacles too late. A collision can injure or kill people. |
| Linked asset | Headlamp on/off command, with integrity |

Next, [rate the impact](impact-rating.md) of the damage scenario.

## About the references

The references name the part of ISO/SAE 21434:2021 that a section relates to. The explanations are written in our own words and do not
replace the standard. See also the [TARA context](../concepts/tara.md).
