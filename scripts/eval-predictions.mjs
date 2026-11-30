// Manual evaluation of AI reply suggestions (predictions spec, task 6).
//
// THIS COSTS MONEY. Every question is a real Claude API call billed to the ANTHROPIC_API_KEY of
// the server you point it at. Run it only against your own `vercel dev` or deployment, with your
// own key, and never in CI. `--dry-run` prints the questions and the no-AI baseline for free.
//
// Usage:
//   node scripts/eval-predictions.mjs [endpoint] [--dry-run]
//   endpoint defaults to $PREDICT_ENDPOINT, then http://localhost:5173/api/predict
//
// For each scripted caregiver question it asks /api/predict for replies (nothing typed yet, so the
// app lists AI replies first), finds the first reply that matches the intended answer, and
// compares two costs in switch presses (one press per Morse dot or dash):
//   - typing that reply in Morse, with SPACE between words and no predictions at all;
//   - picking it from the list: NEXT once per position (the first NEXT highlights item 1), then
//     ACCEPT.
// Speaking the message costs the same either way, so it is left out. When no reply matches, the
// user types their answer and nothing is saved. Morse codes mirror src/engine/codec.ts.

// prettier-ignore
const CHAR_CODES = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..',
  J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.',
  S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....',
  7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.',
  '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...', ';': '-.-.-.', '-': '-....-',
  '"': '.-..-.', '@': '.--.-.',
};
const CONTROLS = { SPACE: '..--', NEXT: '.-.-', ACCEPT: '---.' };

/**
 * Scripted caregiver questions. `target` is what the user means to say; a reply matches when it
 * starts with `startsWith` or contains any word in `anyOf` (case-insensitive).
 */
const QUESTIONS = [
  { heard: 'Are you cold?', target: 'Yes, a blanket please', startsWith: 'yes' },
  { heard: 'Are you in pain?', target: 'No', startsWith: 'no' },
  { heard: 'Do you want some water?', target: 'Yes please', startsWith: 'yes' },
  { heard: 'Would you like tea or coffee?', target: 'Tea please', anyOf: ['tea'] },
  {
    heard: 'How are you feeling today?',
    target: 'Fine, thank you',
    anyOf: ['fine', 'good', 'okay', 'ok'],
  },
  { heard: 'Do you need the toilet?', target: 'Yes', startsWith: 'yes' },
  { heard: 'Shall I turn the light off?', target: 'Yes please', startsWith: 'yes' },
  { heard: 'Is the TV too loud?', target: 'Yes, turn it down', startsWith: 'yes' },
  { heard: 'Did you sleep well?', target: 'No, not really', startsWith: 'no' },
  { heard: 'Do you want to sit up?', target: 'Yes', startsWith: 'yes' },
  { heard: 'Are you hungry?', target: 'No, not now', startsWith: 'no' },
  { heard: 'Should I call the nurse?', target: 'Yes please', startsWith: 'yes' },
  {
    heard: 'Where does it hurt?',
    target: 'My back',
    anyOf: ['back', 'head', 'chest', 'stomach', 'leg', 'arm', 'neck'],
  },
  {
    heard: 'What would you like for lunch?',
    target: 'Soup please',
    anyOf: ['soup', 'sandwich', 'salad'],
  },
  { heard: 'Do you want me to stay a bit longer?', target: 'Yes please stay', startsWith: 'yes' },
  { heard: 'Are you comfortable?', target: 'No', startsWith: 'no' },
  { heard: 'Would you like the window open?', target: 'Yes', startsWith: 'yes' },
  { heard: 'Is your pillow all right?', target: 'No, higher please', startsWith: 'no' },
  { heard: 'Do you want to watch television?', target: 'No thanks', startsWith: 'no' },
  { heard: 'Shall I read to you for a while?', target: 'Yes please', startsWith: 'yes' },
  { heard: 'Are you warm enough?', target: "No, I'm cold", startsWith: 'no' },
  { heard: 'Do you need your glasses?', target: 'Yes', startsWith: 'yes' },
  { heard: 'Would you like to see your family today?', target: 'Yes', startsWith: 'yes' },
  { heard: 'Is anything bothering you?', target: 'Yes, my back', startsWith: 'yes' },
  { heard: 'Can I get you anything?', target: 'Water please', anyOf: ['water', 'drink'] },
  { heard: 'Do you want the radio on?', target: 'No thanks', startsWith: 'no' },
  {
    heard: 'How did you sleep last night?',
    target: 'Badly',
    anyOf: ['badly', 'bad', 'not well', 'poorly', 'not great'],
  },
  { heard: 'Are you tired?', target: 'Yes', startsWith: 'yes' },
  { heard: 'Do you want to rest now?', target: 'Yes', startsWith: 'yes' },
  { heard: 'Shall I come back later?', target: 'Yes please', startsWith: 'yes' },
];

/** Switch presses to type `text` in Morse: every dot and dash, plus SPACE between words. */
function morsePresses(text) {
  let presses = 0;
  for (const ch of text.toUpperCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim()) {
    if (ch === ' ') presses += CONTROLS.SPACE.length;
    else presses += CHAR_CODES[ch]?.length ?? 0; // characters Morse cannot send are skipped
  }
  return presses;
}

/** Presses to pick the item at `index` (0-based) from the suggestion list. */
function pickPresses(index) {
  return (index + 1) * CONTROLS.NEXT.length + CONTROLS.ACCEPT.length;
}

function matches(reply, q) {
  const s = reply.toLowerCase();
  if (q.startsWith && s.startsWith(q.startsWith)) return true;
  return (q.anyOf ?? []).some((w) => new RegExp(`\\b${w}\\b`).test(s));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ask(endpoint, requestId, heard) {
  const started = Date.now();
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId, text: '', partialWord: '', heard }),
      signal: AbortSignal.timeout(15_000),
    });
    const ms = Date.now() - started;
    if (!res.ok) return { replies: [], ms, error: `HTTP ${res.status}` };
    const body = await res.json();
    const replies = Array.isArray(body?.replies)
      ? body.replies.filter((r) => typeof r === 'string')
      : [];
    return { replies, ms };
  } catch (err) {
    return { replies: [], ms: Date.now() - started, error: err?.name ?? 'request failed' };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const endpoint =
    args.find((a) => !a.startsWith('--')) ??
    process.env.PREDICT_ENDPOINT ??
    'http://localhost:5173/api/predict';

  console.log(dryRun ? 'Dry run: no requests are sent.\n' : `Endpoint: ${endpoint}\n`);
  let typedTotal = 0;
  let pickedTotal = 0;
  let matched = 0;
  const latencies = [];

  for (const [i, q] of QUESTIONS.entries()) {
    const started = Date.now();
    const { replies, ms, error } = dryRun
      ? { replies: [], ms: 0 }
      : await ask(endpoint, i + 1, q.heard);
    if (!dryRun && !error) latencies.push(ms);
    const at = replies.findIndex((r) => matches(r, q));
    const chosen = at >= 0 ? replies[at] : q.target;
    const typed = morsePresses(chosen);
    const picked = at >= 0 ? pickPresses(at) : typed;
    typedTotal += typed;
    pickedTotal += picked;
    if (at >= 0) matched += 1;

    console.log(`${String(i + 1).padStart(2)}. Caregiver: "${q.heard}"`);
    if (error) console.log(`    error: ${error}`);
    replies.forEach((r, k) => console.log(`    ${k === at ? '*' : ' '} ${k + 1}. ${r}`));
    const verdict = at >= 0 ? `picked #${at + 1}` : `typed "${chosen}"`;
    console.log(
      `    typing: ${typed} presses, with AI: ${picked} (${verdict})${dryRun ? '' : `, ${ms} ms`}\n`,
    );

    // Stay under the proxy's 30 requests per minute.
    if (!dryRun) await sleep(Math.max(0, 2100 - (Date.now() - started)));
  }

  const saved = typedTotal === 0 ? 0 : (100 * (typedTotal - pickedTotal)) / typedTotal;
  console.log('Summary');
  console.log(`  questions with a matching reply: ${matched}/${QUESTIONS.length}`);
  console.log(`  presses without predictions: ${typedTotal}`);
  console.log(`  presses with AI replies:     ${pickedTotal}`);
  console.log(`  inputs saved: ${saved.toFixed(1)}%`);
  if (latencies.length > 0) {
    latencies.sort((a, b) => a - b);
    const median = latencies[Math.floor(latencies.length / 2)];
    console.log(`  median latency: ${median} ms (max ${latencies.at(-1)} ms)`);
  }
}

await main();
