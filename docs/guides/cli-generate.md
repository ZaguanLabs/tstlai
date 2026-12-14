# CLI: Generate Translation Files

The `tstlai generate` command creates translation files from a source JSON file. This is perfect for:

- **Static sites** - Generate all translations at build time
- **Mobile apps** - Create language bundles for iOS/Android
- **CI/CD pipelines** - Automate translation updates
- **Cost optimization** - Translate once, use everywhere

## Quick Start

The command exits with a nonzero status if any requested language fails, while
keeping successfully generated language files. Existing files for failed
languages remain untouched. Successful files are replaced atomically, and the
command refuses to overwrite its source JSON file. The programmatic
`generateTranslations()` API rejects with `TranslationGenerationError`, whose
`completed` and `failures` properties describe the partial result.

```bash
# Set your API key
export OPENAI_API_KEY=sk-...

# Generate Spanish and French translations
npx tstlai generate -i locales/en.json -o locales/ -l es,fr
```

This creates:

- `locales/es_ES.json`
- `locales/fr_FR.json`

## Command Reference

```
npx tstlai generate [options]

OPTIONS:
  -i, --input <file>       Source JSON file (required)
  -o, --output <dir>       Output directory (default: same as input)
  -l, --languages <list>   Target languages, comma-separated (required)
  -c, --context <text>     Translation context for better results
  -e, --exclude <terms>    Terms to keep untranslated
  --api <name>             chat-completions (default), responses, or messages
  --model <id>             Override the configured model ID
  --prompt-only            Omit JSON format, temperature and reasoning options
  --flat                   Output flat JSON structure
  --dry-run                Preview without API calls
  -v, --verbose            Show detailed output
  -h, --help               Show help
```

## Examples

### Basic Usage

```bash
# Single language
npx tstlai generate -i messages/en.json -l es

# Multiple languages
npx tstlai generate -i messages/en.json -l es,fr,de,ja,zh
```

### Choose a provider API

Set the matching environment variables below. Chat Completions remains the default.
Use the exact model ID registered by your provider.

```bash
npx tstlai generate -i messages/en.json -l de --api responses
npx tstlai generate -i messages/en.json -l nb --api messages
npx tstlai generate -i messages/en.json -l es --model vendor/model-id --prompt-only
```

`--prompt-only` leaves JSON formatting to the prompt for endpoints with limited
parameter support. The CLI still validates the translation array and fails on
malformed output. Use `--dry-run` to preview without credentials or network calls.

### With Context (Recommended)

Providing context dramatically improves translation quality:

```bash
# E-commerce site
npx tstlai generate -i en.json -l es,fr \
  -c "E-commerce website selling outdoor gear"

# Developer documentation
npx tstlai generate -i en.json -l de,ja \
  -c "Technical documentation for a REST API"

# Mobile game
npx tstlai generate -i en.json -l ko,zh \
  -c "Casual puzzle game for mobile devices"
```

### Excluding Terms

Keep brand names, technical terms, or variables untranslated:

```bash
npx tstlai generate -i en.json -l es \
  -e "Acme Corp,ProductName,API,SDK"
```

### Preview Mode (Dry Run)

See what would be translated without making API calls:

```bash
npx tstlai generate -i en.json -l es,fr,de --dry-run
```

Output:

```
📄 Source: /path/to/en.json
📊 Found 45 translatable strings
🌍 Target languages: es, fr, de

🔍 DRY RUN - No API calls will be made

Would generate: /path/to/es_ES.json
  Language: Spanish (Spain)
  Strings: 45
Would generate: /path/to/fr_FR.json
  Language: French (France)
  Strings: 45
Would generate: /path/to/de_DE.json
  Language: German (Germany)
  Strings: 45

📈 Estimated API usage:
  Input tokens per language: ~1,250
  Total tokens (all languages): ~7,500
```

### Flat Output

Convert nested JSON to flat key-value pairs:

```bash
npx tstlai generate -i en.json -l es --flat
```

Input (`en.json`):

```json
{
  "common": {
    "welcome": "Welcome",
    "login": "Log in"
  }
}
```

Output (`es_ES.json`):

```json
{
  "common.welcome": "Bienvenido",
  "common.login": "Iniciar sesión"
}
```

## Contextual Strings (Disambiguation)

Single words can translate differently based on context. Use the `$t` / `$ctx` format to provide hints:

```json
{
  "actions": {
    "save": { "$t": "Save", "$ctx": "button: save file to disk" },
    "post": { "$t": "Post", "$ctx": "verb: publish content" },
    "file": { "$t": "File", "$ctx": "noun: menu item" },
    "match": { "$t": "Match", "$ctx": "noun: sports game" }
  }
}
```

### How It Works

| Source | Context           | Spanish      | Without Context        |
| ------ | ----------------- | ------------ | ---------------------- |
| Save   | button: save file | **Guardar**  | Ahorrar? Salvar?       |
| Post   | verb: publish     | **Publicar** | Correo? Poste?         |
| File   | noun: menu item   | **Archivo**  | Fila? Lima?            |
| Match  | noun: sports game | **Partido**  | Cerilla? Coincidencia? |

### Output Format

Contextual strings become **plain strings** in the output:

**Input** (`en.json`):

```json
{
  "save": { "$t": "Save", "$ctx": "button: save file" }
}
```

**Output** (`es_ES.json`):

```json
{
  "save": "Guardar"
}
```

### Best Practices

1. **Be specific** - "verb: publish content" is better than just "verb"
2. **Include UI context** - "button", "menu item", "page title", "error message"
3. **Mention domain** - "sports", "finance", "medical" when relevant
4. **Only when needed** - Don't add context to unambiguous phrases

## Input Format

The CLI accepts any valid JSON structure:

### Nested Objects

```json
{
  "pages": {
    "home": {
      "title": "Welcome Home",
      "description": "Your personal dashboard"
    }
  }
}
```

### Arrays

```json
{
  "features": ["Fast performance", "Easy to use", "Secure by default"]
}
```

### Mixed Content

```json
{
  "app": {
    "name": "MyApp",
    "taglines": ["Simple", "Powerful", "Free"],
    "stats": {
      "users": "Over 1 million users"
    }
  }
}
```

## Language Codes

You can use either short codes or full locale codes:

| Short | Full    | Language             |
| ----- | ------- | -------------------- |
| `es`  | `es_ES` | Spanish (Spain)      |
| `fr`  | `fr_FR` | French (France)      |
| `de`  | `de_DE` | German (Germany)     |
| `ja`  | `ja_JP` | Japanese             |
| `zh`  | `zh_CN` | Chinese (Simplified) |
| `pt`  | `pt_BR` | Portuguese (Brazil)  |

See [Supported Languages](../api/configuration.md#supported-languages) for the full list.

## CI/CD Integration

### GitHub Actions

```yaml
name: Generate Translations

on:
  push:
    paths:
      - 'locales/en.json'

jobs:
  translate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Generate translations
        env:
          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
        run: |
          npx tstlai generate \
            -i locales/en.json \
            -o locales/ \
            -l es,fr,de,ja \
            -c "SaaS application for project management"

      - name: Commit translations
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "github-actions[bot]@users.noreply.github.com"
          git add locales/
          git commit -m "chore: update translations" || exit 0
          git push
```

### GitLab CI

```yaml
translate:
  stage: build
  image: node:20
  script:
    - npx tstlai generate -i locales/en.json -o locales/ -l es,fr,de
  only:
    changes:
      - locales/en.json
  artifacts:
    paths:
      - locales/
```

## Cost Estimation

Dry runs estimate token counts from the source text. Actual usage depends on
the model's tokenizer, translation length, system prompt and reasoning settings.

## Environment Variables

| Variable             | Description                       | Default                                                      |
| -------------------- | --------------------------------- | ------------------------------------------------------------ |
| `OPENAI_API_KEY`     | Chat Completions or Responses key | Required for OpenAI APIs                                     |
| `OPENAI_MODEL`       | OpenAI model ID                   | `gpt-5.4-mini` on OpenAI, `gpt-5.2-mini` on custom endpoints |
| `OPENAI_BASE_URL`    | OpenAI-compatible endpoint        | `https://api.openai.com/v1`                                  |
| `ANTHROPIC_API_KEY`  | Messages key                      | Required for Messages                                        |
| `ANTHROPIC_MODEL`    | Messages model ID                 | Required unless `--model` is set                             |
| `ANTHROPIC_BASE_URL` | Messages-compatible endpoint      | `https://api.anthropic.com`                                  |

## Tips

1. **Start with dry-run** - Always preview before translating
2. **Use context** - Better context = better translations
3. **Exclude brands** - Keep product names consistent
4. **Review Tier 3 languages** - Functional languages may need human review
5. **Version control** - Commit translations alongside source

## Batching and cleanup

Generation uses the same scheduler as runtime translation, with batches of up to
50 unique strings and at most two provider calls in parallel. The character
budget is 100000 per batch; a longer individual string travels alone. Repeated
strings with identical context share work, while different context hints remain
distinct. Progress counts original message entries even when work is deduplicated.
The generation instance closes and releases its memory cache when it finishes.

Programmatic `generateTranslations` accepts the same [provider settings](../api/configuration.md#provider) as `Tstlai`, including custom providers, and an optional `signal` for
cancellation. Cancellation rejects immediately and retains files already completed;
it does not write a partially translated language file.

## Programmatic imports

Importing the CLI entry point does not execute the command or read process arguments:

```typescript
import { generateTranslations, TranslationGenerationError } from 'tstlai/cli';

const results = await generateTranslations({
  inputFile: 'messages/en.json',
  outputDir: 'messages/generated',
  languages: ['nb', 'es'],
});
```
