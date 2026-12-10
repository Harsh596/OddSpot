// backend/scripts/preflightCheck.js
// Pre-deployment environment & configuration sanity check (zero DB connections).

const path = require('path');

const PLACEHOLDER_JWT = 'use-at-least-32-characters-random-secret-key-here';
const PLACEHOLDER_FUZZ = 'use-at-least-32-characters-fuzz-secret-here';

function isValidHttpUrl(val) {
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function runPreflightChecks(env = process.env) {
  const errors = [];
  const warnings = [];
  const checks = [];
  const isProd = env.NODE_ENV === 'production';

  // 1. MONGODB_URI
  const mongoUri = (env.MONGODB_URI || '').trim();
  if (!mongoUri) {
    errors.push('MONGODB_URI is missing.');
  } else if (!/^mongodb(\+srv)?:\/\//.test(mongoUri)) {
    errors.push('MONGODB_URI must start with mongodb:// or mongodb+srv://.');
  } else if (/<cluster>|<db-user>|<db-password>/i.test(mongoUri)) {
    errors.push('MONGODB_URI still contains placeholder brackets (<cluster> / <db-user> / <db-password>).');
  } else {
    checks.push('MONGODB_URI format OK');
  }

  // 2. JWT_SECRET / JWT_SECRETS
  const jwtSecret = (env.JWT_SECRET || '').trim();
  const rawKeyring = (env.JWT_SECRETS || '').trim();
  if (rawKeyring) {
    try {
      const parsed = JSON.parse(rawKeyring);
      const values = Object.values(parsed || {});
      const validKeys = values.filter((s) => typeof s === 'string' && s.length >= 32 && s !== PLACEHOLDER_JWT);
      if (!parsed || typeof parsed !== 'object' || validKeys.length === 0) {
        errors.push('JWT_SECRETS must be a JSON object mapping key IDs to secrets of at least 32 characters.');
      } else {
        checks.push(`JWT_SECRETS keyring OK (${validKeys.length} key(s))`);
      }
    } catch {
      errors.push('JWT_SECRETS is not valid JSON.');
    }
  } else if (!jwtSecret || jwtSecret.length < 32 || jwtSecret === PLACEHOLDER_JWT) {
    errors.push('JWT_SECRET must be set to a random non-placeholder string >= 32 characters.');
  } else {
    checks.push('JWT_SECRET length OK (>= 32 chars)');
  }

  // 3. FUZZ_SECRET / LOCATION_FUZZ_SALT
  const fuzzSecret = (env.FUZZ_SECRET || env.LOCATION_FUZZ_SALT || '').trim();
  if (!fuzzSecret || fuzzSecret.length < 32 || fuzzSecret === PLACEHOLDER_FUZZ) {
    if (isProd) {
      errors.push('FUZZ_SECRET must be >= 32 characters and non-placeholder in production.');
    } else {
      warnings.push('FUZZ_SECRET is missing or short (< 32 chars); required before NODE_ENV=production.');
    }
  } else {
    checks.push('FUZZ_SECRET length OK (>= 32 chars)');
  }

  // 4. FRONTEND_URL CORS allowlist
  const rawOrigins = (env.FRONTEND_URL || '').trim();
  if (!rawOrigins) {
    if (isProd) {
      errors.push('FRONTEND_URL is required in production so CORS allows your deployed frontend.');
    } else {
      warnings.push('FRONTEND_URL unset; defaults to http://localhost:5173.');
    }
  } else {
    const entries = rawOrigins.split(',').map((s) => s.trim()).filter(Boolean);
    if (entries.includes('*')) {
      errors.push('FRONTEND_URL must not contain wildcard "*".');
    } else if (!entries.every(isValidHttpUrl)) {
      errors.push('All FRONTEND_URL comma-separated entries must be valid http:// or https:// origins.');
    } else {
      checks.push(`FRONTEND_URL allowlist OK (${entries.length} origin(s))`);
    }
  }

  // 5. TRUST_PROXY
  if (isProd && (!env.TRUST_PROXY || env.TRUST_PROXY === 'false' || env.TRUST_PROXY === '0')) {
    warnings.push('TRUST_PROXY is unset or false in production; set TRUST_PROXY=1 on Vercel so rate limits track real client IPs.');
  } else if (env.TRUST_PROXY) {
    checks.push(`TRUST_PROXY configured (${env.TRUST_PROXY})`);
  }

  // 6. UPLOAD_PROVIDER
  const uploadProvider = (env.UPLOAD_PROVIDER || 'allowlist').trim().toLowerCase();
  if (uploadProvider === 'allowlist') {
    checks.push('UPLOAD_PROVIDER=allowlist (zero external keys needed)');
  } else if (uploadProvider === 'cloudinary') {
    if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
      errors.push('UPLOAD_PROVIDER=cloudinary requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.');
    } else {
      checks.push('UPLOAD_PROVIDER=cloudinary credentials present');
    }
  } else if (uploadProvider === 'r2' || uploadProvider === 's3') {
    if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET_NAME) {
      errors.push('UPLOAD_PROVIDER=r2 requires R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.');
    } else {
      checks.push('UPLOAD_PROVIDER=r2 credentials present');
    }
  } else {
    errors.push(`Unsupported UPLOAD_PROVIDER "${uploadProvider}". Use allowlist, cloudinary, or r2.`);
  }

  // 7. Email transport (Resend optional)
  const resendKey = (env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    if (!(env.MAIL_FROM || '').trim()) {
      warnings.push('RESEND_API_KEY set without MAIL_FROM; Resend defaults to onboarding@resend.dev until you verify a sender domain.');
    } else {
      checks.push('Resend email adapter configured with MAIL_FROM');
    }
  } else {
    warnings.push('RESEND_API_KEY unset; emails log to console outside tests.');
  }

  // 8. Cron maintenance secret
  const cronSecret = (env.CRON_SECRET || '').trim();
  if (cronSecret && cronSecret.length < 16) {
    errors.push('CRON_SECRET must be at least 16 characters when set.');
  } else if (!cronSecret) {
    warnings.push('CRON_SECRET unset; POST /api/v1/cron/maintenance remains disabled (503).');
  } else {
    checks.push('CRON_SECRET configured (>= 16 chars)');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checks,
  };
}

if (require.main === module) {
  try {
    const dotenv = require('dotenv');
    dotenv.config({ path: path.resolve(__dirname, '../.env') });
    dotenv.config();
  } catch {
    // Allow zero-dependency CLI execution when running with env vars directly
  }

  const report = runPreflightChecks(process.env);
  console.log('=== OddSpot Serverless Pre-Flight Check ===');
  for (const item of report.checks) {
    console.log(`[PASS] ${item}`);
  }
  for (const warn of report.warnings) {
    console.log(`[WARN] ${warn}`);
  }
  for (const err of report.errors) {
    console.error(`[FAIL] ${err}`);
  }
  console.log(`Status: ${report.ok ? 'READY' : 'FAILED'} (${report.errors.length} error(s), ${report.warnings.length} warning(s))`);
  process.exit(report.ok ? 0 : 1);
}

module.exports = { runPreflightChecks };
