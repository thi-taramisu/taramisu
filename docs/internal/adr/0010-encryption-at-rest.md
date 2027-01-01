# ADR 0010: Encryption at rest

- Status: Proposed
- Issue: #419
- Related: #491 (AI connections with stored keys), #309 (production deployment),
  [encrypted data volume](../../../deploy/README.md#encrypted-data-volume-once-as-root) (setup and unlocking)

## Context

The course requires that data on the server is encrypted. On a host, the stack stores:

- project data, versions and audit events in PostgreSQL, attachments in SeaweedFS, accounts in the Authentik database
  (Docker volumes under `/var/lib/docker`),
- container layers, into which a container may write outside its volumes (`/var/lib/containerd`, as Docker uses the
  containerd image store),
- the checkout with the secrets in `iam/.env` and `storage/.env` (`/opt/taramisu`),
- backups of the databases and of the object storage.

Encryption at rest protects copies of the disk that are not in use: a disk image or a snapshot without memory, a replaced or
decommissioned disk, a backup or database dump that ends up in the wrong place. It does not protect a running host: whoever
controls the API, the database, root on the host, or the memory of the running VM (which the hoster can read) sees the data in
plain text. Access control, network segmentation ([architecture overview](../architecture/architecture-overview.md)) and the
audit history ([audit and logging](../architecture/audit.md)) cover that.

## Options

1. **Full disk encryption of the VM**, root file system included. Needs a reinstall of the VM.
2. **An encrypted data volume** (LUKS2) for everything the stack stores. Covers every service without changes to them.
3. **Transparent data encryption in PostgreSQL.** Not available in community PostgreSQL 17 (`pg_tde` exists only in the Percona
   distribution), and it would cover only the database.
4. **Field-level encryption of project content** in the API.
5. **Application-level encryption of stored secrets only**, such as the keys of AI connections.

## Decision

Options 2 and 5, together with encrypted backups.

- **Data volume.** One LUKS2 volume (AES-XTS with a 512-bit key) holds `/var/lib/docker`, `/var/lib/containerd` and
  `/opt/taramisu`. Bind mounts keep all paths unchanged, so Compose files, scripts, sudoers rules and systemd units stay as
  they are. Swap and crash dumps (of processes and of the kernel) on the root disk are turned off, because they could hold
  memory in plain text. LUKS keeps the data confidential; it does not detect changes to the disk.
- **No field-level encryption of project content.** The API needs the plain text for search ([ADR 0005](0005-backend-search.md)),
  risk calculation, export and the assistant, so the key would have to be in the API. It would not help against a compromised
  API, but it would break search, sorting and indexes.
- **Backups** of the databases and the object storage are encrypted with [age](https://age-encryption.org) for the public
  keys of the team, and never written in plain text, not even temporarily. The host only has public keys, so it can write
  backups but not read them. Since anyone with the public keys can create a backup, keep a checksum of each backup apart from
  it and compare it before a restore. New keys are post-quantum keys (`age-keygen -pq`, age 1.3 or newer), because backups
  are kept for a long time and copied off the host, where they could be stored now and decrypted once quantum computers can
  break today's key exchange. age does not mix post-quantum and classic recipients, so all recipients switch at the same time.
- **Stored secrets** (keys of AI connections, #491) are encrypted by the application with AES-256-GCM and a versioned master
  key that only the LLM service holds: a random 96-bit nonce per encryption, and the record's ID and the key version as
  associated data, so an encrypted key cannot be copied to another record. Each value records the algorithm and the key
  version, so a rotation or a later change of algorithm re-encrypts the values. The API never returns or logs a key. The
  details belong to #491.

AES-256 stays secure against quantum computers; only the asymmetric key exchange (X25519 in age) needs the post-quantum variant.

### Unlocking after a reboot

The volume is open while the host runs; a crashed container or a restarted Docker daemon needs nothing. Only a reboot of the
VM locks it:

- **With a virtual TPM**, `systemd-cryptenroll` adds a TPM key slot, and the volume opens at boot without anyone. It is not
  bound to measurements of the kernel, so kernel updates do not block the boot. A copy of the disk alone cannot be opened,
  but whoever can boot this VM or copy it together with its TPM state, such as the hoster, can. TPM mode trades that for an
  unattended boot; if the hoster is part of the threat model, use the passphrase.
- **Without a TPM**, an admin opens the volume over SSH with the passphrase; Docker and the update timer wait until then, and
  the stack starts again by itself.
- Other automatic methods, such as a Tang server or a key that the hypervisor passes in at boot, are equivalent to the TPM if
  the key stays off the VM's disk. A key file on the same disk is not used: a snapshot of the VM would contain both the key
  and the data.

The dev VM uses a virtual TPM, which the hoster added for this (KVM with BIOS boot), and keeps the passphrase for recovery.
Other hosts choose by what their hoster offers; the [deployment guide](../../../deploy/README.md#other-ways-to-unlock) lists
what changes for another method.

### Key handling

| Key | Where | Who | Rotation | If it is lost |
| --- | --- | --- | --- | --- |
| Volume passphrase | Team password manager, never on the host | At least two admins | Add a new one (`cryptsetup luksAddKey`), then remove the old slot. This does not change the volume key: if a passphrase or header backup leaks, or an admin with root access leaves, also change the volume key (`cryptsetup reencrypt`, works online) | Add a new one with another passphrase or the TPM slot; otherwise restore from backups |
| Volume TPM slot (only with a virtual TPM) | The VM's TPM | Nobody directly | `systemd-cryptenroll --wipe-slot=tpm2 --tpm2-device=auto --tpm2-pcrs=` | Use the passphrase |
| Volume header backup | Off the host, next to the passphrase | Admins | Make a new one after every key slot change and delete the old one, which still opens with the old key slots | Only needed if the header on the disk is damaged; it does not replace a lost passphrase |
| Backup private keys (age) | With each admin, plus one offline key in the password manager | The key's owner | Add the new public key, remove the old one; older backups expire with the retention | Any other recipient can decrypt |
| Master key for stored secrets (#491) | Only the LLM service, as a secret file on the data volume; a separate copy in the password manager | Nobody in daily work | New version, re-encrypt, remove the old version | All stored AI keys have to be entered again |

The dev VM differs from this table: the team has no shared password manager, so one person, the maintainer of the deployment,
keeps the passphrase and the header backup offline. This is accepted for the dev VM only. If the TPM fails and that person is
not available, its data is lost. Production (#309) needs a shared place and at least two admins.

## Consequences

- New hosts (production, #309) create the volume before the first deployment; the dev VM was migrated once. Both follow the
  [deployment guide](../../../deploy/README.md#encrypted-data-volume-once-as-root).
- Without automatic unlocking, the stack stays down after a reboot until an admin opens the volume.
- Losing all passphrases and every automatic unlock slot, or a damaged header without a header backup, loses the data on the host; only
  backups help then.
- Some data stays on the root disk, which is accepted:
  - The system journal with the logs of all containers. The API's logs carry no project data
    ([audit and logging](../architecture/audit.md#principles)), but PostgreSQL logs values of failed statements, and Authentik
    logs user names, e-mail addresses and IP addresses. The journal's retention limits how long they stay.
  - Caddy's TLS key. A copy of it cannot decrypt recorded traffic, as TLS negotiates a new key per connection, but it allows
    impersonating the site until the certificate expires; after a leak, revoke the certificate and get a new one.
- On a migrated host, copies made before the migration (hoster snapshots, backups) and the free blocks of the root disk may
  still hold the old data in plain text. Overwriting free space is only best effort on a virtual disk, so for real data also
  change the secrets in `iam/.env` and `storage/.env` afterwards. Encrypting before the first deployment avoids this.
- The cost is small: the CPU encrypts with AES instructions, and the services do not change.
