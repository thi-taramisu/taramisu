---
title: Attack paths and attack feasibility
sidebar_label: Attack paths
sidebar_position: 9
---

<!-- guidance: attack-path -->

## What an attack path describes

An attack path lists the steps an attacker takes to carry out a threat scenario, from the first access to the compromised asset. Different
ways to the same goal are different attack paths.

The steps show how much effort the attack needs. You rate that effort on the **Rating** tab.

**Example.** The threat scenario "Spoofed headlamp command on the CAN bus" has two attack paths: one through the cellular connection of the
navigation ECU and one through a device on the OBD-II connector.

**Reference.** ISO/SAE 21434:2021, clause 15.6 (RQ-15-08, RQ-15-09, WP-15-05).

## Create and complete an attack path

1. Select **New → Attack path**, or select **Add attack path** on the **Relations** tab of a [threat scenario](threat-scenarios.md).
2. Enter a name and check the item.
3. Under **Link to**, add the threat scenarios that this path can carry out.
4. Select **Create & open**, complete the **Definition** tab and select **Save**.
5. Rate the attack on the **Rating** tab.

Only the name is required. If you open the dialog on the page of a threat scenario, that threat scenario is already selected. Without a
link, the attack path appears under **Unassigned** of the item. You can add the link later on its **Relations** tab.

<!-- guidance: attack-path.name -->

## Name

Which way does the attacker take?

Name the entry point or the decisive step, so that the paths of one threat scenario are easy to tell apart.

**Example.** "Malicious device on the OBD-II connector".

<!-- guidance: attack-path.analysis-approach -->

## Analysis approach

Did you start from the goal of the attack or from a weakness?

- **Top-down:** you started from the threat scenario and worked out which ways lead to it, for example with an attack tree.
- **Bottom-up:** you started from a known weakness or vulnerability and followed what an attacker could reach with it.

The field is optional and does not change the rating.

**Example.** The team asked how someone could send a forged headlamp command. The approach is **Top-down**.

**Reference.** ISO/SAE 21434:2021, clause 15.6.2, note 1.

<!-- guidance: attack-path.steps -->

## Steps

What does the attacker do first, and what comes next until the goal is reached?

Write one action per step and put the steps in order. Name the component or interface and the weakness that makes the step possible. The
last step should compromise the target of the threat scenario. Steps without text are not saved.

**Example.**

1. Plug a malicious device into the OBD-II connector. The connector is accessible inside the vehicle.
2. Send diagnostic messages through the gateway ECU to the vehicle CAN bus. The gateway does not filter them.
3. Send forged headlamp commands. The power switch actuator accepts them because they are not authenticated.

**Reference.** ISO/SAE 21434:2021, RQ-15-08.

<!-- guidance: attack-path.partial -->

## Partial attack path

Are important steps still unknown?

Tick this box if you cannot describe the whole path yet, for example because the architecture is still open in the concept phase. You can
still rate the path. It counts for the risk like any other path, but the **Risks** tab points out that the feasibility can still change.
Clear the box when the path is complete.

**Example.** "Manipulated firmware update in the workshop" is marked as partial because the update process has not been defined yet.

**Reference.** ISO/SAE 21434:2021, clause 15.6.2, note 3.

<!-- guidance: attack-feasibility -->

## Attack feasibility rating

How much effort does an attacker need to complete the whole path?

Taramisu uses the **Attack potential** method. Choose one option for each of the five factors. Each option has points, and more points mean
more effort. The sum gives the attack feasibility:

- **High:** 0 to 13 points
- **Medium:** 14 to 19 points
- **Low:** 20 to 24 points
- **Very low:** 25 points or more

A high feasibility means that the attack is easy. Rate the path as a whole and not every step. Consider only protection that exists or is
already specified. The feasibility appears once all five factors are rated; you can save an incomplete rating and continue later.

**Example.** Path "Malicious device on the OBD-II connector": 4 + 6 + 3 + 4 + 0 = 17 points, so the feasibility is **Medium**. The examples
for the factors explain these points.

**Reference.** ISO/SAE 21434:2021, clause 15.7 (RQ-15-10, RC-15-11, RC-15-12, WP-15-06) and Annex G (example criteria).

<!-- guidance: attack-feasibility.elapsed-time -->

## Elapsed time

How long does it take to find the weakness, develop the attack and carry it out successfully?

Count the whole effort and not only the moment of the attack. Base the estimate on what experts know today, not on the expertise that you
choose for the next factor. Newly published attacks or tools can shorten the time, so check this factor when you repeat the rating.

- **≤1 day:** 0 points
- **≤1 week:** 1 point
- **≤1 month:** 4 points
- **≤6 months:** 17 points
- **>6 months:** 19 points

**Example.** Analysing the CAN messages and building the device takes about three weeks: **≤1 month**, 4 points.

**Reference.** ISO/SAE 21434:2021, RC-15-12.

<!-- guidance: attack-feasibility.specialist-expertise -->

## Specialist expertise

What does the attacker have to know and be able to do?

- **Layman:** no special knowledge; follows instructions. 0 points
- **Proficient:** knows the general security behaviour of this kind of system. 3 points
- **Expert:** knows the protocols, hardware or cryptography in detail and can develop new attacks. 6 points
- **Multiple experts:** different steps need experts from different fields. 8 points

**Example.** Analysing unknown CAN messages and programming the device needs detailed knowledge of vehicle networks: **Expert**, 6 points.

**Reference.** ISO/SAE 21434:2021, RC-15-12.

<!-- guidance: attack-feasibility.knowledge-of-item -->

## Knowledge of the item

How hard is it to get the information about the item that the attack needs?

- **Public:** freely available, for example on the internet. 0 points
- **Restricted:** controlled by the manufacturer and shared with partners, for example under a non-disclosure agreement. 3 points
- **Confidential:** known only to certain teams of the manufacturer. 7 points
- **Strictly confidential:** known only to a few named people. 11 points

Rate the information that the attacker really needs. If it can also be worked out from a purchased vehicle, count that effort under
**Elapsed time** instead.

**Example.** The meaning of the headlamp messages is described in a document that suppliers also receive: **Restricted**, 3 points.

**Reference.** ISO/SAE 21434:2021, RC-15-12.

<!-- guidance: attack-feasibility.window-of-opportunity -->

## Window of opportunity

How easily can the attacker reach the item, and for how long?

- **Unlimited:** reachable at any time and for as long as needed, either remotely or because the attacker has the vehicle, for example as its
  owner. 0 points
- **Easy:** reachable remotely, but only for a limited time or under certain conditions. 1 point
- **Moderate:** physical access to the inside or outside of the vehicle is needed, but no special tools to get there. 4 points
- **Difficult / none:** access is rarely possible or hardly practical, for example opening a chip to read out its content. 10 points

**Example.** The attacker has to get into the vehicle once to plug in the device: **Moderate**, 4 points.

**Reference.** ISO/SAE 21434:2021, RC-15-12.

<!-- guidance: attack-feasibility.equipment -->

## Equipment

Which hardware and software does the attacker need?

- **Standard:** easy to buy or download, for example a laptop, a CAN adapter or a protocol analyser. 0 points
- **Specialized:** not at hand, but available with reasonable effort, for example a high-end oscilloscope or a hardware-in-the-loop test
  rig. 4 points
- **Bespoke:** specially made, very expensive or only sold to certain buyers. 7 points
- **Multiple bespoke:** different steps need different bespoke equipment. 9 points

**Example.** A laptop and an inexpensive CAN adapter are enough: **Standard**, 0 points.

**Reference.** ISO/SAE 21434:2021, RC-15-12.

<!-- guidance: attack-feasibility.rationale -->

## Rationale

Why did you choose these options?

Explain the factors that decide the result, and name sources such as a penetration test or a published attack. Note what would change the
rating, for example a planned countermeasure. This makes it easier to repeat the rating when the item changes.

**Example.** "Comparable attacks with a device on the OBD-II connector have been published. The rating has to be repeated if the gateway
ECU starts to filter diagnostic messages."

## Complete example

Rating of the attack path "Malicious device on the OBD-II connector":

| Factor | Option | Points |
| --- | --- | --- |
| Elapsed time | ≤1 month | 4 |
| Specialist expertise | Expert | 6 |
| Knowledge of the item | Restricted | 3 |
| Window of opportunity | Moderate | 4 |
| Equipment | Standard | 0 |
| **Sum** | **Medium feasibility** | **17** |

Next, see how Taramisu calculates the [risk](risk-and-treatment.md).

## About the references

The references name the part of ISO/SAE 21434:2021 that a section relates to. The explanations are written in our own words and do not
replace the standard. See also the [TARA context](../concepts/tara.md).
