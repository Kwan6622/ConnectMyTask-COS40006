const express = require('express');
const { createValidationMiddleware } = require('../../shared/validation/validateRequest');
const { authenticate } = require('../../shared/middlewares/auth');
const { createRateLimitMiddleware } = require('../../shared/middlewares/rateLimitMemory');
const { aiRecommendParamsSchema, aiPredictPriceBodySchema } = require('./validation');
const aiController = require('./controller');

const router = express.Router();

// The post-task form re-asks for a price as the user types, so allow bursts but cap abuse.
const aiRateLimit = createRateLimitMiddleware({ windowMs: 60 * 1000, max: 20, keyPrefix: 'ai-price' });

// POST /ai/recommend/:taskId
router.post(
  '/recommend/:taskId',
  authenticate,
  aiRateLimit,
  createValidationMiddleware({ params: aiRecommendParamsSchema }),
  aiController.recommendForTask
);

// POST /ai/predict-price
router.post(
  '/predict-price',
  authenticate,
  aiRateLimit,
  createValidationMiddleware({ body: aiPredictPriceBodySchema }),
  aiController.predictPrice
);

module.exports = router;
