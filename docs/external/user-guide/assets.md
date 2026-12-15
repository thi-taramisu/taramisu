---
title: Assets
sidebar_position: 5
---

<!-- guidance: asset -->

## What an asset is

An asset is something in or around the item that is worth protecting, for example a message, firmware, a key or stored personal data.
It matters for the assessment because harm can follow if someone reads it, changes it or makes it unavailable.

The item is the whole system that you assess. Assets are the individual things of value that belong to it.

To find assets, go through the item definition and ask for each function and interface:

- Which data or commands does it depend on?
- Which software and keys does it use?
- What could an attacker misuse, change or block?

**Example.** The "Headlamp system" is the item. Its assets include the "Headlamp on/off command" and the "Body control ECU firmware".

**Reference.** ISO/SAE 21434:2021, clause 15.3 (asset identification, RQ-15-02).

## Create and complete an asset

You need an item first. See [Item definition](item-definition.md).

1. Select **New → Asset**, or add the asset on the **Assets** tab of the item.
2. Enter a name, check the item it belongs to and tick the cybersecurity properties you already know.
3. Select **Create & open**.
4. Complete the fields on the **Definition** tab and select **Save**.

Only the name is required. If Taramisu shows **Similar existing**, check whether the asset is already there before you create it again.

<!-- guidance: asset.name -->

## Name

What exactly is worth protecting?

Name the thing itself, not the threat or the damage. Choose a level of detail at which the same properties apply to the whole asset. If
two parts need different protection, create two assets.

**Example.** "Headlamp on/off command". "CAN bus" is too broad because it carries many different messages. "Manipulated headlamp" describes
a consequence, not an asset.

<!-- guidance: asset.identification-source -->

## Identification source

How did you find this asset?

- **Item definition:** you found it in the boundary, functions or architecture of the item.
- **Impact rating:** you started from a possible harm and asked what has to be compromised to cause it.
- **Derived from threat scenario:** you started from a known threat and asked what it targets.
- **Catalogue:** it comes from a list of typical assets, for example from your organisation.

All four ways are valid, and you can combine them in one assessment. The field is optional. It helps reviewers see where your list of
assets comes from and which approach you have not used yet.

**Example.** The headlamp on/off command follows from the function "Switch the low and high beam", so its source is **Item definition**.

**Reference.** ISO/SAE 21434:2021, clause 15.3.2, note 2 to RQ-15-02.

<!-- guidance: asset.description -->

## Description

What is the asset, where is it, and why is it valuable?

Name the component that stores, sends or processes it and the function that depends on it. One or two sentences are usually enough.

**Example.** "Request from the body control ECU to the power switch actuator that switches the low beam on or off. The driver depends on it
to see the road at night."

<!-- guidance: asset.properties -->

## Cybersecurity properties

Which properties of this asset must be protected because their loss could cause harm?

Tick a property only if you can describe a harmful consequence of losing it. An asset can have one, two or all three:

- **Confidentiality (C):** only authorised people and systems can read it.
- **Integrity (I):** it is correct and cannot be changed or forged unnoticed.
- **Availability (A):** it is there and usable when it is needed.

Use the description next to a ticked property to note why it matters for this asset.

**Example.** For the headlamp on/off command, integrity and availability are ticked. Its confidentiality is not, because anyone can see
whether the headlamps are on.

**Reference.** ISO/SAE 21434:2021, RQ-15-02. The resulting assets and their properties are recorded as WP-15-02.

<!-- guidance: asset.confidentiality -->

## Confidentiality (C)

What happens if someone reads the asset who should not?

This is often relevant for personal data, keys, passwords and confidential know-how.

**Example.** A diagnostic key is read from an ECU. The attacker can now open protected diagnostic sessions.

<!-- guidance: asset.integrity -->

## Integrity (I)

What happens if the asset is changed, replaced or forged?

This is often relevant for commands, sensor values, firmware and configuration data.

**Example.** A forged headlamp command switches the low beam off while the car is moving.

<!-- guidance: asset.availability -->

## Availability (A)

What happens if the asset is missing, blocked or too late?

This is often relevant for messages and functions that the vehicle needs while driving.

**Example.** The CAN bus is flooded with messages while the car is parked. The command to switch on the low beam does not arrive, the
headlamps stay off, and the car cannot be driven at night.

## How the properties are used later

Ticking a property does not create a damage scenario. It makes the property available for the next steps:

1. **Asset:** tick the property on the **Definition** tab and save.
2. **Damage scenario:** on the asset's **Relations** tab, select **Add damage scenario**. A new link starts with all properties of the
   asset. Use the **C**, **I** and **A** buttons to keep only those whose loss leads to this damage. At least one must stay selected.
3. **Threat scenario:** once a threat scenario is linked to that damage scenario, it can target the linked property of the asset.

You cannot untick a property while it leads to a damage scenario. Remove the link on the **Relations** tab first.

## Complete example

| Field | Entry |
| --- | --- |
| Name | Headlamp on/off command |
| Identification source | Item definition |
| Description | Request from the body control ECU to the power switch actuator that switches the low beam on or off. |
| Confidentiality | Not ticked |
| Integrity | Ticked: a forged command switches the headlamps off while driving. |
| Availability | Ticked: a blocked command leaves the headlamps off when the driver wants to set off. |

The properties can lead to different damage scenarios:

- **"Headlamp turns off while driving at night"** is linked with integrity only. A forged command is needed to switch the headlamps off.
- **"Vehicle cannot be driven at night"** is linked with integrity and availability. A forged command and a blocked command can both keep
  the headlamps off while the car is parked.

The references on this page follow the same rules as those for the [item definition](item-definition.md#about-the-references).
