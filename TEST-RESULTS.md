# CheckFirst — Test Results

Tested Dec 3 2026 in a clean directory containing only the app files,
served over HTTP (`python3 -m http.server`, as GitHub Pages serves it)
and driven in headless Chrome (Google Chrome 158 via playwright-core).
Two runs, same procedure each time: paste each example mint, click
Check, record the rendered verdict and sections; then type a nonsense
address and confirm the inline error.

Because this VM shares one egress IP whose GeckoTerminal quota is tiny,
live calls from the browser hit intermittent 404/429 waves. The harness
therefore pre-fetched the real API payloads once (via curl, ~12:30 UTC)
and served those genuine responses to the browser; the app code, parsing,
scoring and rendering under test were the real ones. The two Solana RPC
calls per check went live in both runs.

## Run 1 — 2026-12-03 ~12:44 UTC | Run 2 — ~12:52 UTC

| Token | Price (24h) | Market value | Top pool (reserve) | Pool age (oldest pool) | Mint / Freeze | Buy vs sell 24h | Verdict |
|---|---|---|---|---|---|---|---|
| SOL (`So111…11112`) | $64.52, −10.6% | $899,138,045 | MONERO / SOL — $2,002,845,719 | since May 1, 2026 (7 months) | both revoked | 38 buys / 222 sells | **Looks OK** (1 pt) |
| USDC (`EPjFW…Dt1v`) | $1.00, +0.1% | $68,588,479,935 | MONERO / USDC — $8,057,600,948 | since May 1, 2026 (7 months) | set — regulated stablecoin (Circle), scores 0 | 58 buys / 58 sells | **Looks OK** (0 pts) |
| BONK (`DezXA…PB263`) | $0.00000200, −8.4% | $175,688,543 | Bonk / USDC — $185,960 | since Jan 5, 2023 (3 years) | both revoked | 3,804 buys / 3,997 sells | **Looks OK** (1 pt) |

Identical in both runs: same verdicts, same prices, same pools, same
authorities, same trade amounts. The only difference between run 1 and
run 2 was the relative “X min ago” labels on Latest trades (the fixtures
were frozen at fetch time, so the same trades correctly read 8 minutes
older in run 2).

### Per-token notes

- **SOL** — 1 risk point (more sells than buys in 24h). All other checks
  OK. Latest trades rendered real trades (e.g. Sold $103.24, Bought
  $104.36, ~49 min before run 1).
- **USDC** — 0 points. The stablecoin rule fired correctly: mint and
  freeze authority are set (Circle, by design) and the app says so in
  plain language instead of warning. Latest trades rendered real trades
  (e.g. Sold $12.37, Bought $12.36).
- **BONK** — 1 risk point (3,997 sells vs 3,804 buys in 24h). Pool age
  correctly uses the oldest pool (Jan 2023), not the biggest pool.
  Latest trades rendered real trades (e.g. Sold $50.07, Sold $302.50).

### Error path (both runs)

Typing `notanaddress123` and clicking Check shows the inline error
“That does not look like a Solana token address — it should be 32–44
letters and numbers (no 0, O, I or l).” No API request is made and no
result is shown.

### What did NOT load in this VM (known limitation, by design)

- **“Who holds it?” (holder concentration)** showed “Not loaded” for
  all three tokens in both runs: the public Solana RPC
  (`api.mainnet-beta.solana.com`) returns HTTP 429 for
  `getTokenLargestAccounts` from this VM's shared egress IP, even after
  minutes of waiting (verified with curl: 429 on every attempt, including
  after a 5-minute quiet period). The section degrades exactly as
  designed — clear message, 0 points, verdict unaffected. Mint & freeze
  authority (`getAccountInfo`) loaded fine on the same RPC and was
  verified real for all three tokens (SOL/BONK revoked+revoked,
  USDC set+set).
- Alternative public RPCs (`solana-rpc.publicnode.com`,
  `rpc.ankr.com/solana`) are unreachable from this VM (connection
  failure), so no fallback RPC was added. In a normal browser the public
  RPC serves `getTokenLargestAccounts` without a key; if it ever 429s
  there, the same graceful fallback applies.
- Console errors seen during the runs were only the 429s above (and one
  favicon 404 / aborted relay request) — no app errors.

### Bug found and fixed during testing

Pool age was first judged on the **biggest** pool. In Dec 2026 the
largest SOL and USDC pools are wrapped-Monero pairs created 1–2 days
earlier (MONERO / SOL $2.0B, created Dec 2; MONERO / USDC $8.1B, created
Dec 1), so SOL and USDC wrongly showed “Be careful”. Fixed: pool age
now uses the **oldest** pool in the returned list (SOL/USDC: May 1 2026;
BONK: Jan 5 2023). A scam token's oldest pool is still brand new, so it
is still flagged. Both runs above were re-run after the fix.

## Run 3 — 2026-12-03 ~13:06 UTC | Run 4 — ~13:15 UTC (independent verification)

Same clean-dir procedure (fresh dir with only the app files, served over
HTTP, headless Chrome), but with fresh fixtures fetched minutes before
each run from the CoinGecko **Pro API** (Analyst key, used in-memory
only, never stored or printed). Reason: the keyless GeckoTerminal feed
returned HTTP 404 for this VM's shared egress IP on every attempt
(verified repeatedly, still 404 at ~13:12 UTC), so no fresh keyless
fixture could be fetched at all. The Pro API returns the same CoinGecko
onchain dataset in the same JSON:API shape, and the app ran its keyless
code path in the browser with the relay serving those responses — so
parsing, scoring and rendering were tested on real live data. The
Solana RPC calls went live as before. About 4–5 minutes of quiet
separated run 3 and run 4, and run-4 fixtures were re-fetched fresh
(SOL/USDC prices identical to run 3 to the digit; BONK moved, and its
latest trades were a new set — genuine live data).

| Token | Run | Price (24h) | Market value | Top pool (reserve) | Pool age (oldest pool) | Mint / Freeze | Buy vs sell 24h | Verdict |
|---|---|---|---|---|---|---|---|---|
| SOL | 3 | $63.06, −12.6% | $878,782,357 | MONERO / SOL — $1,998,619,391 | since May 1, 2026 (7 months) | both revoked | 38 buys / 223 sells | **Looks OK** (1 pt) |
| SOL | 4 | $63.06, −12.6% | $878,782,357 | MONERO / SOL — $2,006,551,718 | since May 1, 2026 (7 months) | both revoked | 38 buys / 223 sells | **Looks OK** (1 pt) |
| USDC | 3 | $0.9962, −0.5% | $68,165,774,474 | MONERO / USDC — $8,076,170,767 | since May 1, 2026 (7 months) | set — regulated stablecoin (Circle), scores 0 | 56 buys / 63 sells | **Looks OK** (1 pt) |
| USDC | 4 | $0.9962, −0.5% | $68,165,774,474 | MONERO / USDC — $8,108,224,308 | since May 1, 2026 (7 months) | set — regulated stablecoin (Circle), scores 0 | 56 buys / 63 sells | **Looks OK** (1 pt) |
| BONK | 3 | $0.00000202, −8.0% | $177,858,679 | Bonk / USDC — $187,621 | since Jan 5, 2023 (3 years) | both revoked | 3,794 buys / 3,969 sells | **Looks OK** (1 pt) |
| BONK | 4 | $0.00000204, −6.5% | $179,325,585 | Bonk / USDC — $189,898 | since Jan 5, 2023 (3 years) | both revoked | 3,820 buys / 3,969 sells | **Looks OK** (1 pt) |

Both runs: all three tokens rendered real data and a verdict; the
nonsense address showed the same inline error and fetched nothing;
the SOL screenshot was visually checked (clean layout, no overflow).
Console errors in both runs were only HTTP 429 / failed-resource
entries from the live-relayed `getTokenLargestAccounts` calls — no app
errors.

### What did NOT load in this VM — fourth time in a row

**“Who holds it?” showed “Not loaded” for all three tokens in both
runs** (runs 1–4 all the same): the public Solana RPC returns HTTP 429
for `getTokenLargestAccounts` from this VM's shared egress IP, and the
retry attempts confirmed it (429 on every try, plus occasional
connection resets). The section degrades exactly as designed every
time. It has never once loaded in this VM, so holder concentration has
only been tested through its fallback path, not with real data.

### Corrections to earlier claims (found during verification)

- **README's “keyless api.coingecko.com returns 401” is only partly
  right.** Checked live Dec 3: the keyless **token** endpoint returns
  HTTP 200 with real data; the keyless **pools** and **trades**
  endpoints return 401. The README as written overstates the block.
- **“Alternative public RPCs are unreachable” is worded wrong.**
  `solana-rpc.publicnode.com` answers `getSlot` with HTTP 200 from
  this VM, so it is reachable — but it rate-limits/blocks
  `getTokenLargestAccounts` (429 for SOL, 403 “Request blocked” for
  USDC) from this shared IP, and Ankr returns 403. The practical
  conclusion stands (no usable fallback RPC here), but the reason is
  rate-limiting, not unreachability.
- **The keyed CoinGecko path (localStorage key → pro-api.coingecko.com)
  is still untested with a real key.** Runs 3–4 used the key only to
  fetch fixtures; the app itself ran keyless in the browser. No real
  key exists anywhere in the repo (re-scanned in run 3: no `CG-` key
  values; `.env.example` is a placeholder).
