---
title: Schadensszenarien
sidebar_position: 5
---

Hier erfährst du, was die Felder eines Schadensszenarios bedeuten und wie du Assets verknüpfst.
Eine Anleitung findest du unter [Schadensszenarien beschreiben](/user-guide/describe-damage-scenarios.md).

<!-- guidance: damage-scenario -->

## Schadensszenario beschreiben

Ein Schadensszenario beschreibt die Folgen für Menschen, wenn ein Asset eine Cybersicherheitseigenschaft verliert.
Es verbindet eine Funktion des Items mit den Auswirkungen auf Fahrer, Mitfahrer und andere Verkehrsteilnehmer.

Beginne mit der betroffenen Fahrzeugfunktion. Beschreibe, was sich für die Menschen im Fahrzeug und in der Umgebung ändert.
Wie ein Angreifer den Schaden verursacht, gehört ins Bedrohungsszenario.

**Beispiel.** „Das Abblendlicht fällt nachts während der Fahrt aus“ ist ein Schadensszenario.
„Gefälschter Scheinwerferbefehl auf dem CAN-Bus“ beschreibt einen Angriff.

**Referenz.** ISO/SAE 21434:2021, Abschnitt 15.3 (RQ-15-01, WP-15-01).

## Pflichtfelder

Nur der Name ist erforderlich. Ohne verknüpftes Asset erscheint das Szenario im Item unter **Nicht zugeordnet**.

<!-- guidance: damage-scenario.name -->

## Name

Was passiert und in welcher Situation?

Benenne die Auswirkung und die Fahrsituation in wenigen Worten. Derselbe Ausfall kann im Stand harmlos und während der Fahrt
gefährlich sein. Lege bei deutlich unterschiedlichen Folgen zwei Szenarien an.

**Beispiel.** „Das Abblendlicht fällt nachts während der Fahrt aus“ ist genauer als „Scheinwerferproblem“.

<!-- guidance: damage-scenario.functionality-relation -->

## Bezug zur Funktion des Items

Welche Funktion fällt aus oder verhält sich falsch? Welche Folgen hat das?

Wähle eine Funktion aus der Item-Definition. Beschreibe, ob sie fehlt, unerwartet startet oder fehlerhaft arbeitet.

**Beispiel.** „Das Abblendlicht schaltet sich trotz Anforderung des Fahrers aus. Die Fahrbahn vor dem fahrenden Fahrzeug bleibt dunkel.“

**Referenz.** ISO/SAE 21434:2021, Abschnitt 15.3.2, Anmerkung 1 zu RQ-15-01.

<!-- guidance: damage-scenario.road-user-harm -->

## Schaden für Verkehrsteilnehmer

Wer könnte unter welchen Fahrbedingungen zu Schaden kommen?

Berücksichtige alle Verkehrsteilnehmer. Neben Verletzungen kommen finanzielle Verluste, der Ausfall des Fahrzeugs und
Verletzungen der Privatsphäre infrage. Beschreibe eine realistische Folge, die du anschließend [bewerten](/reference/impact-rating.md) kannst.

**Beispiel.** Fallen die Scheinwerfer auf einer unbeleuchteten Straße aus, erkennt der Fahrer einen Fußgänger womöglich zu spät
zum Bremsen. Halte auch den möglichen Schaden für den Fußgänger fest.

**Referenz.** ISO/SAE 21434:2021, Abschnitt 15.3.2, Anmerkung 1 zu RQ-15-01.

<!-- guidance: damage-scenario.assets -->

## Assets und betroffene Eigenschaften

Welches Asset muss kompromittiert werden und welche Eigenschaft geht dabei verloren?

Verknüpfe die Assets im Reiter für Beziehungen. Wähle mit **C**, **I** und **A** nur die Eigenschaften aus, deren Verlust genau
diesen Schaden verursacht. Pro Asset muss mindestens eine Eigenschaft ausgewählt bleiben. Du kannst mehrere Assets verknüpfen.
Ein Asset kann zu mehreren Schadensszenarien führen.

Fehlt ein Asset, gehört es zu einem anderen Item oder hat noch keine Cybersicherheitseigenschaft. Aktiviere fehlende Eigenschaften
zuerst in der Definition des Assets. Ein Bedrohungsszenario kann nur auf die hier verknüpften Eigenschaften abzielen.

**Beispiel.** Ein gefälschter Ausschaltbefehl während der Fahrt verletzt die Integrität des Scheinwerferbefehls.
Ein blockierter Einschaltbefehl vor Fahrtbeginn führt zu einem anderen Szenario, „Nachtfahrt nicht möglich“.
Dafür sind Integrität und Verfügbarkeit relevant.

**Referenz.** ISO/SAE 21434:2021, RQ-15-02.
