# Decisions

Choices made during implementation that the [concept](CONCEPT.md) leaves open, and deviations from it.

| #   | Decision                                                                 | Why                                                 |
| --- | ------------------------------------------------------------------------ | --------------------------------------------------- |
| 1   | GitHub Actions are pinned to commit SHAs, with the version in a comment. | Tags can be moved; SHAs cannot.                     |
| 2   | CI runs on every branch; only `main` deploys.                            | Feature branches get the same checks.               |
| 3   | The CSP is injected at build time only.                                  | Vite's dev server needs inline code for hot reload. |

## Open questions

- **Branch and deployment:** the first commits live on a feature branch because the repository was empty and had no `main`. GitHub Pages must be enabled once by the owner (Settings → Pages → Source: GitHub Actions).
