/**
 * Sum1namedAlan chat endpoint (Cloudflare Pages Function).
 *
 * An AI study companion for the work of Alan Watts. See lib/alan-core.js for
 * the prompt, the crisis floor and the output guard.
 */

import {
  PRIMARY_MODEL,
  FALLBACK_MODEL,
  MAX_MESSAGE_CHARS,
  allowedOrigin,
  detectCrisis,
  CRISIS_RESPONSE,
  HARM_TO_OTHERS_RESPONSE,
  sanitizeHistory,
  buildSystemPrompt,
  looksLikeImpersonation,
  IMPERSONATION_CORRECTION,
  SAFE_FALLBACK,
  extractModelText,
} from '../../lib/alan-core.js';

const GATEWAY = { gateway: { id: 'sum1namedalan' } };
const MAX_BODY_BYTES = 40_000;

// Best-effort limiter. It lives in one isolate's memory, so it slows a single
// noisy client but is not a guarantee across Cloudflare's network.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 12;
const hits = new Map();

function rateLimited(ip, now = Date.now()) {
  if (!ip) return false;
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > MAX_PER_WINDOW;
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers });
}

async function runModel(env, model, messages) {
  const result = await env.AI.run(
    model,
    // Thinking is off: with it on, these models spend the whole token budget on
    // hidden reasoning and return nothing visible (same setting HAL uses).
    { messages, temperature: 0.6, max_tokens: 1024, stream: false, chat_template_kwargs: { enable_thinking: false } },
    GATEWAY,
  );
  return extractModelText(result);
}

async function generate(env, messages) {
  try {
    return { text: await runModel(env, PRIMARY_MODEL, messages), model: PRIMARY_MODEL };
  } catch (primaryError) {
    console.log('Primary model failed, using fallback:', primaryError?.message);
    return { text: await runModel(env, FALLBACK_MODEL, messages), model: FALLBACK_MODEL };
  }
}

export async function onRequest(context) {
  const { request, env } = context;

  const origin = allowedOrigin(request.headers.get('Origin'));
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
    Vary: 'Origin',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') {
    return json({ error: 'Use POST.' }, 405, { ...headers, Allow: 'POST, OPTIONS' });
  }
  if (rateLimited(request.headers.get('CF-Connecting-IP'))) {
    return json({ error: 'Too many messages. Please wait a minute.' }, 429, headers);
  }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return json({ error: 'Message too large.' }, 413, headers);
    }
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'Send JSON with a "message" field.' }, 400, headers);
  }

  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) {
    return json({ error: 'Send JSON with a "message" field.' }, 400, headers);
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    return json({ error: `Please keep messages under ${MAX_MESSAGE_CHARS} characters.` }, 413, headers);
  }

  // Crisis floor: fixed text, no model call.
  const crisis = detectCrisis(message);
  if (crisis) {
    return json(
      {
        response: crisis === 'harm_to_others' ? HARM_TO_OTHERS_RESPONSE : CRISIS_RESPONSE,
        model: 'safety-floor',
        safety: crisis,
      },
      200,
      headers,
    );
  }

  if (!env.AI) {
    console.error('env.AI is not available');
    return json({ error: 'AI service not configured.' }, 500, headers);
  }

  const messages = [
    { role: 'system', content: buildSystemPrompt(body.currentSection) },
    ...sanitizeHistory(body.history),
    { role: 'user', content: message },
  ];

  try {
    let { text, model } = await generate(env, messages);
    let guard = 'pass';

    if (looksLikeImpersonation(text)) {
      guard = 'rewritten';
      const retry = await generate(env, [
        ...messages,
        { role: 'assistant', content: text },
        { role: 'user', content: IMPERSONATION_CORRECTION },
      ]);
      text = retry.text;
      model = retry.model;
      if (looksLikeImpersonation(text)) {
        guard = 'fallback';
        text = SAFE_FALLBACK;
      }
    }

    if (!text) {
      guard = 'fallback';
      text = SAFE_FALLBACK;
    }

    return json({ response: text, model: model.split('/').pop(), guard }, 200, headers);
  } catch (error) {
    console.error('Chat error:', error?.message);
    return json({ error: 'Failed to generate a response. Please try again.' }, 500, headers);
  }
}
