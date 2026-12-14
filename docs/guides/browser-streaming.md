# Show translations as they arrive

The page starts with readable source text. As each complete string arrives,
tstlai writes it to the matching text node. A heading can change while the
paragraph below it is still in the source language. A single long paragraph
arrives as one string.

## Try it locally

From the repository root, run `npm ci` and `npm run demo`. Open the printed
`http://127.0.0.1:…` address. The server picks an available port by default.
Set `PORT` to choose one.

The [example](../../examples/streaming) automatically streams a short field note
into Norwegian Bokmål. Switch languages during playback, stop midway, or replay
it. The bundled sample provider returns five prepared translations at 700 ms
intervals. It makes no external calls and skips caching so every replay shows
the stream.

For live translation, choose one of the following commands after setting
the matching [server environment variables](../api/configuration.md#environment-variables).

```bash
TSTLAI_DEMO_PROVIDER=openai npm run demo    # Chat Completions
TSTLAI_DEMO_PROVIDER=responses npm run demo  # OpenAI Responses
TSTLAI_DEMO_PROVIDER=messages npm run demo   # Anthropic Messages
```

Live mode sends the sample text to the configured provider and can incur charges.
Replays use the regular in-memory cache. The example only accepts its own
sample strings and locales.

## Connect a page

### Server

Mount the handler at `POST /api/tstlai/stream` in a Node application that
supports Fetch `Request` and `Response`. In Next.js App Router, put this in
`app/api/tstlai/stream/route.ts`.

```ts
import { Tstlai, createStreamingRouteHandler } from 'tstlai/server';

const translator = new Tstlai({
  targetLang: 'nb',
  sourceLang: 'en',
  provider: { type: 'openai', apiKey: process.env.OPENAI_API_KEY },
});

export const POST = createStreamingRouteHandler(translator);
```

Keep credentials on the server. Apply [access controls and rate limits](security.md)
before exposing the endpoint publicly. The [Node HTTP example](../../examples/streaming/server.mjs)
forwards the response body as a stream and aborts upstream work on disconnect.

### Browser

Use `tstlai/browser` with a bundler. For a plain HTML page, copy the built
`node_modules/tstlai/dist/browser.mjs` to your public assets and import it by
URL, such as `/browser.mjs`. The module has no runtime dependencies.

```html
<main id="story">
  <h1>A morning on the fjord</h1>
  <p>We take our coffee on deck.</p>
  <small translate="no">Oslofjord</small>
</main>
<p id="status" role="status"></p>

<script type="module">
  import { translatePage } from '/browser.mjs';

  const story = document.querySelector('#story');
  const status = document.querySelector('#status');
  const controller = new AbortController();
  window.addEventListener('pagehide', () => controller.abort(), { once: true });

  try {
    await translatePage({
      root: story,
      targetLang: 'nb',
      signal: controller.signal,
      onProgress(completed, total) {
        status.textContent = `${completed} of ${total} translated`;
      },
    });
    story.lang = 'nb';
    status.textContent = 'Translation complete';
  } catch (error) {
    if (!controller.signal.aborted) status.textContent = 'Translation interrupted';
  }
</script>
```

`translatePage(options)` scans once. Its promise resolves when the server
confirms completion. Use a fresh controller for each language change and abort
the previous call. Subsequent scans of the same nodes use their original text,
including when switching back to the source language. The application controls
`lang` and `dir`, which is useful when only part of the page changes language.

| Option                      | Default                                                     | Purpose                                                              |
| --------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------- |
| `root`                      | `document.body`                                             | Connected element containing the text to translate                   |
| `endpoint`                  | `/api/tstlai/stream`                                        | POST handler URL                                                     |
| `targetLang`                | Server setting                                              | Target locale for this request                                       |
| `signal`                    | None                                                        | Abort in-flight and queued work                                      |
| `onProgress`                | None                                                        | Receive the number of results and total text nodes after each result |
| `maxTexts`, `maxTotalChars` | 100, 100000                                                 | Split large pages into requests that fit the route limits            |
| `ignoredTags`               | script, style, code, pre, textarea, input, select, noscript | Replace the list of excluded tags                                    |
| `ignoredClasses`            | notranslate                                                 | Replace the list of excluded class names                             |

`translate="no"` and `data-no-translate` always exclude a subtree. Only send
content that belongs at the translation provider. Use a narrow root for pages
with private content. Translations are written with `textContent`. Existing
elements, attributes and event handlers stay in place.

## React

For DOM updates on dynamic pages, use `<AutoTranslate stream targetLang="nb" />`
from `tstlai/client`. It also watches for new or edited text. For message
catalogues, wrap consumers of `useTranslations()` in `TstlaiStreamingProvider`.
See [Next.js integration](nextjs-integration.md#streaming-mode-progressive-updates).
Choose one approach for each subtree.

## Transport and failure behavior

The handler accepts JSON with `texts: string[]` and an optional `targetLang`.
Streaming providers return Server-Sent Events with `{ index, translation }`
and a final `[DONE]` event. Cached results can arrive first. The client matches
indices to the original nodes, including duplicates. The same endpoint returns
JSON for the source locale and for providers without streaming support.

While waiting for the first translation or the next one, the route sends a
`: keep-alive` SSE comment every five seconds. This gives servers such as
Next.js a first chunk to flush before a slow provider returns anything.
Comments do not count as translations or signal completion. The bundled
clients ignore them. Custom SSE readers should process only `data:` lines.

An HTTP failure, error event, malformed result, or missing completion event
rejects the promise. Already displayed text remains visible. Any untranslated
nodes retain their source text. Use the promise to determine success, since the
final result can arrive before validation finishes.

If updates all appear together, check whether the translations are cached, the
provider supports streaming, and your application forwards the response body
directly. The handler sets `X-Accel-Buffering: no` and `Cache-Control: no-cache,
no-transform`. Check buffering and compression settings on any proxy in front
of it as well.

If a gateway logs a client cancellation at a consistent interval, compare the
timestamp with HTTP 504 responses in the site's proxy logs. Allow time for the
first comment and forward chunks as they arrive. Keep-alives can prevent an
idle timeout, but a fixed total request deadline still applies.
