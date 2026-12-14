import { setTimeout as delay } from 'node:timers/promises';

// Fixed copy keeps the demo reproducible offline. The server only accepts these strings.
export const passage = [
  {
    en: 'A morning on the fjord',
    nb: 'En morgen på fjorden',
    es: 'Una mañana en el fiordo',
    fr: 'Un matin sur le fjord',
    ja: 'フィヨルドの朝',
  },
  {
    en: 'The first ferry leaves Oslo before the cafés open. We take our coffee on deck.',
    nb: 'Den første fergen går fra Oslo før kafeene åpner. Vi drikker kaffen på dekk.',
    es: 'El primer ferry sale de Oslo antes de que abran las cafeterías. Tomamos el café en cubierta.',
    fr: 'Le premier ferry quitte Oslo avant l’ouverture des cafés. Nous prenons notre café sur le pont.',
    ja: 'カフェが開く前に、始発のフェリーがオスロを出ます。デッキでコーヒーを飲みます。',
  },
  {
    en: 'A red cabin comes into view between the pines. Its reflection trembles as we pass.',
    nb: 'En rød hytte kommer til syne mellom furutrærne. Speilbildet skjelver idet vi passerer.',
    es: 'Entre los pinos asoma una cabaña roja. Su reflejo tiembla a nuestro paso.',
    fr: 'Une cabane rouge apparaît entre les pins. Son reflet tremble à notre passage.',
    ja: '松の木の間に赤い小屋が見えてきます。船が通り過ぎると、水面に映る小屋が揺れます。',
  },
  {
    en: 'At the next island, we follow a narrow path down to the water.',
    nb: 'På neste øy følger vi en smal sti ned til vannet.',
    es: 'En la siguiente isla, seguimos un sendero estrecho hasta la orilla.',
    fr: 'Sur l’île suivante, nous empruntons un sentier étroit qui descend jusqu’à l’eau.',
    ja: '次の島では、細い小道をたどって水辺に下ります。',
  },
  {
    en: 'By the time the mist lifts, we have the whole beach to ourselves.',
    nb: 'Da tåken letter, har vi hele stranden for oss selv.',
    es: 'Cuando se levanta la niebla, tenemos toda la playa para nosotros.',
    fr: 'Quand la brume se lève, la plage est à nous seuls.',
    ja: '霧が晴れる頃には、浜辺には私たちしかいません。',
  },
];

export const sampleProvider = {
  getModelInfo: () => ({ name: 'local-sample', capabilities: ['streaming'] }),
  async translate(texts, locale) {
    return texts.map((text) => passage.find((line) => line.en === text)[locale]);
  },
  async *translateStream(texts, locale, _terms, _context, _glossary, _style, { signal }) {
    const translations = await this.translate(texts, locale);
    for (const [index, translation] of translations.entries()) {
      await delay(700, undefined, { signal });
      yield { index, translation };
    }
  },
};
