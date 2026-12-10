const path = require('path');
require('dotenv').config();
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const mongoose = require('mongoose');

let cached = null;
let connectPromise = null;

function extractDbName(uri) {
  if (!uri || typeof uri !== 'string') return '';
  try {
    const withoutQuery = uri.split('?')[0];
    const slashIdx = withoutQuery.lastIndexOf('/');
    return slashIdx !== -1 ? withoutQuery.slice(slashIdx + 1) : '';
  } catch {
    return '';
  }
}

function assertSafeTestDatabase(uri) {
  if (!uri || typeof uri !== 'string') {
    throw new Error('Safety violation: Invalid or empty database URI');
  }
  const dbName = extractDbName(uri).toLowerCase();
  if (
    dbName === 'oddspot' ||
    (/(^|[/?&])oddspot([/?&]|$)/i.test(uri) && !/oddspot_test/i.test(uri))
  ) {
    throw new Error(
      "Safety violation: Refusing to run with NODE_ENV=test against the production database 'oddspot'. " +
        "Use mongodb-memory-server or a dedicated 'oddspot_test' / 'oddspot_test_2' database."
    );
  }
}

mongoose.set('strictQuery', true);
// sanitizeFilter is explicitly false because Mongoose cannot distinguish trusted server-built
// query operators ($nearSphere, $in, $or) from untrusted objects without re-wrapping every query;
// operator safety is enforced instead via strict Zod request validation and explicit $eq/whitelisting.
mongoose.set('sanitizeFilter', false);

// Global default maxTimeMS of 5000 on all query execution
mongoose.plugin((schema) => {
  schema.pre(
    [
      'find',
      'findOne',
      'findOneAndUpdate',
      'findOneAndDelete',
      'findOneAndReplace',
      'countDocuments',
      'updateOne',
      'updateMany',
      'deleteOne',
      'deleteMany',
    ],
    function () {
      if (!this.options || !this.options.maxTimeMS) {
        this.maxTimeMS(5000);
      }
    }
  );
});

async function connect(customUri) {
  const isTestEnv = process.env.NODE_ENV === 'test';
  const uri = customUri || (isTestEnv && process.env.MONGODB_TEST_URI) || process.env.MONGODB_URI;

  if (!uri) throw new Error('MONGODB_URI is not set');

  if (isTestEnv) {
    assertSafeTestDatabase(uri);
  }

  // If already connected, reuse connection
  if (cached && mongoose.connection.readyState === 1) {
    return cached;
  }

  // Coalesce concurrent cold-start connect() calls onto a single promise
  if (!connectPromise) {
    connectPromise = mongoose
      .connect(uri, {
        autoIndex: process.env.NODE_ENV !== 'production',
        writeConcern: { w: 'majority', wtimeoutMS: 5000 },
        retryWrites: true,
        maxPoolSize: process.env.VERCEL ? 5 : 10,
        serverSelectionTimeoutMS: 5000,
      })
      .then((conn) => {
        cached = conn;
        return conn;
      })
      .finally(() => {
        connectPromise = null;
      });
  }

  return await connectPromise;
}

async function disconnect() {
  connectPromise = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  cached = null;
}

module.exports = {
  connect,
  disconnect,
  extractDbName,
  assertSafeTestDatabase,
  mongoose,
};
