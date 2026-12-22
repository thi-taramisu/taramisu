---
title: Project tree
sidebar_position: 2.5
---

Look up what the project tree shows, where an element appears and which links you can make by dragging. To work with
it, see [Work in the project tree](../user-guide/work-in-the-project-tree.md).

## Order of the tree

The tree under **Project elements** follows the links of the assessment:

| Level | Element | Appears below |
| --- | --- | --- |
| 1 | Item | The project |
| 2 | Asset | Its item |
| 3 | Damage scenario | Each asset it is linked to |
| 4 | Threat scenario | Each damage scenario it is linked to |
| 5 | Attack path | Each threat scenario it is linked to |

An element linked to several parents appears below each of them. It is still one element: a change on one position
shows on all of them.

Branches start collapsed. The path to the open element stays expanded.

## Unassigned

**Unassigned** lists the elements of an item that have no link to a parent yet, grouped by type. The number shows how
many there are. The section appears only while the item has such elements.

A new element without links lands in **Unassigned**. It leaves the section as soon as you link it to a parent, by
dragging or on its **Relations** tab. Elements linked below an unassigned element stay below it.

## Breadcrumbs

The breadcrumbs above an element show the path from its item to the element, including an **Unassigned** step where
the path passes through that section. Select a step to open that element.

An element with several parents has several paths. Choose one with **Select hierarchy path** (the arrow next to the
breadcrumbs). The tree highlights the position of the chosen path.

## Links by dragging

You can drop an element on a parent of the next level up in the same item:

| Dragged element | Valid target |
| --- | --- |
| Damage scenario | Asset with at least one C / I / A property |
| Threat scenario | Damage scenario |
| Attack path | Threat scenario |

While you drag, valid targets are highlighted. You cannot drop on a parent the element is already linked to, or on an
element of another item. Hold the element over a collapsed branch for a moment to open it.

- A dropped damage scenario is linked with all C / I / A properties of the asset. Change them on its **Relations** tab.
- The drop adds a link and keeps the existing ones. If you dragged the element from below a parent, the message offers
  **Move**, which removes the link to that parent.
- **Undo** in the message restores the links as they were before the drop.
- If the link cannot be saved, the links stay unchanged and an error message appears.

Dragging is not the only way to link: every linkable element has a **Relations** tab.

## Deleting by dragging

While you drag any element, including items and assets, a **Delete** zone appears at the bottom of the window. Dropping
on it opens the confirmation of that element; nothing is deleted before you confirm.

- Deleting an item deletes everything in it.
- An element linked to several parents is deleted below all of them. To remove only one link, use its **Relations** tab.
- If you delete the element that is open, its item opens instead.

## Keyboard

| Key | Action |
| --- | --- |
| Up / Down | Previous or next row |
| Home / End | First or last row |
| Right | Expand the row, or move to its first child |
| Left | Collapse the row, or move to its parent |
| Enter | Open the element |

## Permissions

Linking and deleting need permission to edit the project. Without it, and in an archived project, nothing can be
dragged and **New** is disabled.
