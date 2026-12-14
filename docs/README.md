# tstlai Documentation

Welcome to the tstlai documentation.

## Getting Started

| Guide                                           | Description                      |
| :---------------------------------------------- | :------------------------------- |
| [Installation](getting-started/installation.md) | Install tstlai via npm/pnpm/yarn |
| [Quick Start](getting-started/quick-start.md)   | Zero to translated in 5 minutes  |

## Framework Guides

| Guide                                               | Description                                   |
| :-------------------------------------------------- | :-------------------------------------------- |
| [Browser streaming](guides/browser-streaming.md)    | Live-updating pages with plain HTML or React  |
| [Next.js Integration](guides/nextjs-integration.md) | App Router, Auto-Translate, Page Translations |
| [Express / Node.js](guides/frameworks.md)           | Middleware for server-rendered apps           |
| [Caching](guides/caching.md)                        | Redis and in-memory caching strategies        |
| [CLI Generate](guides/cli-generate.md)              | Generate translation files from source JSON   |
| [Security](guides/security.md)                      | API protection, XSS, and best practices       |

## API Reference

| Reference                             | Description                             |
| :------------------------------------ | :-------------------------------------- |
| [Configuration](api/configuration.md) | `Tstlai` class, configuration options   |
| [Integrations](guides/frameworks.md)  | Framework-specific adapters and helpers |

## Quick Links

- **Fastest setup:** [Auto-Translate](getting-started/quick-start.md) — 2 minutes, zero refactoring
- **No JSON files:** [Page Translations](guides/nextjs-integration.md#4-method-b-page-translations-fine-grained-control)
- **Migrating from next-intl:** [JSON Adapter](guides/nextjs-integration.md#5-method-c-json-adapter-seo--next-intl-migration)
- **Static generation:** [CLI Generate](guides/cli-generate.md) — Generate all translations at build time

## Maintenance

- [Package validation and releases](guides/maintenance.md) — entry points, compatibility tests, dependency updates, and npm publishing.
