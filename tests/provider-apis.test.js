const http = require('node:http');
const { once } = require('node:events');
const { Tstlai } = require('../src/core/Tstlai');
const { createStreamingRouteHandler } = require('../src/integrations/next-server');

let server, origin, reply;
const requests = [];
const instances = [];
const messages = { type: 'anthropic' };
const responses = { type: 'openai', api: 'responses' };
const protocols = [
  ['messages', messages],
  ['responses', responses],
];
const json = JSON.stringify({ translations: ['Hei "du" 😊', 'Neste\nlinje'] });
const translated = JSON.parse(json).translations;

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    requests.push({ path: req.url, headers: req.headers, body });
    reply(res, body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});
beforeEach(() => {
  requests.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await Promise.all(instances.splice(0).map((t) => t.close()));
  jest.restoreAllMocks();
});

function translator(provider, config = {}) {
  const instance = new Tstlai({
    targetLang: 'nb',
    provider: {
      apiKey: 'fixture-key',
      model: 'vendor/a-model',
      baseUrl: origin + '/v1',
      ...provider,
    },
    ...config,
  });
  instances.push(instance);
  return instance;
}

function output(api, text = json) {
  if (api === 'messages')
    return {
      type: 'message',
      stop_reason: 'end_turn',
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Private' },
        { type: 'text', text },
      ],
    };
  return {
    object: 'response',
    status: 'completed',
    output: [
      { type: 'reasoning', summary: [] },
      {
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text }],
      },
    ],
  };
}
function send(res, value) {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value));
}
function event(res, type, data = {}) {
  res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n');
}
function begin(res, api) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  if (api === 'messages') {
    event(res, 'message_start', { message: { content: [], stop_reason: null } });
    event(res, 'ping');
    event(res, 'content_block_delta', {
      index: 0,
      delta: { type: 'thinking_delta', thinking: 'Private' },
    });
    event(res, 'content_block_start', { index: 1, content_block: { type: 'text', text: '' } });
  } else {
    event(res, 'response.created', { response: { status: 'in_progress' } });
    event(res, 'response.reasoning_text.delta', { delta: 'Private' });
  }
}
function delta(res, api, text) {
  for (const character of text) {
    if (api === 'messages') {
      event(res, 'content_block_delta', {
        index: 1,
        delta: { type: 'text_delta', text: character },
      });
    } else {
      event(res, 'response.output_text.delta', { delta: character });
    }
  }
}
function finish(res, api) {
  if (api === 'messages') {
    event(res, 'content_block_stop', { index: 1 });
    event(res, 'message_delta', { delta: { stop_reason: 'end_turn' } });
    event(res, 'message_stop');
  } else {
    event(res, 'response.output_text.done', { text: json });
    event(res, 'response.completed', { response: output(api) });
  }
  res.end();
}

describe.each(protocols)('%s', (api, config) => {
  test.each([false, true])(
    'uses native fields and preserves model, prompt and generation options (stream=%s)',
    async (stream) => {
      reply = (res) => {
        if (!stream) return send(res, output(api));
        begin(res, api);
        delta(res, api, json);
        finish(res, api);
      };
      const t = translator({ ...config, maxCompletionTokens: 1024, reasoningEffort: 'low' });
      const args = [['Hello', 'Next'], 'nb', ['KeepMe'], 'Trade fair', { Ship: 'Skip' }, 'formal'];
      const provider = t.getProvider();
      if (stream) {
        const results = [];
        for await (const item of provider.translateStream(...args)) results.push(item);
        expect(results).toEqual(translated.map((translation, index) => ({ index, translation })));
      } else {
        expect(await provider.translate(...args)).toEqual(translated);
      }
      expect(requests).toHaveLength(1);
      const { path, body, headers } = requests[0];
      expect(path).toBe('/v1/' + api);
      expect(headers.authorization).toBe('Bearer fixture-key');
      expect(body.model).toBe('vendor/a-model');
      expect(!!body.stream).toBe(stream);
      for (const field of [
        'temperature',
        'reasoning_effort',
        'max_completion_tokens',
        'response_format',
        'tools',
      ]) {
        expect(body).not.toHaveProperty(field);
      }
      const prompt = body.system ?? body.instructions;
      for (const part of ['KeepMe', 'Trade fair', 'Ship', 'Skip', 'formal', 'Bokmål'])
        expect(prompt).toContain(part);
      if (api === 'messages') {
        expect(headers['anthropic-version']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(body.messages).toEqual([{ role: 'user', content: JSON.stringify(args[0]) }]);
        expect(body.max_tokens).toBe(1024);
        expect(body.output_config).toMatchObject({
          effort: 'low',
          format: { type: 'json_schema', schema: { required: ['translations'] } },
        });
      } else {
        expect(body).toMatchObject({
          input: JSON.stringify(args[0]),
          text: { format: { type: 'json_object' } },
          store: false,
          max_output_tokens: 1024,
          reasoning: { effort: 'low' },
        });
        expect(body).not.toHaveProperty('messages');
      }
    },
  );

  test('sends a complete translation through the page route before upstream completion', async () => {
    let resume;
    reply = (res) => {
      begin(res, api);
      const split = json.indexOf(',');
      delta(res, api, json.slice(0, split));
      resume = () => {
        delta(res, api, json.slice(split));
        finish(res, api);
      };
    };
    const t = translator(config);
    const post = createStreamingRouteHandler(t);
    const request = () =>
      new Request('http://localhost', {
        method: 'POST',
        body: JSON.stringify({ texts: ['Hello', 'Next'] }),
      });
    const reader = (await post(request())).body.getReader();
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    expect(await read()).toContain(JSON.stringify({ index: 0, translation: translated[0] }));
    resume();
    expect(await read()).toContain(JSON.stringify({ index: 1, translation: translated[1] }));
    expect(await read()).toBe('data: [DONE]\n\n');
    expect(await (await post(request())).text()).toContain('[DONE]');
    expect(requests).toHaveLength(1);
  });

  test.each(['missing terminal', 'truncated', 'failed'])(
    'never caches incomplete streams (%s)',
    async (failure) => {
      reply = (res) => {
        begin(res, api);
        delta(res, api, json);
        if (failure === 'failed') {
          event(res, 'error', { error: { type: 'api_error', message: 'provider failed' } });
        } else if (api === 'messages') {
          event(res, 'message_delta', {
            delta: { stop_reason: failure === 'truncated' ? 'max_tokens' : 'end_turn' },
          });
          if (failure === 'truncated') event(res, 'message_stop');
        } else if (failure === 'truncated') {
          event(res, 'response.incomplete', {
            response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } },
          });
        } else event(res, 'response.output_text.done', { text: json });
        res.end();
      };
      const t = translator(config);
      const work = async () => {
        for await (const _ of t.translateBatchStream([
          { text: 'Hello', hash: 'a' },
          { text: 'Next', hash: 'b' },
        ])) {
        }
      };
      await expect(work()).rejects.toThrow();
      expect(await t.getCachedTranslation('a')).toBeNull();
      expect(await t.getCachedTranslation('b')).toBeNull();
      expect(requests).toHaveLength(1);
    },
  );

  test.each([false, true])(
    'cancellation closes the upstream HTTP request (stream=%s)',
    async (stream) => {
      let start;
      const ready = new Promise((resolve) => {
        start = resolve;
      });
      reply = (res) => {
        if (stream) begin(res, api);
        start({ closed: once(res, 'close') });
      };
      const controller = new AbortController();
      const work = (async () => {
        for await (const _ of translator(config).translateBatchStream(
          [{ text: 'Hello', hash: 'a' }],
          'nb',
          { signal: controller.signal, stream },
        )) {
        }
      })();
      const { closed } = await ready;
      controller.abort();
      await expect(work).rejects.toMatchObject({ name: 'AbortError' });
      await closed;
      expect(console.error).not.toHaveBeenCalled();
    },
  );
});

test.each([...protocols, ['chat/completions', { type: 'openai' }]])(
  '%s supports prefixed gateways, custom headers and prompt-only JSON',
  async (api, config) => {
    const response =
      api === 'chat/completions'
        ? { choices: [{ message: { content: json }, finish_reason: 'stop' }] }
        : output(api);
    reply = (res) => send(res, response);
    const t = translator({
      ...config,
      baseUrl: origin + (api === 'messages' ? '/gateway' : '/gateway/v1/'),
      headers: {
        Authorization: null,
        'x-api-key': 'alternative-key',
        ...(api === 'messages' ? { 'anthropic-version': '2023-06-01' } : {}),
      },
      temperature: null,
      reasoningEffort: null,
      structuredOutput: false,
    });
    expect(await t.getProvider().translate(['Hello', 'Next'], 'nb')).toEqual(translated);
    const { headers, path, body } = requests[0];
    expect(path).toBe('/gateway/v1/' + api);
    expect(headers.authorization).toBeUndefined();
    expect(headers['x-api-key']).toBe('alternative-key');
    if (api === 'messages') {
      expect(headers['anthropic-version']).toBe('2023-06-01');
      expect(body.max_tokens).toBe(8192);
    }
    for (const field of [
      'reasoning_effort',
      'reasoning',
      'temperature',
      'text',
      'response_format',
      'output_config',
    ]) {
      expect(body).not.toHaveProperty(field);
    }
    reply = (res) =>
      send(
        res,
        api === 'chat/completions'
          ? { choices: [{ message: { content: 'invalid' } }] }
          : output(api, 'invalid'),
      );
    await expect(t.getProvider().translate(['Hello', 'Next'], 'nb')).rejects.toThrow();
  },
);

test.each([
  [messages, { ...output('messages'), stop_reason: 'refusal' }],
  [messages, { ...output('messages'), stop_reason: 'max_tokens' }],
  [responses, { ...output('responses'), status: 'failed' }],
  [
    responses,
    {
      ...output('responses'),
      output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }],
    },
  ],
  [responses, output('responses', '{"translations":["Only one"]}')],
  [messages, output('messages', '{"translations":["One",false]}')],
])('rejects invalid provider output for %j', async (config, response) => {
  reply = (res) => send(res, response);
  await expect(
    translator(config).getProvider().translate(['Hello', 'Next'], 'nb'),
  ).rejects.toThrow();
});

test('Responses accepts completed output without deltas and rejects conflicting final output', async () => {
  const provider = translator(responses).getProvider();
  const stream = async () => {
    const results = [];
    for await (const item of provider.translateStream(['Hello', 'Next'], 'nb'))
      results.push(item.translation);
    return results;
  };
  reply = (res) => {
    begin(res, 'responses');
    event(res, 'response.completed', { response: output('responses') });
    res.end();
  };
  await expect(stream()).resolves.toEqual(translated);
  reply = (res) => {
    begin(res, 'responses');
    delta(res, 'responses', json);
    event(res, 'response.completed', {
      response: output('responses', '{"translations":["Other","Output"]}'),
    });
    res.end();
  };
  await expect(stream()).rejects.toThrow('differs');
});

test('cache identity separates protocols and explicit reasoning from model defaults', async () => {
  const values = new Map();
  const cache = {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => values.set(key, value),
  };
  const chat = translator({ type: 'openai' }, { cache });
  await chat.cacheTranslation('a', 'Chat');
  expect(
    await translator({ type: 'openai', api: 'chat-completions' }, { cache }).getCachedTranslation(
      'a',
    ),
  ).toBe('Chat');
  expect(
    await translator({ type: 'openai', reasoningEffort: null }, { cache }).getCachedTranslation(
      'a',
    ),
  ).toBe('Chat');
  expect(
    await translator({ type: 'openai', reasoningEffort: 'none' }, { cache }).getCachedTranslation(
      'a',
    ),
  ).toBeNull();
  const r = translator(responses, { cache });
  expect(await r.getCachedTranslation('a')).toBeNull();
  await r.cacheTranslation('a', 'Responses');
  const m = translator(messages, { cache });
  expect(await m.getCachedTranslation('a')).toBeNull();
  expect(
    await translator({ ...responses, structuredOutput: false }, { cache }).getCachedTranslation(
      'a',
    ),
  ).toBeNull();
  expect(
    await translator(
      { ...responses, headers: { 'x-model': 'other' } },
      { cache },
    ).getCachedTranslation('a'),
  ).toBeNull();
});

test.each([
  [{ ...responses, api: 'messages' }, /OpenAI API/],
  [{ ...messages, api: 'responses' }, /messages/],
  [{ ...messages, maxCompletionTokens: 0 }, /positive integer/],
  [{ ...messages, temperature: 0.1 }, /temperature/],
  [{ ...messages, reasoningEffort: 'minimal' }, /reasoningEffort/],
])('validates provider settings %j before making requests', (provider, pattern) => {
  expect(() => translator(provider)).toThrow(pattern);
  expect(requests).toHaveLength(0);
});

test.each(['chat-completions', 'responses'])(
  '%s defaults to an OpenAI model without changing the existing gateway fallback',
  (api) => {
    const old = process.env;
    process.env = { ...old };
    delete process.env.OPENAI_MODEL;
    delete process.env.OPENAI_BASE_URL;
    try {
      const modelFor = (baseUrl) =>
        translator({ type: 'openai', api, baseUrl, model: undefined }).getProvider().getModelInfo()
          .name;
      expect(modelFor()).toBe('gpt-5.4-mini');
      expect(modelFor('https://api.openai.com/v1/')).toBe('gpt-5.4-mini');
      expect(modelFor(origin + '/v1')).toBe('gpt-5.2-mini');
      process.env.OPENAI_BASE_URL = origin + '/v1';
      expect(modelFor()).toBe('gpt-5.2-mini');
      process.env.OPENAI_MODEL = 'vendor/model';
      expect(modelFor()).toBe('vendor/model');
    } finally {
      process.env = old;
    }
  },
);

test.each([
  ['messages', messages, 'https://api.anthropic.com/v1/messages', 'ANTHROPIC'],
  ['responses', responses, 'https://api.openai.com/v1/responses', 'OPENAI'],
  ['chat', { type: 'openai' }, 'https://api.openai.com/v1/chat/completions', 'OPENAI'],
])(
  '%s uses only its own credentials and model on the default host',
  async (api, config, url, env) => {
    const values = {
      OPENAI_API_KEY: 'openai-fixture',
      OPENAI_MODEL: 'openai-model',
      ANTHROPIC_API_KEY: 'anthropic-fixture',
      ANTHROPIC_MODEL: 'anthropic-model',
    };
    const old = process.env;
    process.env = { ...old, ...values };
    delete process.env.OPENAI_BASE_URL;
    delete process.env.ANTHROPIC_BASE_URL;
    try {
      const fetch = jest
        .spyOn(global, 'fetch')
        .mockImplementation(async () =>
          Response.json(
            api === 'chat'
              ? { choices: [{ message: { content: json }, finish_reason: 'stop' }] }
              : output(api),
          ),
        );
      const provider = new Tstlai({ targetLang: 'nb', provider: config });
      instances.push(provider);
      await expect(provider.getProvider().translate(['Hello', 'Next'], 'nb')).resolves.toEqual(
        translated,
      );
      const [endpoint, init] = fetch.mock.calls[0];
      expect(String(endpoint)).toBe(url);
      expect(new Headers(init.headers).get('authorization')).toBe(
        'Bearer ' + values[env + '_API_KEY'],
      );
      expect(JSON.parse(init.body).model).toBe(values[env + '_MODEL']);
    } finally {
      process.env = old;
    }
  },
);

test.each(protocols)(
  'CLI generates a file through %s with independently configured bases',
  async (api) => {
    const { execFile } = require('node:child_process');
    const { promisify } = require('node:util');
    const { mkdtemp, writeFile, readFile, rm } = require('node:fs/promises');
    const { tmpdir } = require('node:os');
    const { join } = require('node:path');
    const temp = await mkdtemp(join(tmpdir(), 'tstlai-protocol-'));
    try {
      const file = join(temp, 'en.json');
      await writeFile(file, JSON.stringify({ title: 'Hello', label: 'Next' }));
      reply = (res) => send(res, output(api));
      const env = {
        ...process.env,
        OPENAI_BASE_URL: origin + '/openai/v1',
        ANTHROPIC_BASE_URL: origin + '/anthropic/v1/',
        OPENAI_API_KEY: 'openai-only',
        ANTHROPIC_API_KEY: 'messages-only',
      };
      await promisify(execFile)(
        process.execPath,
        [
          '-r',
          require.resolve('ts-node/register/transpile-only'),
          join(__dirname, '../src/cli/index.ts'),
          'generate',
          '-i',
          file,
          '-l',
          'nb',
          '--api',
          api,
          '--model',
          'test/override',
          '--prompt-only',
        ],
        { env, timeout: 10000 },
      );
      const { path, headers, body } = requests[0];
      expect(path).toBe(api === 'messages' ? '/anthropic/v1/messages' : '/openai/v1/responses');
      expect(headers.authorization).toBe(
        api === 'messages' ? 'Bearer messages-only' : 'Bearer openai-only',
      );
      expect(body.model).toBe('test/override');
      expect(body).not.toHaveProperty('text');
      expect(body).not.toHaveProperty('output_config');
      expect(JSON.parse(await readFile(join(temp, 'nb_NO.json'), 'utf8'))).toEqual({
        title: translated[0],
        label: translated[1],
      });
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
  15000,
);
