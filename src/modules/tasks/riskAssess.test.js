// assessTaskRisk: AI service first, local rules as fallback; and the shared fixture that
// ai-service/fraud.py is tested against must still match the local rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const axios = require('axios');
const aiClient = require('../ai-integration/aiClient');
const taskRepository = require('./repository');
const { assessTaskRisk, evaluateTaskRisk } = require('./riskEvaluator');

const fixture = require(path.join(__dirname, '../../../ai-service/fraud_cases.json'));

function stubPost(t, impl) {
  aiClient._resetBreakerForTests();
  const original = axios.post;
  const calls = [];
  axios.post = async (...args) => { calls.push(args); return impl(...args); };
  t.after(() => { axios.post = original; aiClient._resetBreakerForTests(); });
  return calls;
}

test('local rules still match the fixture shared with ai-service', () => {
  for (const { input, expected } of fixture.cases) {
    assert.deepEqual(evaluateTaskRisk(input), expected, JSON.stringify(input));
  }
});

test('uses the AI service answer and records its source', async (t) => {
  const calls = stubPost(t, async () => ({
    data: {
      isSuspicious: true, riskLevel: 'HIGH', suspiciousReason: 'Budget is unusually low for this type of job',
      expectedMinBudget: 350000, baseExpectedMinBudget: 350000, riskHints: [], score: 0.71, rulesVersion: 'rules-x',
    },
  }));
  const risk = await assessTaskRisk({ category: 'HOME_REPAIR', budget: 100000, title: 'Fix door' });
  assert.equal(risk.source, 'ai-service');
  assert.equal(risk.modelVersion, 'rules-x');
  assert.equal(risk.riskLevel, 'HIGH');
  assert.match(calls[0][0], /\/v1\/fraud\/score$/);
  assert.deepEqual(calls[0][1], { category: 'HOME_REPAIR', budget: 100000, title: 'Fix door', description: '', location: '' });
});

test('falls back to the local rules when the AI service is down, then skips it for a while', async (t) => {
  const calls = stubPost(t, async () => { throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }); });
  const input = { category: 'HOME_REPAIR', budget: 349000, title: 'Fix door' };
  const first = await assessTaskRisk(input);
  const second = await assessTaskRisk(input);
  assert.equal(first.source, 'rule-fallback');
  assert.equal(first.riskLevel, 'MEDIUM');
  assert.deepEqual(second, { ...evaluateTaskRisk(input), source: 'rule-fallback', modelVersion: null, signals: [] });
  assert.equal(calls.length, 1, 'second call skipped by the breaker');
});

test('ignores a malformed AI answer', async (t) => {
  stubPost(t, async () => ({ data: { isSuspicious: 'yes', riskLevel: 'LOW' } }));
  const risk = await assessTaskRisk({ category: 'HOME_REPAIR', budget: 100000 });
  assert.equal(risk.source, 'rule-fallback');
  assert.equal(risk.riskLevel, 'HIGH');
});

test('sends account signals and keeps the AI level when it is higher than the rules', async (t) => {
  const original = taskRepository.getRequesterRiskSignals;
  const asked = [];
  taskRepository.getRequesterRiskSignals = async (userId, opts) => {
    asked.push([userId, opts]);
    return { accountAgeDays: 0.1, activeWarnings: 1, recentTaskCount24h: 6, duplicateDescriptionCount: 2 };
  };
  t.after(() => { taskRepository.getRequesterRiskSignals = original; });
  const calls = stubPost(t, async () => ({
    data: {
      isSuspicious: true, riskLevel: 'HIGH', suspiciousReason: 'The account was created less than a day ago.',
      expectedMinBudget: 250000, baseExpectedMinBudget: 250000, riskHints: [], score: 0.8,
      signals: [{ code: 'NEW_ACCOUNT' }, { code: 'POSTING_BURST' }], modelVersion: 'rules-x+signals-y',
    },
  }));

  const input = { category: 'CLEANING', budget: 600000, title: 'Clean flat', description: 'Same text used everywhere here' };
  const risk = await assessTaskRisk(input, { userId: 7, excludeTaskId: 3, location: 'District 1' });

  assert.deepEqual(asked[0], [7, { description: input.description, excludeTaskId: 3 }]);
  assert.equal(calls[0][1].signals.recentTaskCount24h, 6);
  assert.equal(calls[0][1].location, 'District 1');
  assert.equal(evaluateTaskRisk(input).isSuspicious, false);
  assert.equal(risk.riskLevel, 'HIGH');
  assert.deepEqual(risk.signals, ['NEW_ACCOUNT', 'POSTING_BURST']);
  assert.equal(risk.modelVersion, 'rules-x+signals-y');
});

test('does not query signals while the AI service is known to be down', async (t) => {
  const original = taskRepository.getRequesterRiskSignals;
  let queried = 0;
  taskRepository.getRequesterRiskSignals = async () => { queried += 1; return null; };
  t.after(() => { taskRepository.getRequesterRiskSignals = original; });
  stubPost(t, async () => { throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }); });

  await assessTaskRisk({ category: 'CLEANING', budget: 1 }, { userId: 7 }); // opens the breaker
  await assessTaskRisk({ category: 'CLEANING', budget: 1 }, { userId: 7 });
  assert.equal(queried, 1);
});
