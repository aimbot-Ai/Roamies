import { LOCAL_NO_API_KEY, providerRegistry, StreamResult } from '@kenkaiiii/gg-ai';
import { registerRuntimeModels } from '@kenkaiiii/gg-core';

export const QWEN_PROVIDER = 'qwen';
export const QWEN_MODEL_ID = 'griffin-qwen';
export const activeModelProvider = (provider) => provider === QWEN_PROVIDER;

export function resolveQwen(env = process.env) {
  const endpoint = env.GRIFFIN_QWEN_BASE_URL?.trim();
  const mode = env.GRIFFIN_MODEL_MODE?.trim() || (endpoint ? 'live' : 'mock');
  if (mode === 'mock') return { mode };
  if (mode !== 'live') return { mode, error: 'Set GRIFFIN_MODEL_MODE to mock or live.' };
  let url;
  try { url = new URL(endpoint); } catch {}
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    return { mode, error: 'Set GRIFFIN_QWEN_BASE_URL to the HTTP(S) base URL of your Qwen server, typically ending in /v1.' };
  }
  const model = env.GRIFFIN_QWEN_MODEL?.trim();
  if (!model) return { mode, error: 'Set GRIFFIN_QWEN_MODEL to the Qwen model ID served by your endpoint.' };
  return { mode, baseUrl: url.href.replace(/\/+$/, ''), model, apiKey: env.GRIFFIN_QWEN_API_KEY?.trim() || LOCAL_NO_API_KEY };
}

const imageInput = (messages) => messages?.some(({ content }) => Array.isArray(content) &&
  content.some((part) => part.type === 'image'));
const visionUnavailable = /(?:does not|doesn't|cannot|can't|not) support (?:\w+ ){0,3}(?:vision|images?|image_url|multimodal)|(?:vision|image input|multimodal).{0,60}(?:not supported|unsupported|disabled)|text.only|no vision/i;

export function qwenStream(config, options, timeoutMs = 120_000) {
  const signal = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(options.signal ? [options.signal] : [])]);
  const run = async function* () {
    signal.throwIfAborted();
    if (config.error) throw new Error(config.error);
    if (config.mode === 'mock') {
      const parts = ['G.R.I.F.F.I.N. is running in Qwen mock mode. ', 'Connect a Qwen endpoint for live responses.'];
      for (const text of parts) yield { type: 'text_delta', text };
      yield { type: 'done', stopReason: 'end_turn' };
      return { message: { role: 'assistant', content: [{ type: 'text', text: parts.join('') }] }, stopReason: 'end_turn', usage: { inputTokens: 0, outputTokens: 0 } };
    }
    const stream = providerRegistry.get('local').stream({
      ...options, provider: 'local', model: config.model, baseUrl: config.baseUrl, apiKey: config.apiKey, signal,
      fetch: (url, init) => fetch(url, { ...init, redirect: 'error' }),
    });
    stream.response.catch(() => {});
    try {
      for await (const event of stream) yield event;
      return await stream;
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      const status = Number(error.statusCode);
      if ([400, 415, 422, 501].includes(status) && imageInput(options.messages) && visionUnavailable.test(error.message)) {
        throw new Error('This Qwen endpoint does not support image input. Choose a vision-capable model to read images.');
      }
      throw new Error(Number.isInteger(status) && status >= 400 && status <= 599
        ? `Qwen endpoint returned HTTP ${status}. Check the model, endpoint and credentials.`
        : 'Qwen endpoint request failed. Check that the server is running and supports chat completions.');
    }
  };
  return new StreamResult(run());
}

export function registerQwen(config) {
  registerRuntimeModels([{
    id: QWEN_MODEL_ID, provider: QWEN_PROVIDER, name: config.mode === 'mock' ? 'Qwen (mock)' : 'Qwen',
    contextWindow: 32_768, maxOutputTokens: 4096, supportsImages: true,
    supportsThinking: false, supportsVideo: false, costTier: 'low',
  }]);
  providerRegistry.register(QWEN_PROVIDER, { stream: (options) => qwenStream(config, options) });
}
