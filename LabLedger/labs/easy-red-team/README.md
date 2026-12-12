# Easy Red Team Lab: The Forgotten Backup

**Idea:** An authorized review of a fictional training portal finds an old backup in its public web folder. Follow the evidence trail, confirm what the backup exposes, and write a clear finding with practical remediation.

**Level:** Easy · **Time:** 15–25 minutes · **Mode:** Offline, artifact-based simulation

This exercise uses only the text files in `evidence/`. It starts no services and makes no network connections. The host, account names, logs, and training flag are fictional. The placeholder value is not a real credential.

## Scenario and scope

Your team has written authorization to assess the fictional **Northstar Portal** training environment. For this beginner exercise, the supplied evidence bundle represents the only in-scope system. Do not target real websites or use the placeholder value anywhere else.

Your goal is to determine whether an old backup creates a security risk, show the evidence that supports your conclusion, and recommend a fix. Find the training flag in the evidence bundle and submit it in the Labs page to mark the challenge solved.

## Start

From this directory, inspect the files with ordinary shell tools:

```sh
find evidence -maxdepth 3 -type f -print
grep -RniE 'backup|password|secret|export|websync' evidence
```

Read the relevant files with `cat`. No packages or setup are required.

## Tasks

1. Identify the assessment boundary and the clue that points to a backup.
2. Use the fictional access log to determine whether the backup was publicly retrievable.
3. Inspect the backup configuration. Decide whether the exposed value is a real secret or an intentionally fake training placeholder.
4. Find the flag in the supplied evidence: `FLAG{backup_trail_found}`.
5. Write a finding with a title, severity, status, description, evidence notes, and remediation. Be precise: the log is simulated evidence, and the placeholder itself is not a usable credential.

### Optional hints

<details>
<summary>Hint 1</summary>

Start with `evidence/ops/handoff.txt`, then search the app log for a request with a 200 response.

</details>

<details>
<summary>Hint 2</summary>

The simulated public path is `/assets/portal-backup-2026-11-28.zip`. The matching backup configuration is in `evidence/backup/`.

</details>

## Suggested LabLedger entry

- **Asset:** Northstar Portal (offline simulation)
- **Type:** CTF target
- **Environment:** Home lab
- **Finding:** Public backup exposes configuration data
- **Severity:** High
- **Status:** Open
- **Evidence:** The fictional access log records a successful `200` response for the backup path. The archive contains a configuration file with a clearly labeled training placeholder.
- **Remediation:** Remove backups from public web directories, deny access to backup paths, keep secrets in a managed secret store, and rotate any real credentials that may have been exposed.

The severity is a suggested starting point. Explain your own rating and avoid claiming that this exercise's placeholder can authenticate anywhere.

<details>
<summary>Answer key (spoilers)</summary>

The handoff note says a release backup may have been copied into the web tree. `evidence/app/access.log` records a successful request for `/assets/portal-backup-2026-11-28.zip`. The matching file in `evidence/backup/` contains a training-only placeholder. This supports a finding about public exposure of a backup and configuration data; it does **not** prove a real credential was disclosed. The provided training flag is in `evidence/exports/flag.txt`.

Good remediation removes the archive from the web root, blocks backup paths at the web server, prevents secrets from entering backups where possible, and rotates any genuine secrets after investigating exposure.

</details>
