# Contributing to ClipCash Backend

Thank you for your interest in contributing to `clips-backend`! This guide explains how to find bounty-eligible issues, claim them, and submit pull requests that meet our quality and review standards.

---

## 1. Bounty Labels

Bounty-eligible issues are tagged with specific GitHub labels so contributors can quickly identify rewarded tasks:

| Label | Meaning |
| :--- | :--- |
| `bounty` / `grantfox` | Issue is eligible for a bounty reward upon successful merge. |
| `good first issue` | Beginner-friendly task with well-defined scope. |
| `help wanted` | Open for community contributions. |
| `priority: high` / `critical` | Time-sensitive or high-impact issue. |
| `bug` / `enhancement` / `documentation` / `refactor` | Category of work expected in the PR. |

---

## 2. Eligibility Requirements

To be eligible for a bounty payout:
- The issue must be **open** and carry an active bounty/program label (e.g., `bounty` or `grantfox`).
- You must have a valid GitHub account and, if applicable, a connected payout profile/wallet on the bounty platform.
- Your submission must be original work that adheres to the repository's license and code of conduct.

---

## 3. How to Claim an Issue

1. Check the issue comments and assignees to ensure no one else is already assigned.
2. Leave a brief, clear comment on the issue explaining your proposed approach and asking to be assigned.
3. Wait for maintainer confirmation/assignment before investing heavy effort, or follow the repository's active contributor guidelines.

---

## 4. Pull Request (PR) Requirements

Every PR must meet the following criteria:
- **Focused Scope:** Only modify files directly relevant to the assigned issue. Avoid unrelated formatting or out-of-scope changes.
- **Issue Linking:** Include a standalone `Closes #<issue-number>` line in the PR description so GitHub automatically links and closes the issue on merge.
- **Local Verification:** Ensure all unit tests (`npm test`), typechecks, and linters pass locally before pushing.
- **Clean Commits:** Use clear, descriptive commit messages (e.g., Conventional Commits: `feat:`, `fix:`, `docs:`, `refactor:`).

---

## 5. Review Requirements

- Automated CI checks (build, lint, and tests) must be **100% green**.
- Maintainers will review your code for correctness, edge-case handling, security, and adherence to NestJS/TypeScript/Soroban best practices.
- Address any requested changes promptly and push updates to the same branch.

---

## 6. Completion Criteria

An issue is considered complete and eligible for bounty settlement only when:
1. All acceptance criteria / checklist items in the issue description are satisfied.
2. All CI checks pass without errors.
3. The PR is approved by a maintainer and **merged** into the target branch (`main`).
