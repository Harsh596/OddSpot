// backend/test/ham1AuditFixes.test.js
// Regression test suite for the ham1 security, feed, moderation, privacy, and reconciliation fixes.

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const {
  app,
  setupTestDb,
  teardownTestDb,
  clearCollections,
  createTestUser,
  createTestPost,
  models,
} = require('./setup');
const { invalidateUserAuthCache } = require('../middleware/auth');
const { reconcileCounters } = require('../scripts/reconcileCounters');
const { toCityKey } = require('../utils/place');

describe('ham1: Comprehensive Security, Feed & Integrity Remediation', () => {
  before(async () => {
    await setupTestDb();
  });

  after(async () => {
    await teardownTestDb();
  });

  beforeEach(async () => {
    await clearCollections();
    invalidateUserAuthCache();
  });

  test('REVEAL-1: POST /posts/:id/reveal 403 mentions 300 meters without exact distance leak or false visit notification', async () => {
    const author = await createTestUser();
    const explorer = await createTestUser();

    const postRes = await createTestPost(author.token, {
      title: 'Hidden Campus Clocktower Hatch',
      hideExact: true,
      latitude: 12.9716,
      longitude: 77.5946,
    });
    assert.equal(postRes.status, 201);
    const postId = postRes.body._id;

    // Request reveal from ~4km away
    const revealRes = await request(app)
      .post(`/api/v1/posts/${postId}/reveal`)
      .set('Authorization', `Bearer ${explorer.token}`)
      .send({ latitude: 13.005, longitude: 77.62 });

    assert.equal(revealRes.status, 403);
    assert.ok(revealRes.body.message.includes('300 meters'));
    assert.ok(!revealRes.body.message.toLowerCase().includes('current distance'));

    const visitNotifCount = await models.Notification.countDocuments({
      postId,
      type: 'visit',
    });
    assert.equal(visitNotifCount, 0, 'Failed reveal should never generate a visit notification');
  });

  test('DUP-1: 20m duplicate check ignores other users hideExact spots but still blocks public duplicates', async () => {
    const alice = await createTestUser();
    const bob = await createTestUser();

    const sharedTitle = 'Secret Rooftop Chalk Mural';

    // Alice posts a hidden spot
    const alicePost = await createTestPost(alice.token, {
      title: sharedTitle,
      hideExact: true,
      latitude: 12.9716,
      longitude: 77.5946,
    });
    assert.equal(alicePost.status, 201);

    // Bob posts with the exact same title and exact same coords; must NOT reveal Alice's hidden spot via 409
    const bobProbe = await createTestPost(bob.token, {
      title: sharedTitle,
      hideExact: false,
      latitude: 12.9716,
      longitude: 77.5946,
    });
    assert.equal(bobProbe.status, 201, 'Other users hideExact spots must not oracle 409 duplicates');

    // A third user posting the same title near Bob's public spot IS rejected with 409
    const charlie = await createTestUser();
    const charlieDup = await createTestPost(charlie.token, {
      title: sharedTitle,
      hideExact: false,
      latitude: 12.9716,
      longitude: 77.5946,
    });
    assert.equal(charlieDup.status, 409);
  });

  test('AUTH-1: optionalAuth rejects tokens invalidated by tokenVersion bump or passwordChangedAt', async () => {
    const author = await createTestUser();
    await models.User.findByIdAndUpdate(author.id, { shadowBanned: true });
    invalidateUserAuthCache(author.id);

    const postRes = await createTestPost(author.token, {
      title: 'Shadow-banned authors private note',
    });
    assert.equal(postRes.status, 201);
    const postId = postRes.body._id;

    // While token is valid, author can view their own shadow-banned post
    const validView = await request(app)
      .get(`/api/v1/posts/${postId}`)
      .set('Authorization', `Bearer ${author.token}`);
    assert.equal(validView.status, 200);

    // Bump tokenVersion -> optionalAuth must ignore stale token and behave as guest (404 for shadow-banned post)
    await models.User.findByIdAndUpdate(author.id, { $inc: { tokenVersion: 1 } });
    invalidateUserAuthCache(author.id);

    const staleVersionView = await request(app)
      .get(`/api/v1/posts/${postId}`)
      .set('Authorization', `Bearer ${author.token}`);
    assert.equal(staleVersionView.status, 404);

    // Re-login to get fresh token, then advance passwordChangedAt beyond token iat
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: author.username, password: author.password });
    assert.equal(loginRes.status, 200);
    const freshToken = loginRes.body.token;

    await models.User.findByIdAndUpdate(author.id, {
      passwordChangedAt: new Date(Date.now() + 60_000),
    });
    invalidateUserAuthCache(author.id);

    const stalePasswordView = await request(app)
      .get(`/api/v1/posts/${postId}`)
      .set('Authorization', `Bearer ${freshToken}`);
    assert.equal(stalePasswordView.status, 404);
  });

  test('DEL-1: DELETE /api/posts/:id (non-v1 alias) deletes author post with 200', async () => {
    const author = await createTestUser();
    const postRes = await createTestPost(author.token, {
      title: 'Post deleted via /api/posts/:id alias',
    });
    assert.equal(postRes.status, 201);
    const postId = postRes.body._id;

    const delRes = await request(app)
      .delete(`/api/posts/${postId}`)
      .set('Authorization', `Bearer ${author.token}`);

    assert.equal(delRes.status, 200);
    const deleted = await models.Post.findById(postId).lean();
    assert.equal(deleted.removed, true);
  });

  test('SHADOW-1: Shadow-banned visits and comment deletions do not alter post meter or spotStatus', async () => {
    const author = await createTestUser();
    const shadowUser = await createTestUser();

    const postRes = await createTestPost(author.token, {
      title: 'Courtyard Sundial Plinth',
      latitude: 12.9716,
      longitude: 77.5946,
    });
    assert.equal(postRes.status, 201);
    const postId = postRes.body._id;

    await models.User.findByIdAndUpdate(shadowUser.id, { shadowBanned: true });
    invalidateUserAuthCache(shadowUser.id);

    // Shadow-banned comment + delete
    const commentRes = await request(app)
      .post(`/api/v1/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${shadowUser.token}`)
      .send({ body: 'Shadow comment that should not count' });
    assert.equal(commentRes.status, 201);
    const commentId = commentRes.body.comment._id;

    let postDoc = await models.Post.findById(postId).lean();
    assert.equal(postDoc.meter.comments, 0);
    assert.equal(postDoc.meter.commenters, 0);

    const delCommentRes = await request(app)
      .delete(`/api/v1/comments/${commentId}`)
      .set('Authorization', `Bearer ${shadowUser.token}`);
    assert.equal(delCommentRes.status, 200);

    postDoc = await models.Post.findById(postId).lean();
    assert.equal(postDoc.meter.comments, 0, 'Shadow comment deletion must not decrement comments below 0');
    assert.equal(postDoc.meter.commenters, 0);

    // Shadow-banned verified visit attempting to mark spot as gone
    const visitRes = await request(app)
      .post(`/api/v1/posts/${postId}/visit`)
      .set('Authorization', `Bearer ${shadowUser.token}`)
      .send({
        latitude: 12.9716,
        longitude: 77.5946,
        note: 'Shadow visit check',
        spotStatus: 'gone',
      });
    assert.equal(visitRes.status, 201);

    postDoc = await models.Post.findById(postId).lean();
    assert.equal(postDoc.meter.visits, 0, 'Shadow-banned visit must not increment meter.visits');
    assert.equal(postDoc.meter.score, 0, 'Shadow-banned visit must not affect meter.score');
    assert.equal(postDoc.spotStatus, 'still_there', 'Shadow-banned visit must not overwrite spotStatus');
  });

  test('NOTIF-1: GET /api/v1/notifications/unread-count returns accurate count and resets on read', async () => {
    const recipient = await createTestUser();
    const actor = await createTestUser();

    await models.Notification.create([
      { userId: recipient.id, actorId: actor.id, type: 'comment', read: false },
      { userId: recipient.id, actorId: actor.id, type: 'visit', read: false },
      { userId: recipient.id, actorId: actor.id, type: 'tier_up', read: true },
    ]);

    const res1 = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${recipient.token}`);
    assert.equal(res1.status, 200);
    assert.equal(res1.body.unreadCount, 2);

    const readRes = await request(app)
      .post('/api/v1/notifications/read')
      .set('Authorization', `Bearer ${recipient.token}`)
      .send({ all: true });
    assert.equal(readRes.status, 200);

    const res2 = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${recipient.token}`);
    assert.equal(res2.status, 200);
    assert.equal(res2.body.unreadCount, 0);
  });

  test('MOD-1: POST /api/v1/mod/posts/:id/velocity freezes/unfreezes and logs AuditLog', async () => {
    const moderator = await createTestUser({ role: 'moderator' });
    const author = await createTestUser();

    const postRes = await createTestPost(author.token, { title: 'Campus Gazebo Echo Chamber' });
    assert.equal(postRes.status, 201);
    const postId = postRes.body._id;

    const freezeRes = await request(app)
      .post(`/api/v1/mod/posts/${postId}/velocity`)
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({ frozen: true, reason: 'Coordinate brigade spike under review' });
    assert.equal(freezeRes.status, 200);
    assert.equal(freezeRes.body.ok, true);
    assert.equal(freezeRes.body.velocityFrozen, true);

    await models.Post.findByIdAndUpdate(postId, { underReview: true });

    const unfreezeRes = await request(app)
      .post(`/api/v1/mod/posts/${postId}/velocity`)
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({ frozen: false, clearUnderReview: true, reason: 'Verified genuine club event' });
    assert.equal(unfreezeRes.status, 200);
    assert.equal(unfreezeRes.body.velocityFrozen, false);
    assert.equal(unfreezeRes.body.underReview, false);

    const audits = await models.AuditLog.find({ targetId: postId }).lean();
    const actions = audits.map((a) => a.action);
    assert.ok(actions.includes('mod.post.velocity_freeze'));
    assert.ok(actions.includes('mod.post.velocity_unfreeze'));
  });

  test('MOD-2: ban_reporter rejects moderator targeting another moderator or admin with 403', async () => {
    const moderator = await createTestUser({ role: 'moderator' });
    const admin = await createTestUser({ role: 'admin' });
    const author = await createTestUser();

    const postRes = await createTestPost(author.token, { title: 'Library Basement Sculpture' });
    assert.equal(postRes.status, 201);

    const report = await models.Report.create({
      targetType: 'post',
      targetId: postRes.body._id,
      reporterId: admin.id,
      reason: 'spam',
      status: 'open',
    });

    const banRes = await request(app)
      .post(`/api/v1/mod/reports/${report._id}/action`)
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({ action: 'ban_reporter', reason: 'Moderator cannot ban admin reporter' });

    assert.equal(banRes.status, 403);
    const adminDoc = await models.User.findById(admin.id).lean();
    assert.equal(adminDoc.banned, false);
  });

  test('ADMIN-1: PATCH /api/v1/admin/users/:id/role blocks admin self-demotion with 403', async () => {
    const admin = await createTestUser({ role: 'admin' });

    const res = await request(app)
      .patch(`/api/v1/admin/users/${admin.id}/role`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'member', reason: 'Accidental self-demotion check' });

    assert.equal(res.status, 403);
    const adminDoc = await models.User.findById(admin.id).lean();
    assert.equal(adminDoc.role, 'admin');
  });

  test('RECON-1: reconcileCounters preserves velocityFrozen score while repairing unfrozen drift', async () => {
    const author = await createTestUser();

    const frozenRes = await createTestPost(author.token, {
      title: 'Frozen Surge Spot',
      latitude: 12.9716,
      longitude: 77.5946,
    });
    const normalRes = await createTestPost(author.token, {
      title: 'Normal Drifted Spot',
      latitude: 12.9816,
      longitude: 77.6046,
    });

    await models.Post.findByIdAndUpdate(frozenRes.body._id, {
      velocityFrozen: true,
      'meter.score': 77,
    });
    await models.Post.findByIdAndUpdate(normalRes.body._id, {
      velocityFrozen: false,
      'meter.score': 99,
      'meter.likes': 1,
    });

    await reconcileCounters({ apply: true, quiet: true });

    const frozenAfter = await models.Post.findById(frozenRes.body._id).lean();
    const normalAfter = await models.Post.findById(normalRes.body._id).lean();

    assert.equal(frozenAfter.meter.score, 77, 'velocityFrozen post score must be preserved');
    assert.equal(normalAfter.meter.score, 0, 'Unfrozen post drift should be reconciled to 0');
    assert.equal(normalAfter.meter.likes, 0);
  });

  test('I18N-1: toCityKey preserves non-Latin Unicode city names deterministically', () => {
    assert.equal(toCityKey('東京'), '東京');
    assert.equal(toCityKey('القاهرة'), 'القاهرة');
    assert.equal(toCityKey('São Paulo'), 'sao-paulo');
  });

  test('FEED-1: GET /api/v1/feed/home supports sort=distance with lat/lng in default and rules modes', async () => {
    const author = await createTestUser();
    const author2 = await createTestUser();
    const reader = await createTestUser();

    const nearRes = await createTestPost(author.token, {
      title: 'Near Quad Fountain',
      latitude: 12.9716,
      longitude: 77.5946,
    });
    const farRes = await createTestPost(author2.token, {
      title: 'Far Hillside Bunker',
      latitude: 13.0716, // ~11.1 km north
      longitude: 77.5946,
    });
    assert.equal(nearRes.status, 201);
    assert.equal(farRes.status, 201);

    // 1. Default mode with sort=distance
    const defaultFeedRes = await request(app)
      .get('/api/v1/feed/home?sort=distance&lat=12.9716&lng=77.5946')
      .set('Authorization', `Bearer ${reader.token}`);

    assert.equal(defaultFeedRes.status, 200);
    assert.equal(defaultFeedRes.body.mode, 'default');
    assert.equal(defaultFeedRes.body.posts.length, 2);
    assert.equal(defaultFeedRes.body.posts[0]._id, nearRes.body._id);
    assert.equal(defaultFeedRes.body.posts[0].authorId.username, author.username);
    assert.ok(defaultFeedRes.body.posts[1].distanceMeters > defaultFeedRes.body.posts[0].distanceMeters);

    // 2. Rules mode with maxDistanceKm: 5
    await models.User.findByIdAndUpdate(reader.id, {
      feedConfig: {
        mode: 'rules',
        rules: { version: 1, sortBy: 'distance', maxDistanceKm: 5 },
      },
    });

    const rulesFeedRes = await request(app)
      .get('/api/v1/feed/home?lat=12.9716&lng=77.5946')
      .set('Authorization', `Bearer ${reader.token}`);

    assert.equal(rulesFeedRes.status, 200);
    assert.equal(rulesFeedRes.body.mode, 'rules');
    assert.equal(rulesFeedRes.body.posts.length, 1);
    assert.equal(rulesFeedRes.body.posts[0]._id, nearRes.body._id);
    assert.equal(rulesFeedRes.body.posts[0].authorId.username, author.username);
  });

  test('CRON-1: POST /api/v1/cron/maintenance enforces CRON_SECRET and runs jobs when authorized', async () => {
    const origSecret = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      const unconfiguredRes = await request(app).post('/api/v1/cron/maintenance');
      assert.equal(unconfiguredRes.status, 503);

      process.env.CRON_SECRET = 'super-secure-cron-secret-123456';
      const unauthRes = await request(app)
        .post('/api/v1/cron/maintenance')
        .set('Authorization', 'Bearer wrong-secret-value');
      assert.equal(unauthRes.status, 401);

      const okRes = await request(app)
        .post('/api/v1/cron/maintenance')
        .set('Authorization', 'Bearer super-secure-cron-secret-123456')
        .send({});
      assert.equal(okRes.status, 200);
      assert.equal(okRes.body.ok, true);
      assert.ok(okRes.body.results.cleanup);
      assert.ok(okRes.body.results.hotScores);
      assert.equal(okRes.body.results.reconcile.skipped, true);
    } finally {
      if (origSecret !== undefined) process.env.CRON_SECRET = origSecret;
      else delete process.env.CRON_SECRET;
    }
  });

  test('PREFLIGHT-1: runPreflightChecks rejects placeholders/short secrets and accepts valid serverless config', () => {
    const { runPreflightChecks } = require('../scripts/preflightCheck');

    const bad = runPreflightChecks({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://<db-user>:<db-password>@<cluster>.mongodb.net/oddspot',
      JWT_SECRET: 'short',
      FUZZ_SECRET: 'short',
      FRONTEND_URL: '*',
    });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.length >= 4);

    const good = runPreflightChecks({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://app:realpass@cluster0.example.mongodb.net/oddspot?retryWrites=true&w=majority',
      JWT_SECRET: 'real-production-jwt-secret-key-at-least-32-chars',
      FUZZ_SECRET: 'real-production-fuzz-secret-key-at-least-32-chars',
      FRONTEND_URL: 'https://oddspot.vercel.app',
      TRUST_PROXY: '1',
      CRON_SECRET: 'cron-secret-at-least-16-chars',
    });
    assert.equal(good.ok, true);
    assert.equal(good.errors.length, 0);
  });
});
