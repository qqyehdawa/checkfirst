# CheckFirst — Check a Solana token before you buy

A pre-swap token check for newcomers to Solana. Paste a token mint address
and get a plain-language traffic-light verdict — **Looks OK / Be careful /
High risk** — plus one-sentence explanations of the price, liquidity, pool
age, mint & freeze authority, holder concentration and buy-vs-sell pressure.

Built for the Superteam Earn **“Long Tail: Consumer Apps with CoinGecko
Data”** hackathon (Consumer Apps track), 1–15 Dec 2026. Track lens: *could
someone new to crypto use it without help?*

## Screenshots

| SOL check | USDC check |
|---|---|
| ![SOL check](screenshots/run2-1-sol.png) | ![USDC check](screenshots/run2-2-usdc.png) |

| BONK check (mobile) | Invalid address |
|---|---|
| ![BONK check on mobile](screenshots/run2-3-bonk.png) | ![Invalid address error](screenshots/run2-4-error.png) |

## Setup

No build step, no backend, no dependencies to install. It is a pure static
site (`index.html` + `app.js` + `style.css`).

```bash
# Option 1 — just open it
open index.html

# Option 2 — serve it (same as GitHub Pages will)
python3 -m http.server 8000
# then open http://localhost:8000
```

To deploy: push this folder to a public GitHub repository and turn on
GitHub Pages (Settings → Pages → Deploy from a branch). The live demo then
works with no key at all.

### API key (optional)

The app works without a key. If you have a CoinGecko key — for example the
free **Analyst** key the Long Tail Builder Kit gives registered builders
(normally $129/month, free until 31 Dec 2026 via the access form) — open the
“CoinGecko API key (optional)” panel in the app, pick the key type (Demo or
Pro / Analyst) and paste it. The key is stored only in your browser
(`localStorage`); it is never sent anywhere except `api.coingecko.com` /
`pro-api.coingecko.com`, and never committed. See `.env.example`.

## How CoinGecko API is used

Every market number on screen comes from CoinGecko's onchain data
(GeckoTerminal), live at check time — nothing is invented or hard-coded.

| What the app shows | Endpoint (network `solana`) |
|---|---|
| Token name, symbol, live price, market value, 24h volume, total supply | `GET /onchain/networks/{network}/tokens/{token_address}` |
| Top pools: liquidity (`reserve_in_usd`), pool age (`pool_created_at`), 24h price change, 24h buys/sells | `GET /onchain/networks/{network}/tokens/{token_address}/pools` |
| Latest trades (buy/sell, size, time) from the top pool | `GET /onchain/networks/{network}/pools/{pool_address}/trades` |

**Two data paths, one parser** (both return the same JSON:API shape):

- **With a key:** the official CoinGecko API — Demo keys use
  `https://api.coingecko.com/api/v3` with header `x-cg-demo-api-key`,
  Pro / Analyst keys use `https://pro-api.coingecko.com/api/v3` with
  header `x-cg-pro-api-key`. This is the path the Builder Kit recipe
  demonstrates. If the keyed call fails, the app falls back to the
  keyless GeckoTerminal feed and says so.
- **Without a key (default, so the live demo works for judges):** the
  GeckoTerminal public API, `https://api.geckoterminal.com/api/v2` —
  CoinGecko's own onchain data product, no key required. GeckoTerminal
  paths are `/networks/solana/...` — they do NOT contain `/onchain/`
  (that segment belongs to CoinGecko's API only).

Why the fallback exists: as of December 2026 the keyless
`api.coingecko.com` onchain endpoints return `401 — Requests without API
key are not allowed for this endpoint` (verified live in a real browser,
Dec 4 2026 — the token endpoint too), so a keyless demo cannot use them.
The GeckoTerminal feed serves the same onchain dataset without a key,
which keeps the public demo working. Attribution “Data by CoinGecko” is
shown in the header, next to the results, and in the footer.

> **Fixed Dec 4, 2026:** the first release called GeckoTerminal with
> CoinGecko's `/onchain/` path segment, which returns an HTML 404 for
> every token — so the deployed demo showed "No token found" for SOL,
> USDC and BONK in a real browser. The paths are now correct per source,
> sources fall back to each other, and only a JSON 404 means "no token
> found" — any other failure says the data provider is busy instead.

If any call fails or is rate-limited, the affected section shows
“couldn't load” and is left out of the verdict — the app never shows
made-up numbers.

### Verdict scoring (transparent, in `app.js`)

Each check adds risk points: liquidity ≥$100k 0 / $10k–$100k 1 / <$10k 2;
pool age (of the *oldest* pool, see below) >30d 0 / 7–30d 1 / <7d 2;
mint authority set 2 (0 if revoked);
freeze authority set 1 (0 if revoked); top-10 holders <30% 0 / 30–50% 1 /
>50% 2; more sells than buys in 24h 1. Total 0–1 = Looks OK, 2–3 = Be
careful, 4+ = High risk. Unknown (failed load) = 0 points, shown as
“Not loaded”.

Three documented judgement calls, all using live data — only the
interpretation differs:
- **Pool age uses the oldest pool, not the biggest.** A large token's
  biggest pool can be a brand-new pair (in Dec 2026 the largest SOL and
  USDC pools were wrapped-Monero pairs created 1–2 days earlier, with
  billions in reserves), while the token itself has traded for years.
  The oldest pool's creation date is the honest signal for “how long has
  this token been trading?” — a scam token's oldest pool is still brand
  new, so it is still flagged.
- For the regulated stablecoins USDC and USDT, mint and freeze authority
  are *supposed* to be set (the issuer can mint and freeze by design), so
  those two checks score 0 for those two mints and say so in plain
  language. The authority values themselves still come from the live
  Solana RPC.
- For tokens with a market value of $1B or more, the top-10 holder check
  scores 0: at that size the biggest wallets are usually exchanges
  holding coins for their users, so concentration alone is not a warning.

## How Solana is used

Solana is not just the theme — the two safety checks that matter most for
a newcomer come straight from the Solana blockchain via the public
JSON-RPC (`https://api.mainnet-beta.solana.com`, no key):

- **Mint & freeze authority** — `getAccountInfo` on the mint address,
  decoding the 82-byte SPL Token mint account (mint-authority option at
  bytes 0–3, freeze-authority option at bytes 46–49). This answers “can
  the creator make more tokens?” and “can transfers be frozen?” from
  onchain truth, not from a third-party label.
- **Holder concentration** — `getTokenLargestAccounts` (top 20 accounts),
  summed for the top 10 and divided by the live total supply from
  CoinGecko. This answers “do a few wallets own most of it?”
- Every result links to the token on **Solscan**
  (`https://solscan.io/token/{mint}`) for independent verification.

## Testing

Tested in a clean directory containing only the app files, served over
HTTP (as GitHub Pages serves it) and driven in headless Chrome:

- **Run 1 & Run 2** (Dec 3 2026): SOL, USDC and BONK each returned real
  live data (price, pools, liquidity, pool age, mint & freeze authority,
  buy/sell pressure, latest trades) and rendered a verdict — all three
  “Looks OK”. A nonsense address (`notanaddress123`) shows an inline
  “not a Solana address” error and fetches nothing. See
  `TEST-RESULTS.md` for the exact numbers per run.
- **Dec 4, 2026 correction:** those runs used pre-fetched real payloads
  served to the browser — they never exercised the app's live keyless
  code path in a real browser, and the deployed demo was in fact broken
  (wrong GeckoTerminal paths, see above) until the Dec 4 fix. The
  redeployed demo was re-tested live in a real browser at the deployed
  GitHub Pages URL with no fixtures; results are in `TEST-RESULTS.md`.
- **Known test-environment limitation:** this VM shares one egress IP
  whose GeckoTerminal quota is tiny, so live browser runs there hit
  intermittent 404/429 waves, and the public Solana RPC rate-limits
  `getTokenLargestAccounts` (429) from that IP — so the “Who holds it?”
  section showed “Not loaded” in both runs and scored 0 (its designed
  fallback). Mint & freeze authority (`getAccountInfo`) loaded fine and
  was verified real for all three tokens. The app itself is unaffected
  in a normal browser (both APIs send `access-control-allow-origin: *` /
  origin echo, verified live). For the VM runs the harness served freshly
  fetched real API payloads; the app code, parsing, scoring and
  rendering under test were the real ones.

## What is NOT in this repo

- No API keys. (`.env.example` contains a placeholder only.)
- No backend, no tracking, no analytics.
- Nothing is submitted to Superteam Earn from here — submission is a
  separate step (repo → GitHub Pages → demo video → Earn listing).
