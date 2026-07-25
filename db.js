// db.js
// Single shared connection to the Turso (hosted SQLite / libSQL) database.
// Turso is used instead of Supabase: same idea (managed hosted DB), different
// provider. Free tier, no credit card, dead simple client library.
//
// Locally, if TURSO_DATABASE_URL is not set, this falls back to a plain
// local SQLite file (finpulse.db) so you can develop without any account.

require('dotenv').config();
const { createClient } = require('@libsql/client');

const url = process.env.TURSO_DATABASE_URL || 'file:finpulse.db';
const authToken = process.env.TURSO_AUTH_TOKEN; // not needed for local file mode

const client = createClient(
  authToken ? { url, authToken } : { url }
);

module.exports = client;
