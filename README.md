# دفتر 2M

Ledger for the 2M perfume business: purchases, sales, customer balances, partner balances.
Arabic UI, mobile first, server-rendered (Express + EJS + Postgres).

## Run locally

```bash
npm install
# no DATABASE_URL set -> uses an embedded Postgres (PGlite) in .data/
SEED_OWNER_PASSWORD=yourpass npm run seed
npm start            # http://localhost:3000
```

## Production

Environment variables:

| var | meaning |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon). When set, `pg` is used instead of PGlite |
| `SESSION_SECRET` | random string for the signed session cookie |
| `API_TOKEN` | bearer token for `POST /api/entries` (leave empty to disable the API) |
| `COOKIE_SECURE` | `on` behind HTTPS (Render sets it) |
| `SEED_OWNER_PASSWORD` | only read by `npm run seed` |

`npm run seed` creates the owner user and the opening entries (cash 1130, bags 20 paid by the
partner, bottles 350, diffusers 1607, raw materials 180, and a 1007 deposit from Mohamed's
Vodafone Cash). It does nothing if entries already exist.

## API (for Instinct)

```bash
curl -X POST "$URL/api/entries" \
  -H "Authorization: Bearer $API_TOKEN" -H "Content-Type: application/json" \
  -d '{"kind":"sale","amount":450,"customer":"أحمد","paid":true,"note":"بلو دي شانل","method":"vodafone"}'
```

`GET /api/summary` returns cash, receivables and partner/customer balances.

## Entry kinds

`sale` (بيع), `collection` (تحصيل من عميل), `purchase` (شراء), `expense` (مصروف),
`deposit` (فلوس دخلت من شريك), `withdrawal` (سحب شريك), `opening` (رأس مال افتتاحي).

A purchase/expense with `partner_id` was paid by that partner from his own pocket: the cash box
is untouched and the partner's balance grows by the amount.
