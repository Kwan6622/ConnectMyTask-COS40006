const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { env } = require('../../config/env');
const aiService = require('./service');

const payload = { title: 'Clean 2-bedroom apartment', description: 'Kitchen and bathroom.', category: 'CLEANING', location: 'District 1' };
const vndResponse = {
  suggestedPrice: 570000,
  minPrice: 420000,
  maxPrice: 720000,
  currency: 'VND',
  confidenceScore: 0.86,
  recommendedProviders: [],
  meta: { currency: 'VND', priceBandMin: 420000, priceBandMax: 720000, explanation: 'AI estimate', factorsUsed: {} },
};

function stubPost(t, impl) {
  require('./aiClient')._resetBreakerForTests();
  const original = axios.post;
  const calls = [];
  axios.post = async (...args) => { calls.push(args); return impl(...args); };
  t.after(() => { axios.post = original; });
  return calls;
}

test('uses the AI service VND band directly and sends the shared key', async (t) => {
  const originalKey = env.AI_SERVICE_KEY;
  env.AI_SERVICE_KEY = 'k1';
  t.after(() => { env.AI_SERVICE_KEY = originalKey; });
  const calls = stubPost(t, async () => ({ data: vndResponse }));

  const result = await aiService.predictPriceFromPayload(payload);

  assert.equal(result.source, 'python-ai-engine');
  assert.equal(result.currency, 'VND');
  assert.equal(result.suggestedBudget, 570000);
  assert.equal(result.suggestedMin, 420000);
  assert.equal(result.suggestedMax, 720000);
  assert.match(calls[0][0], /\/v1\/pricing\/estimate$/);
  assert.equal(calls[0][2].headers['X-AI-Key'], 'k1');
  assert.equal(calls[0][2].timeout, env.AI_SERVICE_TIMEOUT_MS);
});

test('falls back to the JS rule engine when the AI service is down', async (t) => {
  stubPost(t, async () => { throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }); });

  const result = await aiService.predictPriceFromPayload(payload);

  assert.equal(result.source, 'rule-engine-fallback');
  assert.equal(result.currency, 'VND');
  assert.ok(result.suggestedBudget >= 100000);
});

test('an old SGD answer is still scaled, a VND answer is not', async (t) => {
  const { buildBudgetSuggestion } = require('./budgetEngine');
  const input = { title: payload.title, description: payload.description, category: 'CLEANING', location: 'District 1' };
  const rule = buildBudgetSuggestion(input, null).suggestedBudget;
  const sgd = buildBudgetSuggestion(input, { suggestedPrice: 76, currency: 'SGD' }).suggestedBudget;
  const vnd = buildBudgetSuggestion(input, { suggestedPrice: 570000, currency: 'VND' }).suggestedBudget;
  // 76 SGD * 26000 blended at 20% pulls the price up; a 570k VND answer leaves it near the rule price.
  assert.ok(sgd > rule);
  assert.ok(Math.abs(vnd - rule) <= 20000, `rule=${rule} vnd=${vnd}`);
});
