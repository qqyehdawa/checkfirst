# CheckFirst — Test Results

## 4 Dec 2026 — CORRECTION: runs 1–4 never tested the live keyless path, and the deployed demo was broken

**Read this first — it corrects the record below.** Runs 1–4 (3 Dec) tested
the app's parsing, scoring and rendering with pre-fetched real API payloads
served to the browser. They did NOT test the app's live keyless code path
end to end in a real browser — and that path was broken from the start:

- The app called GeckoTerminal with CoinGecko's `/onchain/` path segment
  (`api.geckoterminal.com/api/v2/onchain/networks/...`). GeckoTerminal has
  no such route: it returns an HTML 404 page ("The page you were looking
  for doesn't exist") for every token.
- The app treated ANY 404 as "no such token", so in a real browser SOL,
  USDC and BONK all showed "No token found at that address" — confirmed
  4 Dec 2026 in a real browser, and on the live demo four times that
  morning.
- The "4 clean passes" below are therefore passes of parsing, scoring and
  rendering only, NOT of the live demo. The live demo had never once
  returned a verdict in a real browser before this fix.

**Verified live in a real browser, 4 Dec 2026 (~03:55 UTC):**

- Keyless CoinGecko token endpoint (`api.coingecko.com/api/v3/onchain/
  networks/solana/tokens/...`) → 401 JSON: "Requests without API key are
  not allowed for this endpoint." Keyless CoinGecko pools → 401 too. (This
  supersedes the 3 Dec note below claiming the keyless token endpoint
  returned 200 — as of 4 Dec it does not, in a real browser.)
- GeckoTerminal with the WRONG `/onchain/` path → HTML 404 page.
- GeckoTerminal with the CORRECT paths (`/api/v2/networks/solana/
  tokens/...`, `.../tokens/.../pools`) → valid live JSON: SOL "Wrapped SOL"
  $68.39, BONK "Bonk" $0.0000204, SOL pools non-empty (first pool
  "MONERO / SOL").
- A genuinely nonexistent token on the correct GeckoTerminal path → JSON
  404: `{"errors":[{"status":"404","title":"Not Found"}]}` — a clean,
  machine-readable "not found" signal, distinct from the HTML 404 of a
  wrong route.

**Fix applied 4 Dec 2026 (app.js):**

1. GeckoTerminal now uses its real paths (`/networks/solana/...`, no
   `/onchain/`); CoinGecko keeps `/onchain/networks/solana/...`.
2. Sources are tried in order with a real fallback: keyed = CoinGecko
   first, GeckoTerminal second; keyless = GeckoTerminal first, keyless
   CoinGecko second.
3. Errors are separated: only a JSON 404 means "no token found"; any
   other failure (401/403/429/5xx, network error, HTML error page) shows
   "the data provider is busy right now — please try again in a minute"
   and never judges the token.
4. If pool data cannot be loaded from any source, the liquidity, pool-age
   and buy/sell checks show "not loaded, skipped" and score 0 points —
   they no longer score "no pools found" as 2 risk points.

**Live re-test after redeploy (real browser, deployed Pages URL — no
fixtures):** the first redeploy (commit 50fa2e5) was itself broken — see
below. The corrected redeploy's live re-test is recorded at the end of
this section.

### Second bug found during the Dec 4 live re-test (same day)

The redeployed demo (commit 50fa2e5) still failed in a real browser:
SOL first showed "No token found" (a stale cached copy, right at the
build boundary), then "Could not reach the data providers". The
deployment itself was verified correct (Pages build #2 succeeded in
36 s; the served app.js contained the new code), and the GeckoTerminal
API answered correctly when loaded directly — so the failure was in
the app: the fix had renamed the data-source variable from
`usedSource` to `tokenSource` in `checkToken`, but the `return`
statement at the end of the function still read `usedSource.label`.
Every successful token lookup therefore threw a `ReferenceError` just
before rendering, and the generic error message hid it.
`node --check` cannot catch this (it only checks syntax), which is
why it slipped through.

Fixed the same day (one line: `usedSource.label` →
`tokenSource.label`), then verified the real code path end to end
before redeploying — with a Node harness that loads the actual
app.js with DOM stubs and runs live checks (no fixtures):

| Token | GT token | GT pools | GT trades | Mint / Freeze (Solana RPC) | Holders | Verdict |
|---|---|---|---|---|---|---|
| SOL | 200 | 200 | 200 | loaded, both revoked | Not loaded (RPC 429 from this VM) | **Looks OK** — $68.39, +3.4% 24h |
| USDC | 200 | 200 | 200 | loaded, stablecoin rule fired (Circle) | Not loaded (RPC 429 from this VM) | **Looks OK** — USD Coin |
| BONK | 200 | 200 | 200 | loaded, both revoked | Not loaded (RPC 429 from this VM) | **Looks OK** — Bonk |
| `111…111` (not a token) | JSON 404 | — | — | — | — | Correctly shows "No token found at that address" |

The error separation now works as designed: a genuine JSON 404 says
"no token found"; any other failure says "the data provider is busy".
The holder-concentration section still shows "Not loaded" from this
VM (public Solana RPC 429s `getTokenLargestAccounts` from this shared
IP); it degrades as designed with 0 points.

### Live re-test of the corrected redeploy (real browser, deployed Pages URL, 4 Dec 2026 ~12:20–12:22 CST)

- The deployed app.js was confirmed to contain the fix
  (`tokenSource.label`).
- SOL: **Looks OK** — $68.39, +3.4% in 24h, market value $948,240,940.
- USDC: **Looks OK** — $1.00, +0.3% in 24h, market value
  $68,551,937,093.
- BONK: first attempt showed "The data provider is busy right now"
  (a transient rate-limit); one retry a minute later: **Looks OK** —
  $0.00000203, −5.0% in 24h, market value $178,493,186.
- `111…111` (not a token): correctly shows "No token found at that
  address." `notanaddress123`: correctly shows the inline format error.
- In this cloud browser, all three Solana-RPC sections (mint
  authority, freeze authority, holder data) showed "Not loaded" for
  every token — the public RPC rate-limits this shared browser IP.
  They degrade as designed (clear message, 0 points) and do not block
  the verdict. From the VM's own network the same day, mint/freeze
  authority loaded fine (see the Node smoke test above), so this is
  IP-dependent, not a code problem; a normal browser usually loads
  them.

---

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
