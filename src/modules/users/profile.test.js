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

test('mutual profiles expose only public fields, and only providers carry ratings', async () => {
  const original = repository.getPublicUserById;
  const originalSummary = repository.getLatestProviderRatingsSummary;
  let summaryCalls = 0;
  repository.countCompletedTasks = async () => 3;
  repository.getLatestProviderRatingsSummary = async () => {
    summaryCalls += 1;
    return {
      averageRating: 4,
      totalReviews: 1,
      latestComments: [{ id: 1, rating: 4, comment: 'Good work', createdAt: '2026-11-01', fromUser: { name: 'Reviewer', email: 'private' } }],
    };
  };
  const member = (id, role) => ({
    id, name: 'Member', role, skills: 'Repairs', createdAt: '2026-01-01',
    email: 'private', phone: 'private', passwordHash: 'private', streetAddress: 'private', homeLatitude: 1,
    providerProfile: {
      certificates: [
        { id: 2, title: 'Training', certificateType: 'SAFETY', verificationStatus: 'VERIFIED', fileUrl: 'private' },
        { id: 3, title: 'Pending', verificationStatus: 'PENDING' },
      ],
    },
  });
  try {
    repository.getPublicUserById = async (id) => member(id, 'PROVIDER');
    const provider = await service.getPublicProfile(4, { id: 5, role: 'REQUESTER' });
    assert.equal(provider.role, 'PROVIDER');
    assert.equal(provider.completedTasks, 3);
    assert.equal(provider.certificates.length, 1);
    assert.equal(provider.averageRating, 4);
    assert.equal(provider.reviews[0].reviewerName, 'Reviewer');
    assert.equal(JSON.stringify(provider).includes('private'), false);

    summaryCalls = 0;
    repository.getPublicUserById = async (id) => member(id, 'REQUESTER');
    const requester = await service.getPublicProfile(4, { id: 5, role: 'PROVIDER' });
    assert.equal(requester.role, 'REQUESTER');
    assert.equal(requester.averageRating, null);
    assert.equal(requester.reviewCount, null);
    assert.deepEqual(requester.reviews, []);
    assert.deepEqual(requester.certificates, []);
    assert.equal(summaryCalls, 0);
    assert.equal(JSON.stringify(requester).includes('private'), false);

    await assert.rejects(service.getPublicProfile(4, null), { statusCode: 401 });
    await assert.rejects(service.getPublicProfile(4, { id: 5, role: 'UNKNOWN' }), { statusCode: 403 });
    repository.getPublicUserById = async (id) => ({ ...member(id, 'ADMIN') });
    await assert.rejects(service.getPublicProfile(4, { id: 5, role: 'PROVIDER' }), { statusCode: 404 });
    repository.getPublicUserById = async () => null;
    await assert.rejects(service.getPublicProfile(4, { id: 5, role: 'PROVIDER' }), { statusCode: 404 });
  } finally {
    repository.getPublicUserById = original;
    repository.getLatestProviderRatingsSummary = originalSummary;
  }
});
