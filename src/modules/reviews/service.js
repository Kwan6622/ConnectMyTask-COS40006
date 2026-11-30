const reviewsRepository = require('./repository');

async function createReview(payload) {
  throw Object.assign(new Error('Use the authenticated /api/ratings endpoint'), { statusCode: 410 });
}

async function getReviewsForProvider(providerId) {
  return reviewsRepository.getReviewsForProvider(providerId);
}

module.exports = {
  createReview,
  getReviewsForProvider,
};

