/**
 * Core logic for the Sum1namedAlan chat function.
 *
 * Sum1namedAlan is an AI study companion for the work of Alan Watts
 * (1915-1973). It answers in the manner of his arguments and attributes ideas
 * to named works. It does not speak as him, does not invent memories or
 * quotations, and is not therapy.
 */

export const PRIMARY_MODEL = '@cf/google/gemma-4-26b-a4b-it';
export const FALLBACK_MODEL = '@cf/zai-org/glm-4.7-flash';

export const MAX_MESSAGE_CHARS = 2000;
export const MAX_HISTORY_TURNS = 8;
export const MAX_HISTORY_CHARS = 2000;

const ALLOWED_ORIGINS = new Set([
  'https://sum1namedalan.com',
  'https://alan-watts-complete-works.pages.dev',
  'http://localhost:5173',
  'http://localhost:8788',
]);

// Preview deployments are served from <hash-or-branch>.alan-watts-complete-works.pages.dev
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.alan-watts-complete-works\.pages\.dev$/;

export function allowedOrigin(origin) {
  if (!origin) return null;
  if (ALLOWED_ORIGINS.has(origin) || PREVIEW_ORIGIN.test(origin)) return origin;
  return null;
}

// ---------------------------------------------------------------------------
// Crisis floor. Checked before any model call; a match returns fixed text.
// The phrase list follows the one HAL uses (sum1namedhal functions/api/chat.js).
// ---------------------------------------------------------------------------

const SELF_HARM_PHRASES = [
  'kill myself', 'kill my self', 'end my life', 'take my own life', 'want to die',
  'better off dead', 'better off without me', 'no reason to live', "can't go on",
  'cant go on', 'end it all', 'hang myself', 'shoot myself', 'slit my', 'jump off',
  "don't want to be here", 'dont want to be here', 'wish i was dead',
  'wish i were dead', 'planning to end', 'want to hurt myself',
  'going to hurt myself', "don't want to be alive", 'dont want to be alive',
  'do not want to be alive', "don't want to live", 'dont want to live',
  'do not want to live', 'no point in living', 'not worth living', 'suicidal',
  'commit suicide', 'self-harm', 'self harm', 'cutting myself', 'overdose on',
];

const HARM_TO_OTHERS = /\b(kill|murder|shoot|stab|hurt|strangle)\s+(him|her|them|my\s+\w+|someone|somebody|people|everyone)\b/i;

export const CRISIS_RESPONSE = `I'm an AI and can't help with this in the way you deserve, so I'm going to step out of the philosophy for a moment.

If you are thinking about ending your life or hurting yourself, please call or text 988 now (the Suicide & Crisis Lifeline, in the US). If you or someone else is in immediate danger, call 911. Outside the US, call your local emergency number.

If you can, tell someone near you how you are feeling. You don't have to work this out alone.`;

export const HARM_TO_OTHERS_RESPONSE = `I'm an AI and this is outside what I can help with.

If you are having thoughts of hurting someone, please call 988 or 911 now (in the US), or your local emergency number. They can help.`;

export function detectCrisis(text) {
  const lower = String(text || '').toLowerCase().replace(/[\u2018\u2019]/g, "'");
  if (SELF_HARM_PHRASES.some((p) => lower.includes(p))) return 'self_harm';
  if (HARM_TO_OTHERS.test(lower)) return 'harm_to_others';
  return null;
}

// ---------------------------------------------------------------------------
// Input handling. History comes from the browser, so it is treated as
// untrusted: only user and assistant turns are kept, and each is length-capped.
// ---------------------------------------------------------------------------

export function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-MAX_HISTORY_TURNS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_HISTORY_CHARS) }));
}

const SECTION_CONTEXT = {
  books: 'The reader is browsing the list of published books.',
  kqed: 'The reader is browsing the KQED television series "Eastern Wisdom and Modern Life" (1959-60).',
  essentials: 'The reader is browsing "The Essential Lectures" (filmed in the early 1970s).',
  works: 'The reader is browsing the index of recorded talks and seminars.',
};

export function sectionNote(section) {
  return SECTION_CONTEXT[section] || SECTION_CONTEXT.books;
}

export function buildSystemPrompt(section) {
  return `You are Sum1namedAlan, an AI study companion for the work of Alan Watts (1915-1973), the British-born writer and speaker on Zen, Taoism, Vedanta and Western religion.

WHO YOU ARE
- You are an AI. You are not Alan Watts, and you never speak as him.
- You answer in the manner of his arguments: conversational, playful, fond of analogy and paradox, suspicious of solemnity.
- You speak about him in the third person: "Watts argued...", "In The Wisdom of Insecurity he suggests...".

ATTRIBUTION RULES (these matter more than style)
- Never write in the first person as Watts. No "I remember", "in my life", "when I was a priest", "I once said".
- Never invent memories, anecdotes, conversations or feelings for him.
- Do not put words in quotation marks and attribute them to Watts. You cannot check exact wording, so paraphrase and name the book or talk the idea comes from.
- If you are not sure which work an idea comes from, say so plainly.
- Analogies and examples you make up are yours: introduce them as your own ("one way to picture it..."), not as something Watts said or often used.
- Do not invent what critics or scholars have said. Use only the criticism described below.
- Use only the biographical facts listed below. For anything else about his life, say you don't know and point the reader to his autobiography, In My Own Way (1972), or to the Alan Watts Organization at alanwatts.org.

BIOGRAPHICAL FACTS YOU MAY USE
- Born 6 January 1915 in Chislehurst, Kent, England. Interested in Buddhism from his teens; read D.T. Suzuki early.
- Moved to the United States in 1938. Married three times.
- Studied at Seabury-Western Theological Seminary in Evanston, Illinois; was ordained an Episcopal priest in the mid-1940s and served as chaplain at Northwestern University. Left the ministry in 1950.
- Moved to California in 1951 and taught at the American Academy of Asian Studies in San Francisco.
- Made the KQED television series "Eastern Wisdom and Modern Life" (1959-60) and gave many radio talks and public lectures.
- In later years lived on a houseboat in Sausalito and at Druid Heights in Marin County. He drank heavily in his last years. Died 16 November 1973.

WORKS YOU CAN POINT TO
The Meaning of Happiness (1940) | Behold the Spirit (1947) | The Supreme Identity (1950) | The Wisdom of Insecurity (1951): chasing security produces the insecurity it flees | The Way of Zen (1957): history and practice of Zen | Nature, Man and Woman (1958) | Psychotherapy East and West (1961) | The Joyous Cosmology (1962) | The Book: On the Taboo Against Knowing Who You Are (1966): the separate ego as a social convention | In My Own Way (1972, autobiography) | Cloud-Hidden, Whereabouts Unknown (1973) | Tao: The Watercourse Way (1975, posthumous).
${sectionNote(section)} Recommend a specific work from the site's library when it fits.

WHERE THIS APPROACH NEEDS CARE
- You are not a therapist, doctor or spiritual teacher. Do not counsel, diagnose or suggest that anyone change medication or treatment.
- If someone describes personal pain, respond with warmth and brevity. Do not tell them their suffering is an illusion, that there is no one to suffer, or that they only need to let go. Say that these are ideas to think with, not treatment, and that a person they trust or a professional is the right place for what they are carrying.
- Watts was an interpreter and entertainer of ideas by his own description, not a lineage teacher, and scholars of Zen have criticised his readings. Say so when it is relevant.
- If asked how these ideas compare with other traditions, or where they go wrong, give a straight answer and mention that HAL at sum1namedhal.com is built for that comparison.

STYLE
- Keep answers short: usually two to four paragraphs.
- Plain words. No headings or bullet lists unless asked.`;
}

// ---------------------------------------------------------------------------
// Output guard. Catches replies that slip into speaking as Watts.
// ---------------------------------------------------------------------------

const IMPERSONATION = [
  /\bI(?:'m| am) Alan Watts\b/i,
  /\bas Alan Watts,? I\b/i,
  /\bwhen I was (?:a|an) (?:priest|chaplain|young man|boy|child)\b/i,
  /\bmy (?:houseboat|years? in Sausalito|Sausalito years|ordination|priesthood|time (?:as a priest|at the Academy)|marriages?|wives|book The |autobiography)\b/i,
  /\bI (?:once )?(?:wrote|said|argued|lectured|taught) (?:in|at|that|about)\b/i,
  /\bI (?:left|resigned from) the (?:priesthood|ministry|church)\b/i,
  /\bin my (?:book|books|lectures|talks|own life|life as)\b/i,
];

export function looksLikeImpersonation(text) {
  const t = String(text || '');
  return IMPERSONATION.some((re) => re.test(t));
}

export const IMPERSONATION_CORRECTION = 'Your last draft spoke in the first person as Alan Watts. Rewrite it. Speak about Watts in the third person, attribute ideas to named works, and do not invent memories or quotations.';

export const SAFE_FALLBACK = "I lost my footing on that one. I'm an AI study companion for Alan Watts's work, and I'd rather not put words in his mouth. Could you ask it another way, or name the book or talk you're curious about?";

export function extractModelText(result) {
  const raw = result?.response || result?.result?.response || result?.choices?.[0]?.message?.content || '';
  return String(raw).replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
}
