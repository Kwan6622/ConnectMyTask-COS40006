const test = require('node:test');
const assert = require('node:assert/strict');

let savedData;
const repository = {
  getUserById: async id => ({ id, role: 'REQUESTER' }),
  updateProfile: async (id, data) => { savedData = data; return { id, ...data }; },
  getPublicUserById: async id => ({ id, name: 'Public user', role: 'REQUESTER' }),
  getLatestProviderRatingsSummary: async () => null,
  toSafePrivateUser: user => user,
};
const repositoryPath = require.resolve('./repository');
require.cache[repositoryPath] = { id: repositoryPath, filename: repositoryPath, loaded: true, exports: repository };
delete require.cache[require.resolve('./service')];
const service = require('./service');

test('profile update persists only intended editable fields', async () => {
  await service.updateProfile(4, {
    name: 'Updated name', phone: '123', bio: 'Bio', email: 'ignored@example.test', role: 'ADMIN', status: 'SUSPENDED',
  });
  assert.deepEqual(savedData, { name: 'Updated name', phone: '123', bio: 'Bio' });
});

test('public profile uses privacy-safe repository projection', async () => {
  const user = await service.getUserById(4);
  assert.deepEqual(user, { id: 4, name: 'Public user', role: 'REQUESTER', providerRatingSummary: null });
});

test('mutual profiles expose only public fields in both viewing directions', async () => {
  const original = repository.getPublicUserById;
  const originalSummary = repository.getLatestProviderRatingsSummary;
  repository.countCompletedTasks = async () => 3;
  repository.getLatestProviderRatingsSummary = async () => ({ averageRating: 4, totalReviews: 1,
    latestComments: [{ id: 1, rating: 4, comment: 'Good work', createdAt: '2026-11-01', fromUser: { name: 'Reviewer', email: 'private' } }] });
  try {
    for (const [viewer, target] of [['REQUESTER', 'PROVIDER'], ['PROVIDER', 'REQUESTER']]) {
      repository.getPublicUserById = async id => ({ id, name: 'Member', role: target, skills: 'Repairs',
        email: 'private', phone: 'private', passwordHash: 'private', streetAddress: 'private', homeLatitude: 1,
        providerProfile: { certificates: [{ id: 2, title: 'Training', verificationStatus: 'VERIFIED', fileUrl: 'private' },
          { id: 3, title: 'Pending', verificationStatus: 'PENDING' }] } });
      const result = await service.getPublicProfile(4, { id: 5, role: viewer });
      assert.equal(result.completedTasks, 3);
      assert.equal(result.certificates.length, 1);
      assert.equal(result.reviews[0].reviewerName, 'Reviewer');
      assert.equal(JSON.stringify(result).includes('private'), false);
      assert.equal(result.role, target);
    }
    await assert.rejects(service.getPublicProfile(4, null), { statusCode: 401 });
    await assert.rejects(service.getPublicProfile(4, { id: 5, role: 'UNKNOWN' }), { statusCode: 403 });
    repository.getPublicUserById = async () => null;
    await assert.rejects(service.getPublicProfile(4, { id: 5, role: 'PROVIDER' }), { statusCode: 404 });
  } finally {
    repository.getPublicUserById = original;
    repository.getLatestProviderRatingsSummary = originalSummary;
  }
});
