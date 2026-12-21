---
title: "Headlamp system: damage and impact"
sidebar_label: Damage and impact
sidebar_position: 2
---

See how a damage scenario of the headlamp system is described and how its impact is rated.

## Describe the damage scenario

The asset "Headlamp on/off command" is the request from the body control ECU to switch the low beam on or off. This is the result of
[Describe damage scenarios](../user-guide/describe-damage-scenarios.md):

| Field | Entry |
| --- | --- |
| Name | Headlamp turns off while driving at night |
| Relation to item functionality | The low beam switches off although the driver has requested it. The road ahead is no longer lit. |
| Harm to road user | The driver sees the road, other road users and obstacles too late. A collision can injure or kill people. |
| Linked asset | Headlamp on/off command, with integrity |

## Rate the impact

This is the result of [Rate the impact](../user-guide/rate-impact.md):

| Category | Level | Rationale |
| --- | --- | --- |
| Safety | Severe | Severity S3 from the hazard analysis of the headlamp system. |
| Financial | Omitted | A collision also causes financial loss, but this is less critical than possible fatal injuries. |
| Operational | Major | The low beam, an important function, is lost while driving. |
| Privacy | Negligible | No personal data is involved. |

## What follows from it

Safety has the highest level. The next step is to describe the threat scenarios that can lead to this damage, for example a forged headlamp
command.
