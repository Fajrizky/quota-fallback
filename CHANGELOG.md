# Changelog

All notable changes to this project will be documented in this file.

## [0.1.0] - 2026-12-31

### Added
- OpenCode Desktop GUI sidebar panel (`fallback`, contract `1.23`) with full-height layout and pinned action footer.
- Active routing card showing the current session model, status badge (`Active`, `Fallback`, `Busy`, `Offline`), and one-click **Restore** for the saved primary model.
- Ordered global fallback queue with drag-and-drop reordering, keyboard-accessible up/down/remove controls, and one-click direct switch per available row.
- Optional per-session **Auto-switch** toggle reacting only to normalized quota failure events (`provider.quota`, `provider.chatgpt-limit`, `provider.chatgpt-workspace-limit`) with a shared execution gate to prevent multi-window cascades.
- Custom `currentColor` SVG icons (`arrows-left-right`, `chevron-up`, `chevron-down`).
- Unit and integration test suites covering routing validation, policy logic, execution gating, and full panel/controller lifecycle.
- GitHub Actions CI workflow and package manifest verifier.
