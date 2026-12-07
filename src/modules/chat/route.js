const express = require('express');
const { createValidationMiddleware } = require('../../shared/validation/validateRequest');
const { authenticate } = require('../../shared/middlewares/auth');
const { sendChatSchema, reviewTaskDescriptionSchema } = require('./validation');
const chatController = require('./controller');

const router = express.Router();

// POST /chat
router.post(
  '/',
  authenticate,
  createValidationMiddleware({ body: sendChatSchema }),
  chatController.sendChat
);

router.post(
  '/task-description-feedback',
  authenticate,
  createValidationMiddleware({ body: reviewTaskDescriptionSchema }),
  chatController.reviewTaskDescription
);

// GET /chat/history
router.get('/history', authenticate, chatController.getChatHistory);

// DELETE /chat/history
router.delete('/history', authenticate, chatController.clearChatHistory);

module.exports = router;
