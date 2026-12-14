import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Tstlai, createStreamingRouteHandler } from 'tstlai/server';
import { passage, sampleProvider } from './sample.mjs';

const mode = process.env.TSTLAI_DEMO_PROVIDER;
const live = ['openai', 'responses', 'messages'].includes(mode);
const translator = new Tstlai({
  targetLang: 'nb',
  provider: !live
    ? sampleProvider
    : mode === 'messages'
      ? { type: 'anthropic' }
      : { type: 'openai', api: mode === 'responses' ? 'responses' : 'chat-completions' },
  // Replay the sample at its original pace. Real translations use the regular memory cache.
  cache: live ? { type: 'memory' } : { get: async () => null, set: async () => {} },
});
const post = createStreamingRouteHandler(translator, {
  maxTexts: passage.length,
  maxTotalChars: 2000,
});

const source = passage.map(({ en }, i) => (i === 0 ? `<h2>${en}</h2>` : `<p>${en}</p>`)).join('');
const html = (await readFile(new URL('index.html', import.meta.url), 'utf8'))
  .replaceAll('<!-- passage -->', source)
  .replace('Local sample', live ? `Live · ${mode}` : 'Local sample');
const assets = new Map([
  ['/', ['text/html', html]],
  ['/page.js', ['text/javascript', await readFile(new URL('page.js', import.meta.url))]],
  [
    '/browser.mjs',
    ['text/javascript', await readFile(new URL('../../dist/browser.mjs', import.meta.url))],
  ],
  ['/fjord.svg', ['image/svg+xml', await readFile(new URL('fjord.svg', import.meta.url))]],
]);

const server = createServer(async (req, res) => {
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  try {
    if (req.method === 'GET' && assets.has(req.url)) {
      const [type, body] = assets.get(req.url);
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(body);
      return;
    }
    if (req.method !== 'POST' || req.url !== '/api/tstlai/stream') {
      res.writeHead(404).end();
      return;
    }
    const origin = `http://127.0.0.1:${server.address().port}`;
    if (
      req.headers.host !== new URL(origin).host ||
      (req.headers.origin && req.headers.origin !== origin)
    ) {
      res.writeHead(403).end();
      return;
    }
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) {
      body += chunk;
      if (body.length > 4096) {
        res.writeHead(413).end();
        return;
      }
    }
    const { texts, targetLang } = JSON.parse(body) ?? {};
    if (
      !Array.isArray(texts) ||
      !texts.every((text) => passage.some((line) => line.en === text)) ||
      !['nb', 'es', 'fr', 'ja'].includes(targetLang)
    ) {
      res.writeHead(400).end();
      return;
    }

    const response = await post(
      new Request(origin + req.url, {
        method: 'POST',
        body,
        signal: abort.signal,
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.flushHeaders();
    await pipeline(Readable.fromWeb(response.body), res, { signal: abort.signal });
  } catch (error) {
    if (abort.signal.aborted) return;
    if (!res.headersSent) res.writeHead(error instanceof SyntaxError ? 400 : 500).end();
    else res.destroy();
  }
});
server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () => {
  console.log(
    `tstlai demo at http://127.0.0.1:${server.address().port} (${live ? 'live' : 'local sample'})`,
  );
});
server.on('close', () => translator.close());
