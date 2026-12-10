// backend/routes/cron.js
// Serverless-compatible scheduled maintenance endpoint secured by CRON_SECRET.

const crypto = require('crypto');
const { Router } = require('express');
const { ErrorCodes, formatErrorResponse } = require('../validators');
const {
  cleanupExpiredRecordsJob,
  refreshHotScoresJob,
  reconcileCountersJob,
} = require('../services/scheduler');

const router = Router();

function timingSafeSecretMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const digestA = crypto.createHash('sha256').update(provided).digest();
  const digestB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

// POST /api/v1/cron/maintenance - Run distributed cleanup & hot-score maintenance jobs
router.post('/maintenance', async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');

  try {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    if (cronSecret.length < 16) {
      return res.status(503).json(
        formatErrorResponse(
          'SERVICE_UNAVAILABLE',
          'Maintenance cron endpoint disabled: CRON_SECRET (>= 16 chars) is not configured'
        )
      );
    }

    const authHeader = req.headers['authorization'] || '';
    const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerSecret = typeof req.headers['x-cron-secret'] === 'string'
      ? req.headers['x-cron-secret'].trim()
      : '';
    const providedSecret = bearerSecret || headerSecret;

    if (!providedSecret || !timingSafeSecretMatch(providedSecret, cronSecret)) {
      return res.status(401).json(
        formatErrorResponse(ErrorCodes.AUTH_INVALID_TOKEN, 'Invalid or missing cron secret')
      );
    }

    const cleanup = await cleanupExpiredRecordsJob();
    const hotScores = await refreshHotScoresJob();

    const shouldReconcile = req.body?.reconcile === true || req.query?.reconcile === 'true';
    const reconcile = shouldReconcile ? await reconcileCountersJob() : { skipped: true };

    return res.status(200).json({
      ok: true,
      timestamp: new Date().toISOString(),
      results: {
        cleanup,
        hotScores,
        reconcile,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
