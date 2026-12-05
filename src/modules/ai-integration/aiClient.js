const axios = require('axios');
const { env } = require('../../config/env');

// After a connection failure or timeout, skip the AI service for a while so every task
// post does not wait for the timeout again while it is down.
const BREAKER_MS = 30 * 1000;
let skipUntil = 0;

function unavailable() {
  const e = new Error('AI service unavailable');
  e.statusCode = 502;
  return e;
}

/**
 * Calls the Python AI service (ai-service/). Only the backend talks to it, with the shared
 * X-AI-Key. Callers must treat a throw as "AI unavailable" and fall back to the JS rules,
 * so a slow or stopped AI service never blocks posting a task.
 */
async function callAiService(path, payload) {
  if (Date.now() < skipUntil) throw unavailable();
  const url = `${env.AI_SERVICE_URL.replace(/\/$/, '')}${path}`;
  const headers = env.AI_SERVICE_KEY ? { 'X-AI-Key': env.AI_SERVICE_KEY } : {};

  try {
    const response = await axios.post(url, payload, {
      timeout: env.AI_SERVICE_TIMEOUT_MS || 2500,
      headers,
    });
    return response.data;
  } catch (err) {
    if (err.response?.status === 401) {
      console.warn('[ai-service] rejected the request: AI_SERVICE_KEY differs between backend and ai-service');
    } else if (!err.response) {
      skipUntil = Date.now() + BREAKER_MS; // refused, DNS failure or timeout
    }
    throw unavailable();
  }
}

async function requestRecommendation(taskPayload) {
  return callAiService('/v1/pricing/estimate', taskPayload);
}

async function requestFraudScore(task) {
  return callAiService('/v1/fraud/score', task);
}

/** False while the breaker is open; lets callers skip work only the AI would use. */
function isAiServiceAvailable() {
  return Date.now() >= skipUntil;
}

module.exports = {
  callAiService,
  isAiServiceAvailable,
  requestRecommendation,
  requestFraudScore,
  _resetBreakerForTests: () => { skipUntil = 0; },
};
