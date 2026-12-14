/** @jest-environment ./tests/dom-environment.cjs */
const { translatePage } = require('../src/browser');
const { Tstlai } = require('../src/core/Tstlai');
const { createStreamingRouteHandler } = require('../src/integrations/next-server');

let dom, root, translator;
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

function serve(provider) {
  translator = new Tstlai({
    targetLang: 'nb',
    provider: {
      getModelInfo: () => ({ name: 'browser-test', capabilities: [] }),
      translate: jest.fn(async (texts) => texts.map((text) => 'NB:' + text)),
      ...provider,
    },
  });
  const post = createStreamingRouteHandler(translator);
  return jest
    .spyOn(global, 'fetch')
    .mockImplementation((url, init) => post(new Request(new URL(url, 'http://localhost'), init)));
}

beforeEach(() => {
  dom = new JSDOM('<main></main><footer>Outside</footer>');
  root = dom.window.document.querySelector('main');
});
afterEach(async () => {
  await translator?.close();
  jest.restoreAllMocks();
  dom.window.close();
});

test('the route renders out-of-order results into the page before the provider finishes', async () => {
  root.innerHTML =
    '<p> Hello <strong>World</strong></p><p>World </p><aside translate="no">Private</aside>';
  const pause = deferred();
  const updated = deferred();
  const provider = jest.fn(async function* () {
    yield { index: 1, translation: '<b>Verden</b>' };
    await pause.promise;
    yield { index: 0, translation: 'Hei' };
  });
  const fetch = serve({ translateStream: provider });
  const progress = jest.fn((count) => {
    if (count === 2) updated.resolve();
  });
  const work = translatePage({ root, targetLang: 'nb', onProgress: progress });
  await updated.promise;
  expect(fetch.mock.calls[0][0]).toBe('/api/tstlai/stream');
  const response = await fetch.mock.results[0].value;
  expect(response.headers.get('x-accel-buffering')).toBe('no');
  expect(response.headers.get('cache-control')).toContain('no-transform');
  expect(provider.mock.calls[0][0]).toEqual(['Hello', 'World']);
  expect(root.querySelector('p').textContent).toBe(' Hello <b>Verden</b>');
  expect(root.querySelector('p:last-of-type').textContent).toBe('<b>Verden</b> ');
  expect(root.querySelector('b')).toBeNull();
  expect(progress).toHaveBeenLastCalledWith(2, 3);
  pause.resolve();
  await work;
  expect(root.querySelector('p').textContent).toBe(' Hei <b>Verden</b>');
  expect(progress).toHaveBeenLastCalledWith(3, 3);
  expect(root.querySelector('aside').textContent).toBe('Private');
  expect(dom.window.document.querySelector('footer').textContent).toBe('Outside');
  await translatePage({ root, targetLang: 'en' });
  expect(root.querySelector('p').textContent).toBe(' Hello World');
  await translatePage({ root, targetLang: 'nb' });
  expect(root.querySelector('strong').textContent).toBe('<b>Verden</b>');
  expect(provider).toHaveBeenCalledTimes(1);
});

test('batch-only providers preserve context, whitespace and exclusion rules', async () => {
  root.innerHTML =
    '<span> Save$ctx:file_button </span><code>Code</code><em>Ignore</em><b data-no-translate>Brand</b><div class="notranslate">Private</div><pre>Pre</pre><p>7</p><p>猫</p>';
  const fetch = serve({});
  await translatePage({ root, endpoint: '/local', ignoredTags: ['code', 'EM', 'pre'] });
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('/local');
  expect(JSON.parse(init.body).texts).toEqual(['Save {{__ctx__:file button}}', '猫']);
  expect(root.querySelector('span').textContent).toBe(' NB:Save ');
  expect(root.querySelector('p:last-of-type').textContent).toBe('NB:猫');
});

test('a late stream cannot overwrite edits, newly excluded content or another language', async () => {
  root.innerHTML = '<p>Hello</p><b>Private</b><span>First</span>';
  const started = deferred(),
    pause = deferred();
  serve({
    async *translateStream(texts, locale) {
      if (locale === 'nb') {
        started.resolve();
        await pause.promise;
      }
      for (const [index, text] of texts.entries())
        yield { index, translation: locale + ':' + text };
    },
  });
  const first = translatePage({ root, targetLang: 'nb' });
  await started.promise;
  root.querySelector('p').firstChild.data = 'Edited';
  root.querySelector('b').setAttribute('translate', 'no');
  await translatePage({ root: root.querySelector('span'), targetLang: 'es' });
  pause.resolve();
  await first;
  expect(root.textContent).toBe('EditedPrivatees:First');
});

test('cancelling while reading the next event stops the provider and retains visible content', async () => {
  root.innerHTML = '<p>First</p><p>Second</p>';
  let signal;
  const first = deferred();
  serve({
    async *translateStream(...args) {
      signal = args[6].signal;
      yield { index: 0, translation: 'Første' };
      await new Promise(() => {});
    },
  });
  const abort = new AbortController();
  const work = translatePage({ root, signal: abort.signal, onProgress: first.resolve });
  await first.promise;
  abort.abort();
  await expect(work).rejects.toMatchObject({ name: 'AbortError' });
  expect(signal.aborted).toBe(true);
  expect(root.textContent).toBe('FørsteSecond');
});
