---
title: "Headlamp system: threat and risk"
sidebar_label: Threat and risk
sidebar_position: 3
---

See how a threat scenario of the headlamp system is described, how one of its attack paths is rated and which risk results.

## Describe the threat scenario

The damage scenario "Headlamp turns off while driving at night" is linked to the asset "Headlamp on/off command" with integrity. This is
the result of [Describe threat scenarios](../user-guide/describe-threat-scenarios.md):

| Field | Entry |
| --- | --- |
| Name | Spoofed headlamp command on the CAN bus |
| Cause of compromise | Spoofing of CAN messages |
| Elicitation | STRIDE |
| Technical notes | The attacker needs access to the vehicle CAN bus behind the gateway. |
| Linked damage scenario | Headlamp turns off while driving at night |
| Target | Headlamp on/off command, integrity |

## Describe and rate an attack path

The attack path "Malicious device on the OBD-II connector" has three steps:

1. Plug a malicious device into the OBD-II connector.
2. Send diagnostic messages through the gateway ECU to the vehicle CAN bus.
3. Send forged headlamp commands, which the power switch actuator accepts.

This is the result of [Describe and rate attack paths](../user-guide/rate-attack-paths.md):

| Factor | Option | Points |
| --- | --- | --- |
| Elapsed time | ≤1 month | 4 |
| Specialist expertise | Expert | 6 |
| Knowledge of the item | Restricted | 3 |
| Window of opportunity | Moderate | 4 |
| Equipment | Standard | 0 |
| **Sum** | **Medium feasibility** | **17** |

## Review the risk

This is the result of [Review the risk](../user-guide/review-risk.md):

| Category | Impact | Risk value |
| --- | --- | --- |
| Safety | Severe | 4 |
| Financial | Omitted | None |
| Operational | Major | 3 |
| Privacy | Negligible | 1 |

The highest risk is 4. It comes from the safety impact and the attack path through the OBD-II connector.
