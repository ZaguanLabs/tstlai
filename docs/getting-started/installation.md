# Installation

Use a maintained Node LTS release. On Node 20, install 20.19 or newer for
compatibility with strict engine checks in the HTML parser dependency tree.

```bash
npm install tstlai
```

Or using your preferred package manager:

```bash
pnpm add tstlai
# or
yarn add tstlai
```

## Peer Dependencies

The server package installs `node-html-parser`, `ioredis`, `openai` and `@anthropic-ai/sdk`.

The [standalone browser client](../guides/browser-streaming.md) works without React.
For the **Next.js Client Integration** (`tstlai/client`), install React and React DOM.

```bash
npm install react react-dom
```

## TypeScript Support

tstlai is written in TypeScript and ships with type definitions included. No `@types/tstlai` package is required.

## CLI Usage

After installation, you can use the CLI to generate translation files:

```bash
# Using npx (no global install needed)
npx tstlai generate -i locales/en.json -o locales/ -l es,fr,de

# Or if installed globally
tstlai generate -i locales/en.json -l es,fr
```

See the [CLI Generate Guide](../guides/cli-generate.md) for full documentation.
