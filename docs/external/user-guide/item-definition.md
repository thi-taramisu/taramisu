---
title: Item definition
sidebar_position: 4
---

<!-- guidance: item -->

## What an item definition is for

The item is the system you assess. Its definition says what belongs to it, what it does and where it is used. Every asset, scenario and
attack path in the assessment belongs to one item, so an unclear definition makes all later steps unclear.

Write it so that a colleague who does not know the system can tell whether a given component or interface is part of the assessment.

**Example.** The item "Headlamp system" switches the low and high beam of a passenger car. The examples for the fields describe this item.

**Reference.** ISO/SAE 21434:2021, clause 9.3 (item definition, WP-09-01). It is the starting point for identifying assets and threat
scenarios in clause 15.

## Create and complete an item

1. Open a project and select **New → Item**.
2. Enter a name, choose the scope type and lifecycle phase, and select **Create & open**.
3. Fill in the fields on the **Definition** tab and select **Save**.

You can save a draft as soon as it has a name. The other fields marked with * are needed for a complete item definition; fill them in
before you rely on the results of the assessment.

<!-- guidance: item.name -->

## Name

What do people in your project call this system?

Use a short name for the system itself. Leave out the project name, version numbers and the word "TARA".

**Example.** "Headlamp system", not "TARA headlamp v2".

<!-- guidance: item.scope-type -->

## Scope type

Are you assessing a function of the vehicle or one part that is developed separately?

- **Item:** one or more components that together provide a function at vehicle level. The assessment builds on the item definition.
- **Component:** a single part that can be separated from the rest, such as one ECU or its software. The assessment builds on the
  cybersecurity specifications for that part.

If you can describe what the driver or another road user notices when it works, **Item** is usually the right choice.

**Example.** A vehicle manufacturer assesses the complete headlamp system as an **Item**. A supplier that only develops the body control
ECU assesses that ECU as a **Component**.

**Reference.** ISO/SAE 21434:2021, WP-09-01 for items and WP-10-01 for components.

<!-- guidance: item.lifecycle-phase -->

## Lifecycle phase

In which phase is the item while you carry out this assessment?

- **Concept:** you are defining the item and its cybersecurity goals. Many technical details are still open.
- **Product development:** the item is being designed, implemented, integrated and tested.
- **Post-development:** the item is in production, in use, being maintained or being taken out of service.

New items start with **Concept**. Change the phase when you repeat the assessment later. If you do not know it yet, choose **Not set** on
the **Definition** tab.

**Example.** The architecture of the headlamp system is still being decided, so its phase is **Concept**.

**Reference.** ISO/SAE 21434:2021, clause 15.1: the analysis methods can be used at any point in the lifecycle.

<!-- guidance: item.boundary -->

## Boundary

What belongs to the item, what does not, and which connections cross the line between them?

Answer in three parts:

- **Inside:** the components that you assess.
- **Outside:** neighbouring components that you do not assess but that the item depends on or is connected to.
- **Crossing interfaces:** every connection between inside and outside, such as a bus, a radio link or a connector. Attacks often start here.

Name whole components and connections. You do not need to describe how a component works internally. A sketch can help, but it does not
replace the text.

**Example.**

- Inside: headlamp switch, body control ECU, camera ECU, power switch actuator, left and right LED lamps.
- Outside: gateway ECU, navigation ECU, OBD-II connector, other ECUs.
- Crossing interface: the connection between the gateway ECU and the CAN bus that the ECUs of the headlamp system share.

**Reference.** ISO/SAE 21434:2021, RQ-09-01 (item boundary).

<!-- guidance: item.functions -->

## Functions

What does the item do for the vehicle and the people in and around it?

List the functions at vehicle level, not the tasks of single components. Include what the item is meant to do outside normal driving, for
example during testing, production, maintenance or decommissioning. Each function is a starting point for a damage scenario: ask later
what happens if it fails, starts unexpectedly or behaves wrongly.

**Example.**

- Switch the low and high beam when the driver requests it.
- Switch the high beam off automatically when the camera detects an oncoming car.
- Switch the headlamps on for a test when a workshop requests it.

"The body control ECU sends a CAN message" does not belong here. It describes how a function is implemented.

**Reference.** ISO/SAE 21434:2021, RQ-09-01 (item functions) and note 2.

<!-- guidance: item.operational-environment -->

## Operational environment

Under which conditions is the item used, and who or what can reach it?

The boundary says which parts are connected. This field describes the surroundings that matter for cybersecurity:

- **Use:** the type of vehicle and the driving situations.
- **Connectivity:** wireless and wired connections of the vehicle through which the item can be reached, even indirectly.
- **Updates and service:** how software is updated and who has access in a workshop.
- **Assumptions:** protection that you expect from other systems. Say so if it is not confirmed.

**Example.** Passenger car, driven by day and night. The navigation ECU has cellular and Bluetooth connections and reaches the vehicle CAN
bus through the gateway ECU. Workshops connect diagnostic devices to the OBD-II connector. Assumption: the gateway ECU filters messages
from the navigation ECU; this is not confirmed yet.

**Reference.** ISO/SAE 21434:2021, RQ-09-02 (operational environment).

<!-- guidance: item.unstructured-definition -->

## Item definition (unstructured)

Do you already have an item definition in another document?

Paste its text here to keep the original wording. Still fill in **Boundary**, **Functions** and **Operational environment**: Taramisu does
not copy anything between this field and the others. Leave the field empty if you write the definition directly in Taramisu.

**Example.** The item definition chapter of an existing concept document for the headlamp system.

**Reference.** ISO/SAE 21434:2021, WP-09-01.

<!-- guidance: item.cybersecurity-specifications -->

## Cybersecurity specifications

Which cybersecurity requirements or controls are already specified for the item or component?

Summarise them or name the document and its version. This field is optional, but it matters most for the scope type **Component** and for
assessments during product development. It helps you avoid rating an attack without considering the controls that are already planned.

**Example.** "Headlamp commands on the CAN bus carry a message authentication code (headlamp security specification, version 1.2)."

**Reference.** ISO/SAE 21434:2021, WP-10-01.

<!-- guidance: item.architectural-design -->

## Architectural design

How are the parts inside the boundary connected, and what do they exchange?

Describe the components, the data that flows between them and the technology used. Include the parts that store or process something
valuable. You will use this description to find assets and to work out the steps of an attack path. During the concept phase, a
preliminary architecture is enough.

**Example.** The headlamp switch is wired to the body control ECU. The body control ECU sends the lamp request (low, high or off) to the
power switch actuator, which powers the LED lamps. The camera ECU tells the actuator whether there is an oncoming car.

**Reference.** ISO/SAE 21434:2021, RQ-09-01 (preliminary architecture). Taramisu does not mark the field as required, but the standard
requires this information for an item.

## Check your definition

Before you continue, check that:

- every component you mention is either inside or outside the boundary;
- every connection between inside and outside is listed as a crossing interface;
- the functions describe effects on the vehicle and not the implementation;
- open assumptions are marked as such.

Next, identify the [assets](assets.md) of the item.

## About the references

The references name the part of ISO/SAE 21434:2021 that a field relates to. The explanations are written in our own words and do not
replace the standard. Filling in every field does not prove conformity. See also the [TARA context](../concepts/tara.md).
