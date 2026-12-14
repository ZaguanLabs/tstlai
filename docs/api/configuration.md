# Configuration Reference

## Tstlai Options

The `Tstlai` constructor accepts a configuration object matching the `TranslationConfig` interface.

```typescript
interface TranslationConfig {
  targetLang: string;
  provider: AIProviderConfig | AIProvider;
  cache?: CacheConfig | TranslationCache;
  batching?: BatchingConfig;
  excludedTerms?: string[];
  translationContext?: string;
  errorMode?: 'fallback' | 'throw';
  onError?: (error: Error) => void;
}
```

### `targetLang`

**Type:** `string`
**Required:** Yes
The ISO language code to translate to (e.g., `es`, `fr_FR`). Used for:

- Selecting the translation context.
- Setting the `lang` attribute on HTML.
- Determining Text Direction (RTL/LTR).

### `translationContext`

**Type:** `string`
**Required:** No
A description of the content's context to guide the AI's tone and vocabulary choice.

Example: `"Marketing website for a B2B SaaS product, professional but approachable tone."`

### `excludedTerms`

**Type:** `string[]`
**Required:** No
An array of words or phrases that should **not** be translated (e.g., brand names, technical terms). These are passed to the AI model as a strict instruction.

Example: `['tstlai', 'Content Refinery', 'Next.js']`

Can also be set via the `TSTLAI_EXCLUDED_TEXT` environment variable (comma-separated).

### `provider`

Choose a server-side provider configuration or pass your own `AIProvider`.
The same configuration handles batch requests, streaming and CLI generation.
Choose the protocol your endpoint exposes. Model IDs pass through unchanged.

| Protocol                | Provider configuration                 | Endpoint               | Output budget field     |
| ----------------------- | -------------------------------------- | ---------------------- | ----------------------- |
| OpenAI Chat Completions | `{ type: 'openai' }`                   | `/v1/chat/completions` | `max_completion_tokens` |
| OpenAI Responses        | `{ type: 'openai', api: 'responses' }` | `/v1/responses`        | `max_output_tokens`     |
| Anthropic Messages      | `{ type: 'anthropic' }`                | `/v1/messages`         | `max_tokens`            |

`api: 'chat-completions'` and `api: 'messages'` are optional for their respective
providers. A mismatched provider and API fail during construction. There is no
automatic retry through a different protocol or vendor.

```typescript
import { Tstlai } from 'tstlai/server';

const responses = new Tstlai({
  targetLang: 'nb',
  provider: { type: 'openai', api: 'responses', model: process.env.OPENAI_MODEL },
});

const messages = new Tstlai({
  targetLang: 'nb',
  provider: { type: 'anthropic', model: process.env.ANTHROPIC_MODEL, maxCompletionTokens: 4096 },
});
```

Set the matching credentials on the server. OpenAI uses `OPENAI_API_KEY`,
`OPENAI_MODEL` and `OPENAI_BASE_URL`. Direct OpenAI requests default to
[`gpt-5.4-mini`](https://developers.openai.com/api/docs/models/gpt-5.4-mini).
Custom endpoints retain the previous `gpt-5.2-mini` fallback for compatibility.
Set the model ID explicitly for your gateway.
Messages requires both an API key and a model ID, supplied explicitly or via
`ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL`. It uses `ANTHROPIC_BASE_URL` for
a custom endpoint. Explicit settings take precedence.

| Field                 | Behavior                                                                                                                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiKey`, `model`     | Use the key and exact model ID issued by the selected provider.                                                                                                                                                                       |
| `baseUrl`             | For OpenAI, include the API prefix, typically `https://api.openai.com/v1`. For Messages use `https://api.anthropic.com` or a gateway base with an optional trailing `/v1`.                                                            |
| `headers`             | Server-side SDK header overrides. A value of `null` removes the corresponding default.                                                                                                                                                |
| `timeout`             | SDK request timeout in milliseconds. Defaults to 120000.                                                                                                                                                                              |
| `maxCompletionTokens` | Positive integer for the output token budget. Defaults to 8192 for Messages. Omitted by default for both OpenAI APIs.                                                                                                                 |
| `structuredOutput`    | Defaults to `true`. Set `false` to omit the API's JSON format option and rely on the translation prompt. Output validation still runs.                                                                                                |
| `temperature`         | Chat Completions defaults to 0.1. Responses omits it unless set. Use `null` to omit. Messages rejects numeric temperatures.                                                                                                           |
| `reasoningEffort`     | Chat Completions defaults to `'none'`. Responses and Messages use the model default. Use `null` to omit. Messages accepts `low`, `medium`, `high` and `xhigh`. OpenAI also accepts `none` and `minimal` where supported by the model. |

Chat Completions requests JSON with `response_format`. Responses uses
`instructions`, `input`, `text.format` and `store: false`. Messages provides a
top-level `system` prompt, user content and a JSON schema in `output_config.format`.
The SDK sets the Anthropic version header. See the [Responses migration
guide](https://developers.openai.com/api/docs/guides/migrate-to-responses),
[Messages API versions](https://platform.claude.com/docs/en/api/versioning)
and [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs).

#### Compatible endpoints

The same model may be available through several APIs. For a provider that accepts
only basic Chat Completions fields, omit optional generation parameters explicitly.

```typescript
const translator = new Tstlai({
  targetLang: 'nb',
  provider: {
    type: 'openai',
    baseUrl: 'https://gateway.example/v1',
    apiKey: process.env.GATEWAY_API_KEY,
    model: 'vendor/model-id',
    temperature: null,
    reasoningEffort: null,
    structuredOutput: false,
  },
});
```

Use a dedicated key for each endpoint. Keep provider settings on the server.
For a legacy Messages gateway that expects `x-api-key`, set
`headers: { Authorization: null, 'x-api-key': process.env.GATEWAY_API_KEY! }`
alongside the corresponding `apiKey`. Set `'anthropic-version'` in that object
if the gateway requires a particular version. A model routing error requires
checking the gateway's registered model ID and selected API.

The browser receives only translations. The server reads text deltas, skips
reasoning and thinking blocks, and waits for `response.completed` or a successful
`end_turn` followed by `message_stop` on the two newer protocols.
See [Responses streaming](https://developers.openai.com/api/docs/guides/streaming-responses)
and [Messages streaming](https://platform.claude.com/docs/en/build-with-claude/streaming).

The provider rejects malformed responses, translation count mismatches and
unsuccessful finish reasons instead of treating them as complete. Streaming
translations already yielded before an error may have been displayed. Built-in
streaming integrations persist new cache entries only after the full response
has passed validation.

Legacy root arrays still stream progressively. Legacy objects with a differently
named array remain supported, but are validated in full before their strings are
emitted, so unrelated metadata cannot be mistaken for translations.

### Custom providers and caches

Pass an `AIProvider` implementation directly to use another SDK or backend:

```typescript
import { Tstlai, type AIProvider, type TranslationCache } from 'tstlai/core';

const provider: AIProvider = {
  async translate(texts, targetLang, excludedTerms, context, glossary, style, options) {
    // Your implementation must return one string per input and honor options?.signal.
    return myTranslationBackend(texts, targetLang, { signal: options?.signal });
  },
  getModelInfo() {
    return { name: 'my-backend/model/config-v1', capabilities: ['translation'] };
  },
};
const translator = new Tstlai({ targetLang: 'nb', provider });
```

Use a stable, distinct `getModelInfo().name` for each custom backend/model/settings
combination that can produce different results; it participates in cache identity.
Providers can also implement `translateStream` and `supportsStreaming`.

A custom `TranslationCache` instance can similarly be passed as `cache`; it must
implement `get` and `set`, and may implement `getMany`, `setMany`, and `disconnect`.
`translator.close()` calls the supplied cache's `disconnect` method. If several
translators share an externally managed cache, coordinate its shutdown or omit
`disconnect` from the passed wrapper.

The `custom` and `google` type labels still require an implementation. Pass it
directly or use a compatible gateway. For SQL storage, pass your cache instance
directly. Built-in providers use the SDK retry policies.

### Failure handling

`errorMode` defaults to `'fallback'`: batch and HTML processing keep source content
when translation fails. `translateBatch()` now also returns `status` (`'complete'`,
`'partial'`, or `'fallback'`), `failedCount`, and an optional `error`. `process()`
includes `status` and `failedCount`; a complete translation failure uses the source
language and direction for the returned HTML.

Set `errorMode: 'throw'` to reject failed batch, text, and HTML operations. Use
`onError` to observe failures while retaining fallback behavior. Exceptions from
this observer are logged and do not interrupt fallback.

The batch route retains its `translations` array and HTTP 200 fallback behavior,
adding `status`, a generic `error`, and `failedIndices` when translation fails.
Strict-mode route failures return HTTP 500. Streaming routes send an error event
instead of `[DONE]` on failure. Browser consumers check these events and HTTP
status codes; a failed or incomplete response is never reported as successful.

### Browser request limits and retries

[`translatePage`](../guides/browser-streaming.md), `AutoTranslate` and `TstlaiStreamingProvider` split requests by `maxTexts` (default
`100`) and `maxTotalChars` (default `100000`). Set these props to match any stricter
limits on your route. A single text above the character limit fails explicitly;
it is not split into independently translated fragments.

`AutoTranslate` accepts `maxRetries` (default `2`, in addition to the initial
attempt) and `onError`. It retries unsuccessful requests with bounded backoff,
keeps original text for language changes, and observes edits to existing text
nodes. Both React integrations abort obsolete requests on language changes
and unmount. Next route handlers forward cancellation upstream when no remaining
caller needs that work. Gateway billing and whether generation stops after an HTTP
disconnect depend on the gateway. Custom providers should honor the optional signal.

After the initial scan, `AutoTranslate` visits changed or newly added subtrees only.
Language changes still scan the whole page to restore and translate source content.

### Locale identity

Short codes resolve to their default locale, and region/script variants remain
distinct. `uk` means Ukrainian, `nn` means Nynorsk, `en-gb` resolves to `en_GB`, and
`zh-Hant` resolves to `zh_TW`. Use `gb` or `en_GB` for British English. Source-language
bypass compares normalized locales: `en` and `en-US` match; `en-US` and `en-GB` do not.

### `cache`

**Type:** `CacheConfig`
**Required:** No (Defaults to Memory)

| Field              | Type                  | Description                                                    |
| ------------------ | --------------------- | -------------------------------------------------------------- |
| `type`             | `'memory' \| 'redis'` | Cache backend.                                                 |
| `ttl`              | `number`              | Time-to-live in seconds (default `3600`); `0` disables expiry. |
| `connectionString` | `string`              | Redis URL.                                                     |
| `keyPrefix`        | `string`              | Redis key namespace (default `tstlai:`).                       |

### Batching and shared work

The core pipeline serves `translateText`, `translateBatch`, `translateBatchStream`,
HTML processing, Next routes, next-intl adapters, and CLI generation. Reuse a
translator instance to share in-flight work across callers. Sharing is scoped to
that instance; Redis shares completed translations across processes.

```typescript
batching: {
  maxTexts: 100,       // Unique strings per provider request
  maxTotalChars: 100000,
  concurrency: 2,     // Provider calls; cache lookups have a separate queue with the same limit
  delayMs: 50,        // Collection window for translateText only
}
```

These are the defaults. Limits must be positive integers, except `delayMs`, which
may be zero. A single text exceeding the core character budget is sent alone,
without splitting its meaning. HTTP route limits remain strict and separate.
Provider requests may complete out of order; output indices and batch mappings
still correspond to the original inputs. Duplicate strings share work, including
across overlapping calls and equivalent locale spellings.

Streaming callers receive progressive results where the provider supports them.
When joining an already-running batch request, they receive results when that
batch completes. Batch callers joining a stream wait for full validation.
Cache lookups run separately, so cache hits do not wait for a free provider slot.
Each provider batch is validated before its translations are cached. If one batch
fails, completed batches remain available; fallback mode reports a partial result.

### Cancellation and cleanup

Pass `TranslationRequestOptions` as the last argument:

```typescript
const controller = new AbortController();
await translator.translateText('Hello', 'nb', undefined, { signal: controller.signal });
await translator.translateBatch(items, 'nb', { signal: controller.signal });
await translator.process(html, { signal: controller.signal });

for await (const { index, translation, cached } of translator.translateBatchStream(items, 'nb', {
  signal: controller.signal,
})) {
  // index refers to the original items array, including duplicate strings.
}

// At application shutdown, or after a short-lived script finishes:
await translator.close();
```

`items` contains `{ text, hash }` entries, as for `translateBatch`. Hashes must
identify the trimmed source text including any context hints.
`translateBatchStream` always rejects on failure; receiving the last string does
not establish success until iteration completes. Use `{ stream: false }` to request
batch-provider progress for new work. An existing shared request retains its mode.

Cancellation rejects with `AbortError`, including in fallback mode. Cancelling one
caller releases only its interest. The upstream operation is aborted when its
batch has no remaining callers. Next routes, Astro/Remix request signals, and
Express/Fastify response disconnects propagate cancellation automatically.
next-intl methods accept request options after the locale.

`close()` cancels queued and active work, clears the automatic text-batching timer,
and releases cache resources. It is idempotent; new translations reject after
closing. Keep shared server instances open across requests. Custom providers must
honor the optional seventh `translate`/`translateStream` argument's `signal` to
stop their own I/O. The core can release callers even if a custom provider ignores it.

Memory cache also accepts `maxEntries` (default `10000`), and Redis accepts
`commandTimeout` in milliseconds (default `1000`). See [caching](../guides/caching.md)
for eviction and timeout behavior.

## Environment Variables

| Variable               | Description                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `OPENAI_API_KEY`       | OpenAI API Key                                                                           |
| `OPENAI_MODEL`         | Model ID (`gpt-5.4-mini` on OpenAI, `gpt-5.2-mini` on custom endpoints)                  |
| `OPENAI_BASE_URL`      | API Base URL                                                                             |
| `ANTHROPIC_API_KEY`    | Messages API key                                                                         |
| `ANTHROPIC_MODEL`      | Messages model ID                                                                        |
| `ANTHROPIC_BASE_URL`   | Messages API base URL                                                                    |
| `REDIS_URL`            | Redis connection string                                                                  |
| `TSTLAI_EXCLUDED_TEXT` | Comma-separated list of terms to exclude from translation (e.g. `BrandName,AnotherTerm`) |

## Contextual Translation

### API Usage

The `translateText` method accepts an optional context parameter for disambiguation:

```typescript
// Without context - AI guesses meaning
await tstlai.translateText('Save');

// With context - AI knows it's a button action
await tstlai.translateText('Save', 'es_ES', 'button: save file to disk');

// More examples
await tstlai.translateText('Post', undefined, 'verb: publish content');
await tstlai.translateText('Match', 'de_DE', 'noun: sports game');
```

### JSON Format (CLI)

For the CLI `generate` command, use the `$t` / `$ctx` format:

```json
{
  "actions": {
    "save": { "$t": "Save", "$ctx": "button: save file to disk" },
    "post": { "$t": "Post", "$ctx": "verb: publish content" },
    "file": { "$t": "File", "$ctx": "noun: menu item" }
  },
  "labels": {
    "title": "Welcome"
  }
}
```

- `$t` - The text to translate
- `$ctx` - Context hint (used by AI, stripped from output)

Plain strings (like `"title": "Welcome"`) work as before.

### Best Practices

1. **Be specific** - "verb: publish content" beats just "verb"
2. **Include UI context** - "button", "menu item", "page title", "error message"
3. **Mention domain** - "sports", "finance", "medical" when relevant
4. **Only when needed** - Don't add context to unambiguous phrases like "Welcome to our app"

## RTL (Right-to-Left) Support

tstlai automatically detects RTL languages and provides helpers for setting text direction.

### Supported RTL Languages

- Arabic (`ar`)
- Hebrew (`he`)
- Persian/Farsi (`fa`)
- Urdu (`ur`)
- Pashto (`ps`)
- Sindhi (`sd`)
- Uyghur (`ug`)

### Instance Methods

#### `isRtl(targetLangOverride?: string): boolean`

Check if the target language uses right-to-left text direction.

```typescript
tstlai.isRtl(); // Check configured targetLang
tstlai.isRtl('ar_SA'); // Check specific language
```

#### `getDir(targetLangOverride?: string): 'ltr' | 'rtl'`

Get the text direction for the target language.

```typescript
document.documentElement.dir = tstlai.getDir();
```

### ProcessedPage Response

When using `process()`, the response includes `dir` and `lang`:

```typescript
interface ProcessedPage {
  html: string;
  translatedCount: number;
  cachedCount: number;
  dir: 'ltr' | 'rtl'; // Text direction
  lang: string; // Target language code
}
```

Example:

```typescript
const result = await tstlai.process(html);
console.log(result.dir); // 'rtl' for Arabic
console.log(result.lang); // 'ar_SA'
```

### Code Blocks in RTL Pages

Code should always remain left-to-right, even on RTL pages. Add this CSS:

```css
pre,
code {
  direction: ltr;
  text-align: left;
}
```
