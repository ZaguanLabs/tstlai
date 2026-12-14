import { translatePage } from '/browser.mjs';

const target = document.querySelector('#translation');
const language = document.querySelector('select');
const button = document.querySelector('button');
const status = document.querySelector('[role=status]');
const progress = document.querySelector('progress');
let active;

async function start() {
  active?.abort();
  const controller = new AbortController();
  active = controller;
  target.lang = 'en';
  target.setAttribute('aria-busy', 'true');
  status.textContent = 'Translating…';
  progress.value = 0;
  button.textContent = 'Stop';
  button.dataset.running = 'true';

  try {
    await translatePage({
      root: target,
      targetLang: language.value,
      signal: controller.signal,
      onProgress(completed, total) {
        status.textContent = `${completed} of ${total} translated`;
        progress.max = total;
        progress.value = completed;
      },
    });
    if (controller.signal.aborted) return;
    target.lang = language.value;
    status.textContent = 'Translation complete';
  } catch (error) {
    if (active !== controller) return;
    status.textContent = controller.signal.aborted
      ? 'Translation stopped'
      : 'Translation failed. Replay to retry.';
  } finally {
    if (active === controller) {
      target.setAttribute('aria-busy', 'false');
      active = undefined;
      button.dataset.running = 'false';
      button.textContent = 'Replay stream';
    }
  }
}

button.addEventListener('click', () => (active ? active.abort() : start()));
language.addEventListener('change', start);
start();
