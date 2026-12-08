---
title: Import and export
sidebar_position: 3
---

## Export a project

Open **Settings → General** in a project you can read and choose **Export project**.
The browser downloads a JSON file named after the project. It contains the project
and its server-side items and related records. Members, uploaded files and edits
held only in the workspace are excluded. The local example project has no server export.

## Import a project

On the project list, choose **Import project** and select a project JSON file
of up to 10 MiB, then confirm **Import project**. The server currently reads format version 1. Import creates a
new project with new record IDs and makes you its owner. The new project opens
automatically.

If the import fails, check the file format, version and size, then try again.
The server rejects the entire document if a record or reference is invalid.
