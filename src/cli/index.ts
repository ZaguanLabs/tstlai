#!/usr/bin/env node
/**
 * tstlai CLI - Generate translation files from a source JSON
 *
 * Usage:
 *   npx tstlai generate -i messages/en.json -o messages/ -l es,fr,de,ja
 *   npx tstlai generate --input locales/en.json --output locales/ --languages es_ES,fr_FR
 */

import { parseArgs } from 'node:util';
import { generateTranslations, GenerateOptions } from './generate';
export { generateTranslations, TranslationGenerationError } from './generate';
export type { GenerateOptions, ContextualString } from './generate';

const HELP_TEXT = `
tstlai - AI-powered translation file generator

USAGE:
  npx tstlai generate [options]

COMMANDS:
  generate    Generate translation files from a source JSON file

OPTIONS:
  -i, --input <file>       Source JSON file (required)
  -o, --output <dir>       Output directory for generated files (default: same as input)
  -l, --languages <list>   Comma-separated list of target languages (required)
                           Examples: es,fr,de or es_ES,fr_FR,de_DE
  -c, --context <text>     Translation context (e.g., "e-commerce website")
  -e, --exclude <terms>    Comma-separated terms to exclude from translation
  --api <name>             chat-completions (default), responses, or messages
  --model <id>             Override the configured model ID
  --prompt-only            Omit JSON format, temperature and reasoning options
  --flat                   Output flat JSON (no nested structure)
  --dry-run                Show what would be translated without calling the API
  -v, --verbose            Enable verbose output
  -h, --help               Show this help message

ENVIRONMENT VARIABLES:
  OPENAI_API_KEY           API key for Chat Completions or Responses
  OPENAI_MODEL             Model ID (OpenAI: gpt-5.4-mini, custom endpoint: gpt-5.2-mini)
  OPENAI_BASE_URL          Custom API base URL
  ANTHROPIC_API_KEY        API key for Messages
  ANTHROPIC_MODEL          Messages model ID (required unless --model is set)
  ANTHROPIC_BASE_URL       Custom Messages API base URL

EXAMPLES:
  # Generate Spanish and French translations
  npx tstlai generate -i locales/en.json -o locales/ -l es,fr

  # Generate with context for better translations
  npx tstlai generate -i messages.json -l de,ja -c "SaaS dashboard for developers"

  # Exclude brand names from translation
  npx tstlai generate -i en.json -l es -e "Acme Corp,ProductName"

  # Preview what would be translated
  npx tstlai generate -i en.json -l es --dry-run
`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      input: { type: 'string', short: 'i' },
      output: { type: 'string', short: 'o' },
      languages: { type: 'string', short: 'l' },
      context: { type: 'string', short: 'c' },
      exclude: { type: 'string', short: 'e' },
      api: { type: 'string', default: 'chat-completions' },
      model: { type: 'string' },
      'prompt-only': { type: 'boolean', default: false },
      flat: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      verbose: { type: 'boolean', short: 'v', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  // Show help
  if (values.help || positionals.length === 0) {
    console.log(HELP_TEXT);
    process.exit(0);
  }

  const command = positionals[0];

  if (command !== 'generate') {
    console.error(`Unknown command: ${command}`);
    console.log(HELP_TEXT);
    process.exit(1);
  }

  // Validate required options
  if (!values.input) {
    console.error('Error: --input (-i) is required');
    process.exit(1);
  }

  if (!values.languages) {
    console.error('Error: --languages (-l) is required');
    process.exit(1);
  }

  const api = values.api;
  if (api !== 'chat-completions' && api !== 'responses' && api !== 'messages') {
    console.error('Error: --api must be chat-completions, responses, or messages');
    process.exit(1);
  }
  const key = api === 'messages' ? 'ANTHROPIC_API_KEY' : 'OPENAI_API_KEY';
  if (!process.env[key] && !values['dry-run']) {
    console.error(`Error: ${key} environment variable is required`);
    process.exit(1);
  }

  const options: GenerateOptions = {
    inputFile: values.input,
    provider: {
      type: api === 'messages' ? 'anthropic' : 'openai',
      api,
      model: values.model,
      ...(values['prompt-only']
        ? { structuredOutput: false, temperature: null, reasoningEffort: null }
        : {}),
    },
    outputDir: values.output,
    languages: values.languages.split(',').map((l) => l.trim()),
    context: values.context,
    excludedTerms: values.exclude?.split(',').map((t) => t.trim()),
    flatOutput: values.flat,
    dryRun: values['dry-run'],
    verbose: values.verbose,
  };

  try {
    await generateTranslations(options);
  } catch (error) {
    console.error('Error:', error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

if (require.main === module) void main();
