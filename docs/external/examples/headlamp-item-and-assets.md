---
title: "Headlamp system: item and assets"
sidebar_label: Item and assets
sidebar_position: 1
---

See how the headlamp system of a passenger car is defined as an item and how one of its assets is recorded.

## Define the item

This is the result of [Define an item](../user-guide/define-item.md):

| Field | Entry |
| --- | --- |
| Name | Headlamp system |
| Scope type | Item (item definition, WP-09-01) |
| Lifecycle phase | Concept |
| Boundary | Inside: headlamp switch, body control ECU, camera ECU, power switch actuator, LED lamps. Outside: gateway ECU, navigation ECU, OBD-II connector, other ECUs. Crossing interface: connection between the gateway ECU and the CAN bus of the headlamp system. |
| Functions | Switch the low and high beam on request. Switch the high beam off when the camera detects an oncoming car. Switch the headlamps on for a workshop test. |
| Operational environment | Passenger car, driven by day and night. Reachable from the navigation ECU and the OBD-II connector through the gateway ECU. Assumption, not confirmed: the gateway ECU filters messages from the navigation ECU. |
| Architectural design | The body control ECU reads the headlamp switch and sends the lamp request to the power switch actuator, which powers the LED lamps. |

## Identify an asset

The function "Switch the low and high beam on request" depends on a command between two ECUs. This is the result of
[Identify assets](../user-guide/identify-assets.md):

| Field | Entry |
| --- | --- |
| Name | Headlamp on/off command |
| Identification source | Item definition |
| Description | Request from the body control ECU to the power switch actuator that switches the low beam on or off. |
| Confidentiality | Not ticked: anyone can see whether the headlamps are on. |
| Integrity | Ticked: a forged command switches the headlamps off while driving. |
| Availability | Ticked: a blocked command leaves the headlamps off when the driver wants to set off. |

## What follows from it

The properties lead to two different damage scenarios:

- **"Headlamp turns off while driving at night"** is linked with integrity only. A forged command is needed to switch the headlamps off.
- **"Vehicle cannot be driven at night"** is linked with integrity and availability. A forged command and a blocked command can both keep
  the headlamps off while the car is parked.
