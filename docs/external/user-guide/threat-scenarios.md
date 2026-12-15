---
title: Threat scenarios
sidebar_position: 8
---

<!-- guidance: threat-scenario -->

## What a threat scenario describes

A threat scenario describes how the cybersecurity property of an asset could be compromised so that a damage scenario happens. It answers
three questions:

- Which asset is the target?
- Which of its properties is lost?
- What causes the loss?

The damage scenario describes the consequence, the threat scenario describes the cause, and the attack path describes the single steps of
an attacker.

**Example.** An attacker spoofs the headlamp on/off command on the CAN bus. The command loses its integrity, and the headlamps turn off
while driving at night.

**Reference.** ISO/SAE 21434:2021, clause 15.4 (RQ-15-03, WP-15-03).

## Create and complete a threat scenario

You need a damage scenario that is linked to an asset.

1. Select **New → Threat scenario**, or select **Add threat scenario** on the **Relations** tab of a damage scenario.
2. Enter a name and check the item.
3. Under **Link to**, add the damage scenarios that the threat can lead to.
4. Select **Create & open** and complete the fields on the **Definition** tab.
5. Select the targeted assets and compromised properties, then select **Save**.

Only the name is required. Without a damage scenario, the threat scenario appears under **Unassigned** of the item, has no targets to
choose from and gets no risk value.

<!-- guidance: threat-scenario.name -->

## Name

What does the attacker do, and to what?

Name the action and the asset or interface. Do not describe the damage or every step of the attack.

**Example.** "Spoofed headlamp command on the CAN bus", not "Headlamp turns off" and not "Hacker attack".

<!-- guidance: threat-scenario.cause-of-compromise -->

## Cause of compromise

What makes the asset lose its property?

Name the kind of manipulation in a few words, for example spoofing, tampering, replaying, blocking or reading out. If two causes need
different countermeasures, create two threat scenarios.

**Example.** "Spoofing of CAN messages".

**Reference.** ISO/SAE 21434:2021, RQ-15-03.

<!-- guidance: threat-scenario.elicitation-method -->

## Elicitation

How did you find this threat?

- **Group discussion:** people from different disciplines collected threats together.
- **Malicious use case:** you took a normal use of the item and asked how someone could abuse it.
- **EVITA:** you followed the method of the EVITA research project for vehicle networks.
- **TVRA:** you followed the threat, vulnerability and risk analysis published by ETSI.
- **PASTA:** you followed the Process for Attack Simulation and Threat Analysis.
- **STRIDE:** you went through six threat types: spoofing, tampering, repudiation, information disclosure, denial of service and elevation
  of privilege.
- **Other:** you used a different method. Name it in the technical notes.

The field is optional and does not change the risk. It shows reviewers how systematically you searched. Taramisu does not guide you
through the selected method.

**Example.** The team applied STRIDE to the CAN connection of the body control ECU. "Spoofing" led to this threat, so the entry is
**STRIDE**.

**Reference.** ISO/SAE 21434:2021, clause 15.4.2, note 2.

<!-- guidance: threat-scenario.technical-notes -->

## Technical notes

What else does a reviewer need to know to understand the threat?

Useful points are the attack surface, the kind of attacker, the tools needed, affected neighbouring systems and open assumptions. Put the
order of the attack steps into an attack path instead.

**Example.** "The attacker needs access to the vehicle CAN bus behind the gateway. Headlamp commands are not authenticated."

<!-- guidance: threat-scenario.targets -->

## Targeted assets and compromised properties

Which asset does the threat attack directly, and which property does it lose?

The list shows the linked damage scenarios with the asset properties that lead to them. Select only the properties that this threat
compromises itself. You can select more than one.

If the property you need is missing, check these points in order:

1. The damage scenario is linked to this threat scenario on its **Relations** tab.
2. The asset and the property are linked to that damage scenario on the **Relations** tab of the damage scenario.
3. The property is ticked on the **Definition** tab of the asset.

Select at least one target for each linked damage scenario. Otherwise the **Risks** tab shows the risk values of that damage scenario but
does not count them for the highest risk.

**Example.** The damage scenario is linked to the headlamp on/off command with integrity and availability. Spoofing forges the command, so
only integrity is selected. Blocking the command is a different threat scenario that targets availability.

**Reference.** ISO/SAE 21434:2021, RQ-15-03.

## Link damage scenarios and attack paths

The **Relations** tab shows the damage scenarios that the threat can lead to and the attack paths that can carry it out. A threat scenario
can have several of both, and they can also belong to other threat scenarios.

Removing a link does not delete the linked element. If you unlink a damage scenario, the targets that no other linked damage scenario
leads to are removed as well.

## Complete example

| Field | Entry |
| --- | --- |
| Name | Spoofed headlamp command on the CAN bus |
| Cause of compromise | Spoofing of CAN messages |
| Elicitation | STRIDE |
| Technical notes | The attacker needs access to the vehicle CAN bus behind the gateway. |
| Linked damage scenario | Headlamp turns off while driving at night |
| Target | Headlamp on/off command, integrity |

Next, describe how an attacker could do this in an [attack path](attack-paths.md).

## About the references

The references name the part of ISO/SAE 21434:2021 that a section relates to. The explanations are written in our own words and do not
replace the standard. See also the [TARA context](../concepts/tara.md).
