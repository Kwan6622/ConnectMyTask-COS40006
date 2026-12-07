const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');

process.env.NODE_ENV = 'test';

const { env } = require('../../config/env');
const { requestAssistantReply } = require('./service');
const originalFetch = global.fetch;
const originalGeminiKey = env.GEMINI_API_KEY;

afterEach(() => {
  global.fetch = originalFetch;
  env.GEMINI_API_KEY = originalGeminiKey;
});

test('returns Gemini high-demand 503 when all configured models are unavailable', async () => {
  env.GEMINI_API_KEY = 'test-key';
  let requestCount = 0;
  global.fetch = async () => {
    requestCount += 1;
    return {
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      json: async () => ({
        error: {
          message: 'The model is currently experiencing high demand. Please try again later.',
        },
      }),
    };
  };

  await assert.rejects(
    requestAssistantReply('test prompt', 'test input'),
    (error) =>
      error.statusCode === 503 &&
      /temporarily busy due to Gemini usage limits or high demand/i.test(error.message)
  );
  assert.equal(requestCount, 2);
});

test('keeps regular chatbot fallback available when the primary model returns 503', async () => {
  env.GEMINI_API_KEY = 'test-key';
  let requestCount = 0;
  global.fetch = async () => {
    requestCount += 1;
    if (requestCount === 1) {
      return {
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        json: async () => ({
          error: { message: 'The model is currently experiencing high demand.' },
        }),
      };
    }

    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        status: 'completed',
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: 'Fallback response' }],
          },
        ],
      }),
    };
  };

  assert.equal(await requestAssistantReply('test prompt', 'test input'), 'Fallback response');
  assert.equal(requestCount, 2);
});

test('preserves the primary high-demand error if the fallback times out', async () => {
  env.GEMINI_API_KEY = 'test-key';
  let requestCount = 0;
  global.fetch = async () => {
    requestCount += 1;
    if (requestCount === 1) {
      return {
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        json: async () => ({
          error: { message: 'The model is currently experiencing high demand.' },
        }),
      };
    }
    throw new DOMException('The operation was aborted.', 'TimeoutError');
  };

  await assert.rejects(
    requestAssistantReply('test prompt', 'test input'),
    (error) =>
      error.statusCode === 503 &&
      /temporarily busy due to Gemini usage limits or high demand/i.test(error.message)
  );
  assert.equal(requestCount, 2);
});
