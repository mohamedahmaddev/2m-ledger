'use strict';
const fs = require('fs');
const path = require('path');

let query;
let exec;
let driver;

if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.PG_POOL || 5),
    ssl: process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false },
    idleTimeoutMillis: 30000,
  });
  query = (sql, params) => pool.query(sql, params || []);
  exec = (sql) => pool.query(sql);
  driver = 'pg';
} else {
  const { PGlite } = require('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR || path.join(__dirname, '..', '.data', 'pglite');
  const pglite = new PGlite(dir);
  query = (sql, params) => pglite.query(sql, params || []);
  exec = (sql) => pglite.exec(sql);
  driver = 'pglite';
}

async function init() {
  let schema;
  try { schema = require('./schema.generated.js'); }
  catch (e) { schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'); }
  await exec(schema);
}

module.exports = { query, exec, init, driver };
