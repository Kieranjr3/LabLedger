# The Forgotten Backup — Player Brief

**Category:** Web · **Difficulty:** Easy · **Points:** 100 · **Estimated time:** 15–25 minutes

## Scope

This is an offline, artifact-based simulation. Review only the files included in `evidence/`. They describe a fictional training portal and contain no real credentials. No network activity or external target is part of this challenge.

## Objective

Trace the deployment clue to the simulated web access log. Determine whether a backup was publicly retrievable, inspect the supplied configuration, and write a finding that separates confirmed evidence from assumptions. Find the flag in the evidence bundle.

## Suggested starting commands

```sh
find evidence -maxdepth 3 -type f -print
grep -RniE 'backup|password|secret|export|websync' evidence
```

Submit a concise finding with a title, severity, impact, evidence, and remediation. Explain why the training placeholder is not proof that a real credential was exposed.
