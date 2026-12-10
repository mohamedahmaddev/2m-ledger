'use strict';
const bcrypt = require('bcryptjs');
const db = require('./db');
const base = require('./base');

function hash(password) {
  return bcrypt.hashSync(password, 10);
}

function check(password, stored) {
  try { return bcrypt.compareSync(password, stored || ''); } catch (e) { return false; }
}

function requireLogin(req, res, next) {
  if (!req.session || !req.session.userId) return res.redirect(base + '/login');
  res.locals.user = req.session.user || null;
  next();
}

// Blocks cross-site form posts: the browser must send our own origin.
function sameOrigin(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.get('origin') || req.get('referer') || '';
  if (!origin) return next();
  try {
    const host = new URL(origin).host;
    if (host !== req.get('host')) return res.status(403).send('طلب مرفوض');
  } catch (e) { return res.status(403).send('طلب مرفوض'); }
  next();
}

function requireApiToken(req, res, next) {
  const expected = process.env.API_TOKEN || '';
  if (!expected) return res.status(503).json({ error: 'api_disabled' });
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (token !== expected) return res.status(401).json({ error: 'unauthorized' });
  next();
}

async function findUser(username) {
  const r = await db.query('select * from users where lower(username) = lower($1) and active', [username || '']);
  return r.rows[0] || null;
}

module.exports = { hash, check, requireLogin, sameOrigin, requireApiToken, findUser };
