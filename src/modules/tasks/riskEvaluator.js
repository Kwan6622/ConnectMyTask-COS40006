// Budget risk (fraud) flag for tasks.
// evaluateTaskRisk: the deterministic rules, kept here as the fallback and the reference.
// assessTaskRisk: asks the AI service (/v1/fraud/score, same rules in ai-service/fraud.py)
// and falls back to evaluateTaskRisk when it is down or answers something unexpected.
// The AI service also weighs the budget against its price estimate and account signals
// (see ai-service/fraud.py); its level can be higher than the rules', never lower.
const { requestFraudScore, isAiServiceAvailable } = require('../ai-integration/aiClient');
const taskRepository = require('./repository');

const CATEGORY_MIN_BUDGET_VND = {
  CLEANING: 250000,
  HOME_REPAIR: 350000,
  DELIVERY: 100000,
  MOVING: 700000,
  IT_SUPPORT: 300000,
  PERSONAL_ASSISTANT: 250000,
  TUTORING: 200000,
  OTHER: 200000,
};

const KEYWORD_BUDGET_MODIFIERS = [
  {
    keywords: ['deep clean', 'deep cleaning', 'full apartment', 'whole house'],
    multiplier: 1.6,
    reason: 'Task scope suggests a more intensive service than a standard cleaning job',
  },
  {
    keywords: ['fragile', 'glass', 'heavy', 'stairs', 'multiple floors'],
    multiplier: 1.25,
    reason: 'Task involves extra handling risk or effort',
  },
  {
    keywords: ['urgent', 'asap', 'today', 'tonight', 'immediately'],
    multiplier: 1.2,
    reason: 'Urgent tasks usually require a higher budget',
  },
  {
    keywords: ['install', 'replacement parts', 'materials included'],
    multiplier: 1.3,
    reason: 'Task may require parts or additional materials',
  },
];

function normalizeCategory(category) {
  return String(category || '').toUpperCase().trim();
}

function normalizeText(value) {
  return String(value || '').toLowerCase().trim();
}

function calculateAdjustedThreshold(task, baseThreshold) {
  const text = `${normalizeText(task?.title)} ${normalizeText(task?.description)}`;
  let adjustedThreshold = baseThreshold;
  const matchedReasons = [];

  for (const rule of KEYWORD_BUDGET_MODIFIERS) {
    if (rule.keywords.some((keyword) => text.includes(keyword))) {
      adjustedThreshold = Math.round(adjustedThreshold * rule.multiplier);
      matchedReasons.push(rule.reason);
    }
  }

  return {
    adjustedThreshold,
    matchedReasons,
  };
}

function evaluateTaskRisk(task) {
  const category = normalizeCategory(task?.category);
  const budget = Number(task?.budget || 0);
  const baseThreshold = CATEGORY_MIN_BUDGET_VND[category] || CATEGORY_MIN_BUDGET_VND.OTHER;
  const { adjustedThreshold, matchedReasons } = calculateAdjustedThreshold(task, baseThreshold);

  if (!budget || budget >= adjustedThreshold) {
    return {
      isSuspicious: false,
      riskLevel: null,
      suspiciousReason: null,
      expectedMinBudget: adjustedThreshold,
      baseExpectedMinBudget: baseThreshold,
      riskHints: matchedReasons,
    };
  }

  const ratio = budget / adjustedThreshold;
  const riskLevel = ratio < 0.5 ? 'HIGH' : 'MEDIUM';
  const suspiciousReason = matchedReasons.length > 0
    ? `${matchedReasons[0]}. Budget looks unusually low for this task.`
    : 'Budget is unusually low for this type of job';

  return {
    isSuspicious: true,
    riskLevel,
    suspiciousReason,
    expectedMinBudget: adjustedThreshold,
    baseExpectedMinBudget: baseThreshold,
    riskHints: matchedReasons,
  };
}

const RISK_LEVELS = new Set([null, 'HIGH', 'MEDIUM']);

function isValidAiRisk(r) {
  return Boolean(r)
    && typeof r.isSuspicious === 'boolean'
    && RISK_LEVELS.has(r.riskLevel ?? null)
    && Number.isFinite(Number(r.expectedMinBudget))
    && (!r.isSuspicious || (r.riskLevel && typeof r.suspiciousReason === 'string'));
}

async function loadSignals(userId, task, excludeTaskId) {
  if (!userId) return null;
  try {
    return await taskRepository.getRequesterRiskSignals(userId, { description: task?.description, excludeTaskId });
  } catch (_error) {
    return null; // signals are optional; the score still works without them
  }
}

/**
 * Same result shape as evaluateTaskRisk plus `source` ('ai-service' | 'rule-fallback'),
 * `modelVersion` and `signals` (codes of the AI signals that fired), which callers log.
 * context: { userId, excludeTaskId, location } (all optional).
 */
async function assessTaskRisk(task, context = {}) {
  const payload = {
    category: String(task?.category || ''),
    budget: Number(task?.budget || 0),
    title: String(task?.title || ''),
    description: String(task?.description || ''),
    location: String(context.location || task?.location || ''),
  };
  try {
    if (!isAiServiceAvailable()) throw new Error('AI service skipped');
    const signals = await loadSignals(context.userId, task, context.excludeTaskId);
    if (signals) payload.signals = signals;
    const ai = await requestFraudScore(payload);
    if (isValidAiRisk(ai)) {
      return {
        isSuspicious: ai.isSuspicious,
        riskLevel: ai.isSuspicious ? ai.riskLevel : null,
        suspiciousReason: ai.isSuspicious ? ai.suspiciousReason : null,
        expectedMinBudget: Number(ai.expectedMinBudget),
        baseExpectedMinBudget: Number(ai.baseExpectedMinBudget ?? ai.expectedMinBudget),
        riskHints: Array.isArray(ai.riskHints) ? ai.riskHints : [],
        score: typeof ai.score === 'number' ? ai.score : null,
        source: 'ai-service',
        modelVersion: ai.modelVersion || ai.rulesVersion || null,
        signals: Array.isArray(ai.signals) ? ai.signals.map((s) => s.code).filter(Boolean) : [],
      };
    }
    console.warn('[ai-service] unexpected fraud score response; using local rules');
  } catch (_error) {
    // AI service down: the local rules give the same answer in phase 2.
  }
  return { ...evaluateTaskRisk(task), source: 'rule-fallback', modelVersion: null, signals: [] };
}

module.exports = {
  assessTaskRisk,
  CATEGORY_MIN_BUDGET_VND,
  KEYWORD_BUDGET_MODIFIERS,
  evaluateTaskRisk,
};
