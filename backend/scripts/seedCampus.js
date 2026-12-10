// backend/scripts/seedCampus.js
// Parameterized, idempotent campus starter seeder.
// Safe preview mode: node scripts/seedCampus.js --dry-run

const { fuzzLocation } = require('../utils/fuzzLocation');
const { toCityKey, resolveCountry } = require('../utils/place');

function parseArgs(argv = process.argv.slice(2)) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      args[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
    } else {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

function toSlug(name) {
  return String(name || 'campus-oddspots')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'campus-oddspots';
}

function buildCampusPlan(args = {}, env = process.env) {
  const campusName = String(args.campus || env.CAMPUS_NAME || 'Main Campus OddSpots').trim();
  const slug = toSlug(args.slug || env.CAMPUS_SLUG || campusName);
  const city = String(args.city || env.CAMPUS_CITY || 'University Town').trim();
  const state = String(args.state || env.CAMPUS_STATE || '').trim();
  const rawCountry = String(args.country || env.CAMPUS_COUNTRY || 'United States').trim();
  const resolvedCountry = resolveCountry(rawCountry);
  const country = resolvedCountry ? resolvedCountry.name : rawCountry;
  const countryCode = resolvedCountry ? resolvedCountry.code : 'US';
  const cityKey = toCityKey(city) || 'campus';

  const lat = Number(args.lat ?? env.CAMPUS_LAT ?? 37.8719);
  const lng = Number(args.lng ?? env.CAMPUS_LNG ?? -122.2585);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) {
    throw new Error('Invalid campus coordinates: provide non-zero finite --lat and --lng.');
  }

  const adminUsername = String(args['admin-username'] || env.CAMPUS_ADMIN_USERNAME || 'campus_scout').trim();
  const adminEmail = String(args['admin-email'] || env.CAMPUS_ADMIN_EMAIL || 'admin@campus.example.edu').trim().toLowerCase();
  const adminPassword = String(args['admin-password'] || env.CAMPUS_ADMIN_PASSWORD || '');

  const starterSpots = [
    {
      title: `${campusName} — Acoustic Quad Tile`,
      body: 'Stand directly on the center stone of the main quad paving circle and speak softly toward the colonnade—notice the natural parabolic echo.',
      type: 'find',
      tags: ['campus', 'acoustics', 'quad'],
      warnings: [],
      hideExact: false,
      coordinates: [lng, lat],
      images: [{ url: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=800&q=80' }],
    },
    {
      title: `${campusName} — Archive Corner Plaque`,
      body: 'Tucked beside the old humanities wing steps is a weathered survey brass marker predating the modern walkways.',
      type: 'find',
      tags: ['campus', 'history', 'architecture'],
      warnings: ['walking_required'],
      hideExact: false,
      coordinates: [Number((lng + 0.0018).toFixed(6)), Number((lat + 0.0014).toFixed(6))],
      images: [{ url: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=800&q=80' }],
    },
    {
      title: `${campusName} — Hidden Courtyard Sun Dial`,
      body: 'Quiet study nook shaded by ivy where an unlabelled sundial sits near a brick archway. Get within 300m to reveal the exact pin.',
      type: 'find',
      tags: ['campus', 'secret', 'sundial'],
      warnings: [],
      hideExact: true,
      coordinates: [Number((lng - 0.0015).toFixed(6)), Number((lat - 0.0012).toFixed(6))],
      images: [{ url: 'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&w=800&q=80' }],
    },
  ];

  return {
    campusName,
    slug,
    city,
    state,
    country,
    countryCode,
    cityKey,
    center: { type: 'Point', coordinates: [lng, lat] },
    admin: { username: adminUsername, email: adminEmail, passwordProvided: adminPassword.length >= 8 },
    adminPassword,
    starterSpots,
  };
}

async function seedCampus(args = {}, env = process.env) {
  const plan = buildCampusPlan(args, env);
  if (args['dry-run']) {
    return { dryRun: true, plan: { ...plan, adminPassword: plan.admin.passwordProvided ? '[REDACTED]' : '(required for live run)' } };
  }

  if (!plan.adminPassword || plan.adminPassword.length < 8) {
    throw new Error('Provide --admin-password (or CAMPUS_ADMIN_PASSWORD) >= 8 characters for live seeding.');
  }

  const bcrypt = require('bcrypt');
  const { BCRYPT_ROUNDS } = require('../config/auth');
  const { connect, disconnect, mongoose } = require('../db');
  const { User, Community, Membership, Post } = require('../models');

  await connect();
  try {
    const passwordHash = await bcrypt.hash(plan.adminPassword, BCRYPT_ROUNDS);
    const adminUser = await User.findOneAndUpdate(
      { usernameLower: plan.admin.username.toLowerCase() },
      {
        $setOnInsert: {
          username: plan.admin.username,
          usernameLower: plan.admin.username.toLowerCase(),
          email: plan.admin.email,
          emailLower: plan.admin.email,
          passwordHash,
          role: 'admin',
          emailVerified: true,
          emailVerifiedAt: new Date(),
          ageConfirmedAt: new Date(),
          onboardingDone: true,
        },
      },
      { upsert: true, new: true }
    );

    const community = await Community.findOneAndUpdate(
      { slug: plan.slug },
      {
        $setOnInsert: {
          name: plan.campusName,
          slug: plan.slug,
          description: `Hyperlocal OddSpot chapter for ${plan.campusName} in ${plan.city}.`,
          scope: 'city',
          place: { city: plan.city, state: plan.state, country: plan.country },
          center: plan.center,
          createdBy: adminUser._id,
          memberCount: 1,
        },
      },
      { upsert: true, new: true }
    );

    await Membership.updateOne(
      { userId: adminUser._id, communityId: community._id },
      { $setOnInsert: { role: 'owner' } },
      { upsert: true }
    );

    let createdCount = 0;
    for (const spot of plan.starterSpots) {
      const existing = await Post.findOne({ communityId: community._id, title: spot.title }).lean();
      if (existing) continue;

      const postId = new mongoose.Types.ObjectId();
      const feedCoords = spot.hideExact
        ? fuzzLocation(spot.coordinates, postId.toString())
        : spot.coordinates;

      await Post.create({
        _id: postId,
        authorId: adminUser._id,
        communityId: community._id,
        type: spot.type,
        title: spot.title,
        body: spot.body,
        images: spot.images,
        location: { type: 'Point', coordinates: spot.coordinates },
        feedLocation: { type: 'Point', coordinates: feedCoords },
        hideExact: spot.hideExact,
        place: {
          city: plan.city,
          cityKey: plan.cityKey,
          state: plan.state,
          country: plan.country,
          countryCode: plan.countryCode,
        },
        tags: spot.tags,
        warnings: spot.warnings,
      });
      createdCount++;
    }

    if (createdCount > 0) {
      await User.updateOne({ _id: adminUser._id }, { $inc: { 'stats.posts': createdCount } });
    }

    return {
      dryRun: false,
      communitySlug: community.slug,
      adminUsername: adminUser.username,
      createdSpots: createdCount,
    };
  } finally {
    await disconnect();
  }
}

if (require.main === module) {
  try {
    require('dotenv').config();
  } catch {
    // Allow zero-dependency --dry-run execution
  }
  const args = parseArgs();
  seedCampus(args)
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((err) => {
      console.error('Campus seed failed:', err.message);
      process.exit(1);
    });
}

module.exports = { parseArgs, buildCampusPlan, seedCampus };
