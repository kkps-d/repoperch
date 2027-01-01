# RepoPerch documentation

[Project home](../README.md) · [Roadmap](../ROADMAP.md) · [Specification](../SPEC/README.md)

## Run RepoPerch

- [Local setup](local.md) covers prerequisites, the development and production servers, repository discovery, linked worktrees and environment variables.
- [LAN deployment](deployment.md) covers the Docker gateway, certificate trust, native agent pairing, service installation, backups and upgrades.

## Review Git changes

- [Review a checkout](review.md#review-a-checkout) to inspect live edits, search history, trace a line or compare revisions.
- [Compare clones](review.md#compare-clones) to link checkouts and inspect branch differences across machines.
- [Supported repositories and limits](review.md#boundaries) explains Git configuration restrictions, history depth and file preview limits.

## Develop and test

- [Development checks](development.md) covers type checking, Git integration tests and browser tests.
- [Frontend architecture](../SPEC/frontend.md) and [backend organization](../SPEC/backend-refactor.md) describe the codebase.
- [Release checks](../SPEC/acceptance.md) list the scenarios to verify before shipping.
