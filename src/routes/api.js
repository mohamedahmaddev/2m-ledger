'use strict';
const express = require('express');
const ledger = require('../ledger');
const { requireApiToken } = require('../auth');
const fmt = require('../format');
const base = require('../base');

const router = express.Router();

// POST /api/entries — used by Instinct to log a sale or any movement.
router.post('/entries', requireApiToken, async (req, res) => {
  try {
    const b = req.body || {};
    const amount = b.amount != null ? fmt.parseAmount(b.amount) : NaN;
    const id = await ledger.addEntry({
      entry_date: b.date || b.entry_date,
      kind: b.kind,
      amount,
      method: b.method,
      customer_name: b.customer || b.customer_name,
      partner_id: b.partner_id ? Number(b.partner_id) : null,
      paid: b.paid,
      note: b.note,
      category: b.category,
      source: 'api',
    }, null);
    const s = await ledger.summary();
    res.status(201).json({ ok: true, id, cash: s.cash, receivables: s.receivables });
  } catch (e) {
    res.status(400).json({ ok: false, error: String(e.message || e) });
  }
});

router.get('/summary', requireApiToken, async (req, res) => {
  const [s, partners, customers] = await Promise.all([ledger.summary(), ledger.partners(), ledger.customers()]);
  res.json({ ok: true, summary: s, partners, customers });
});

router.get('/entries', requireApiToken, async (req, res) => {
  const rows = await ledger.listEntries({ month: req.query.month, kind: req.query.kind, limit: Number(req.query.limit) || 50 });
  res.json({ ok: true, entries: rows });
});

module.exports = router;
