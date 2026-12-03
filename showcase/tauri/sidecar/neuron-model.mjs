// The local model behind the Neuron Core's model broker (Milestone 4). Host side only: this file is never copied into a
// Neuron's sandbox, and no Neuron ever talks to the model. The Core calls the adapter on a worker's or the Speaker's
// behalf, under the live assignment's credential, identity, expiry, revocation, emergency stop and model budget
// (neuron-core.mjs), and drops any answer that arrives after the assignment has ended.
//
// The adapter talks to Ollama on this machine's loopback only, with Node's built-in fetch (no dependencies), strict
// JSON output, temperature 0 and a fixed seed. Any other host is refused.
//
// The demo model below is a DEMO-ONLY modified (abliterated) Qwen 3.5 4B checkpoint. It is not a permanent model choice
// for Griffin, not stock Qwen, and not reviewed for production use; reports name it as such.

export const DEMO_MODEL_ID = 'hf.co/mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF:Q4_K_M';
export const DEMO_MODEL_LABEL = 'DEMO MODEL (demo-only, not a permanent Griffin model choice)';
export const DEMO_MODEL_DISCLAIMER = 'Demo-only modified (abliterated) Qwen 3.5 4B GGUF checkpoint served by local Ollama. '
  + 'Not stock Qwen, not a permanent model choice for Griffin, not reviewed for production use. Small local models can be '
  + 'wrong or unreliable; every answer is checked by the Core and reviewed by the Speaker before it is accepted.';
export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export class ModelError extends Error {
  constructor(code, message = code) { super(message); this.code = code; }
}

/**
 * An adapter the Core can broker: { id, label, disclaimer, demo, chat({ system, user, maxTokens, signal }) }.
 * chat resolves to { text, promptTokens, outputTokens } and rejects when aborted.
 */
export function createOllamaAdapter({
  baseUrl = DEFAULT_OLLAMA_URL, model = DEMO_MODEL_ID, label = DEMO_MODEL_LABEL, disclaimer = DEMO_MODEL_DISCLAIMER,
  demo = true, seed = 7, numCtx = 8192, keepAlive = '10m', fetchImpl = globalThis.fetch,
} = {}) {
  const url = new URL(baseUrl);
  if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname)) throw new ModelError('not_local', 'the model broker only talks to a model on this machine (loopback)');
  const endpoint = new URL('/api/chat', url).href;

  return Object.freeze({
    id: model,
    label,
    disclaimer,
    demo,
    provider: 'ollama (local)',
    // `messages` (earlier turns, { role: 'user' | 'assistant', content }) replaces the single `user` turn, and
    // `json: false` asks for plain text: both are for Griffin's Home chat (griffin-home.mjs). The Core's broker keeps
    // the defaults (one user turn, strict JSON).
    async chat({ system, user, messages, json = true, maxTokens = 1024, signal }) {
      const turns = Array.isArray(messages) ? messages.map(({ role, content }) => ({ role, content })) : [{ role: 'user', content: user }];
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal,
        body: JSON.stringify({
          model, stream: false, think: false, ...(json ? { format: 'json' } : {}), keep_alive: keepAlive,
          options: { temperature: 0, top_k: 1, seed, num_ctx: numCtx, num_predict: Math.max(16, Math.min(maxTokens, 4096)) },
          messages: [{ role: 'system', content: system }, ...turns],
        }),
      });
      if (!res.ok) throw new ModelError('model_http', `local model answered HTTP ${res.status}`);
      const body = await res.json();
      const text = body?.message?.content;
      if (typeof text !== 'string') throw new ModelError('model_malformed', 'local model reply had no message content');
      return { text, promptTokens: Number(body.prompt_eval_count) || 0, outputTokens: Number(body.eval_count) || 0 };
    },
    /** Whether the local runtime is up and has this model (no pulling, ever). */
    async available({ signal } = {}) {
      try {
        const res = await fetchImpl(new URL('/api/tags', url).href, { signal: signal ?? AbortSignal.timeout(3000) });
        if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
        const tags = await res.json();
        return (tags.models ?? []).some((m) => m.name === model || m.model === model) ? { ok: true } : { ok: false, error: 'model_not_installed' };
      } catch (e) { return { ok: false, error: e.code ?? e.cause?.code ?? e.name }; }
    },
  });
}
