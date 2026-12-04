/* CheckFirst — pre-swap token check for Solana.
 * Data sources (verified live in a real browser, 4 Dec 2026):
 *  - With a CoinGecko API key: CoinGecko API (Demo: api.coingecko.com,
 *    Pro/Analyst: pro-api.coingecko.com), onchain endpoints
 *    (/onchain/networks/solana/...). Fallback: GeckoTerminal.
 *  - Without a key: GeckoTerminal public API (api.geckoterminal.com),
 *    CoinGecko's own onchain data product — same dataset, no key needed.
 *    NOTE: GeckoTerminal paths are /networks/solana/... — they do NOT
 *    contain "/onchain/" (that segment belongs to CoinGecko's API only).
 *    The first version used /onchain/ on GeckoTerminal and got an HTML 404
 *    for every token; fixed 4 Dec 2026. Keyless api.coingecko.com onchain
 *    endpoints return 401, so they are only a fallback when keyless.
 *  - Solana public JSON-RPC (api.mainnet-beta.solana.com, no key):
 *    mint/freeze authority (getAccountInfo) and holder concentration
 *    (getTokenLargestAccounts).
 * No market data is ever invented or hard-coded. If a call fails, the
 * section shows "couldn't load" and is left out of the verdict (0 points).
 * A token is only called "not found" when a source answers with a JSON 404;
 * any other failure means "the data provider is busy, try again later".
 */

'use strict';

const GT_BASE = 'https://api.geckoterminal.com/api/v2';
const CG_DEMO_BASE = 'https://api.coingecko.com/api/v3';
const CG_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const SOLANA_RPC = 'https://api.mainnet-beta.solana.com';
const SOLSCAN_TOKEN = 'https://solscan.io/token/';

/* Regulated stablecoins: mint + freeze authority are part of how they work
 * (the issuer can mint and freeze by design). Flagging that as "risk" would
 * be wrong, so these two checks score 0 for these mints and say so plainly.
 * The numbers themselves still come from the live Solana RPC. */
const KNOWN_STABLECOINS = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', issuer: 'Circle' },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', issuer: 'Tether' },
};

const $ = (id) => document.getElementById(id);
const mintInput = $('mintInput');
const checkBtn = $('checkBtn');
const inputError = $('inputError');
const statusEl = $('status');
const resultEl = $('result');

/* ---------- key storage (localStorage only, never committed) ---------- */
function loadKey() {
  try {
    return {
      key: localStorage.getItem('checkfirst_cg_key') || '',
      plan: localStorage.getItem('checkfirst_cg_plan') || 'demo',
    };
  } catch (_) { return { key: '', plan: 'demo' }; }
}
function saveKey(key, plan) {
  try {
    if (key) { localStorage.setItem('checkfirst_cg_key', key); localStorage.setItem('checkfirst_cg_plan', plan); }
    else { localStorage.removeItem('checkfirst_cg_key'); localStorage.removeItem('checkfirst_cg_plan'); }
  } catch (_) {}
}

/* ---------- data-source selection ----------
 * Each source knows its own URL shapes: CoinGecko onchain endpoints live
 * under /onchain/networks/..., GeckoTerminal's under /networks/... .
 * Keyed: CoinGecko first, GeckoTerminal as fallback. Keyless: GeckoTerminal
 * first (keyless CoinGecko onchain endpoints return 401), CoinGecko keyless
 * as a fallback in case it ever reopens. */
function marketSources() {
  const { key, plan } = loadKey();
  const cgBase = plan === 'pro' ? CG_PRO_BASE : CG_DEMO_BASE;
  const cgKeyHeader = plan === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key';
  const cg = (headers, keyed, label) => ({
    label, base: cgBase, headers, keyed,
    tokenUrl: (mint) => `${cgBase}/onchain/networks/solana/tokens/${mint}`,
    poolsUrl: (mint) => `${cgBase}/onchain/networks/solana/tokens/${mint}/pools`,
    tradesUrl: (addr) => `${cgBase}/onchain/networks/solana/pools/${addr}/trades`,
  });
  const gt = {
    label: 'GeckoTerminal (CoinGecko onchain data)',
    base: GT_BASE, headers: {}, keyed: false,
    tokenUrl: (mint) => `${GT_BASE}/networks/solana/tokens/${mint}`,
    poolsUrl: (mint) => `${GT_BASE}/networks/solana/tokens/${mint}/pools`,
    tradesUrl: (addr) => `${GT_BASE}/networks/solana/pools/${addr}/trades`,
  };
  if (key) {
    return [
      cg({ [cgKeyHeader]: key }, true, plan === 'pro' ? 'CoinGecko Pro API' : 'CoinGecko Demo API'),
      gt,
    ];
  }
  return [gt, cg({}, false, 'CoinGecko keyless API')];
}

/* ---------- helpers ---------- */
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
function isValidMint(a) { return BASE58.test(a.trim()); }

async function fetchJson(url, opts = {}, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { ok: res.ok, status: res.status, json };
  } finally { clearTimeout(t); }
}

async function fetchWithRetry(url, opts, tries = 3) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetchJson(url, opts, 15000);
      if (r.ok) return r;
      last = r;
      if (r.status === 429 || r.status >= 500) { await sleep(1000 * (i + 1)); continue; }
      return r; // 4xx other than 429: don't retry
    } catch (e) { last = { ok: false, status: 0, json: null, error: e }; await sleep(1000 * (i + 1)); }
  }
  return last;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpcCall(method, params, tries = 3) {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
  const r = await fetchWithRetry(SOLANA_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  }, tries);
  if (!r || !r.ok || !r.json || r.json.error) return { ok: false, status: r ? r.status : 0, error: r && r.json ? r.json.error : null };
  return { ok: true, result: r.json.result };
}

/* Decode a Solana SPL Token mint account (82 bytes) to read authorities. */
function parseMintAccount(base64Data) {
  const bytes = Uint8Array.from(atob(base64Data), (c) => c.charCodeAt(0));
  if (bytes.length < 82) return null;
  const u32 = (o) => bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24);
  const mintOpt = u32(0);
  const freezeOpt = u32(46);
  const b58 = (o) => base58Encode(bytes.slice(o, o + 32));
  return {
    mintAuthority: mintOpt === 1 ? b58(4) : null,   // null = revoked / none
    freezeAuthority: freezeOpt === 1 ? b58(50) : null,
  };
}
/* Minimal base58 encoder (Bitcoin alphabet) for displaying authority keys. */
function base58Encode(bytes) {
  const ALPH = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = '';
  while (n > 0n) { out = ALPH[Number(n % 58n)] + out; n /= 58n; }
  let zeros = 0;
  for (const b of bytes) { if (b === 0) zeros++; else break; }
  return '1'.repeat(zeros) + (out || '');
}

/* ---------- formatting ---------- */
function fmtUsd(n) {
  if (n == null || isNaN(n)) return '—';
  if (n >= 1000) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (n >= 1) return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 0.01) return '$' + n.toFixed(4);
  return '$' + Number(n).toPrecision(3);
}
function fmtPct(n) {
  if (n == null || isNaN(n)) return '—';
  return (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
}
function fmtCompact(n) {
  if (n == null || isNaN(n)) return '—';
  if (n >= 1e12) return (n / 1e12).toFixed(2) + 'T';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(Math.round(n));
}
function fmtInt(n) { return n == null ? '—' : Math.round(n).toLocaleString('en-US'); }
function timeAgo(iso) {
  if (!iso) return 'unknown';
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return Math.max(1, Math.floor(s / 60)) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' hours ago';
  if (s < 86400 * 30) return Math.floor(s / 86400) + ' days ago';
  if (s < 86400 * 365) return Math.floor(s / (86400 * 30)) + ' months ago';
  return Math.floor(s / (86400 * 365)) + ' years ago';
}
function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/* ---------- verdict scoring ----------
 * Each check adds risk points. 0–1 = Looks OK, 2–3 = Be careful, 4+ = High risk.
 * Unknown (failed load) adds 0 and is shown as "couldn't load". */
function scoreVerdict(checks) {
  let pts = 0;
  for (const c of checks) pts += c.points || 0;
  if (pts <= 1) return { level: 'ok', title: 'Looks OK', summary: 'Nothing in this check stands out as a warning. It still pays to check the project yourself — this is not financial advice.' };
  if (pts <= 3) return { level: 'warn', title: 'Be careful', summary: 'Something in this check needs a second look before you buy. Read the warnings below.' };
  return { level: 'bad', title: 'High risk', summary: 'Several warnings came up. Think twice before putting money in — this looks risky for a newcomer.' };
}

/* ---------- main check ---------- */
/* Try each source in order for the token lookup. A token is only "not
 * found" when a source answers with a JSON 404 (a parsed JSON body and
 * status 404) — that is what GeckoTerminal returns for a genuinely
 * nonexistent token. Any other failure (401/403/429/5xx, network error,
 * timeout, or a non-JSON error page such as an HTML 404) means the data
 * provider is busy, never "no such token". */
async function fetchToken(mint, sources) {
  let sawJson404 = false;
  let sawRateLimit = false;
  let sawKeyError = false;
  for (const src of sources) {
    const r = await fetchWithRetry(src.tokenUrl(mint), { headers: { Accept: 'application/json', ...src.headers } });
    if (r && r.ok && r.json && r.json.data) return { res: r, source: src };
    if (!r) continue;
    if (r.status === 404 && r.json) sawJson404 = true;
    if (r.status === 429) sawRateLimit = true;
    if ((r.status === 401 || r.status === 403) && src.keyed) sawKeyError = true;
  }
  if (sawKeyError) throw new Error('KEY_ERROR');
  if (sawJson404) throw new Error('NOT_FOUND');
  if (sawRateLimit) throw new Error('RATE_LIMIT');
  throw new Error('SOURCE_BUSY');
}

/* Pools: first source with real data wins; no data anywhere means the
 * pool checks are skipped (0 points), never scored as high risk. */
async function fetchPools(mint, sources) {
  for (const src of sources) {
    const r = await fetchWithRetry(src.poolsUrl(mint), { headers: { Accept: 'application/json', ...src.headers } });
    if (r && r.ok && r.json && Array.isArray(r.json.data) && r.json.data.length) {
      return { pools: r.json.data, source: src };
    }
  }
  return { pools: [], source: null };
}

/* Recent trades from the top pool (nice-to-have; failure is non-fatal). */
async function fetchTrades(poolAddress, sources) {
  for (const src of sources) {
    const r = await fetchWithRetry(src.tradesUrl(poolAddress), { headers: { Accept: 'application/json', ...src.headers } });
    if (r && r.ok && r.json && Array.isArray(r.json.data)) return r.json.data.slice(0, 5);
  }
  return [];
}

async function checkToken(mint) {
  const sources = marketSources();
  const primary = sources[0];

  // 1) Token data (price, supply, name), trying each source in order.
  const { res: tokenRes, source: tokenSource } = await fetchToken(mint, sources);
  let fallbackNote = '';
  if (tokenSource !== primary) {
    fallbackNote = primary.keyed
      ? 'Your CoinGecko key did not work for this lookup, so the check ran on the keyless GeckoTerminal feed instead. '
      : 'The first data source did not answer for this lookup, so the check ran on the backup feed instead. ';
  }
  const t = tokenRes.json.data.attributes;
  const price = parseFloat(t.price_usd);
  const totalSupply = parseFloat(t.normalized_total_supply || t.total_supply);

  // 2) Top pools (liquidity, age, 24h change, buy/sell). Try the token's
  //    source first, then the other source; no pools anywhere = skipped.
  const poolsFirst = [tokenSource, ...sources.filter((s) => s !== tokenSource)];
  const { pools } = await fetchPools(mint, poolsFirst);
  const topPool = pools[0] ? pools[0].attributes : null;

  // 3) Recent trades from the top pool (nice-to-have; failure is non-fatal).
  let recentTrades = [];
  if (topPool && pools[0].attributes.address) {
    recentTrades = await fetchTrades(pools[0].attributes.address, poolsFirst);
  }

  // 4) Solana RPC: mint/freeze authority + holder concentration (parallel).
  const [acct, largest] = await Promise.all([
    rpcCall('getAccountInfo', [mint, { encoding: 'base64' }]),
    rpcCall('getTokenLargestAccounts', [mint]),
  ]);
  let authority = null;
  if (acct.ok && acct.result && acct.result.value && acct.result.value.data) {
    authority = parseMintAccount(acct.result.value.data[0]);
  }
  let top10Share = null;
  if (largest.ok && largest.result && Array.isArray(largest.result.value) && totalSupply > 0) {
    const top10 = largest.result.value.slice(0, 10);
    const sum = top10.reduce((a, h) => a + (h.uiAmount || 0), 0);
    top10Share = (sum / totalSupply) * 100;
  }

  return { token: t, pools, topPool, recentTrades, authority, top10Share, sourceLabel: tokenSource.label, fallbackNote };
}

/* ---------- build the sections ---------- */
function buildSections(d) {
  const { token: t, topPool, authority, top10Share } = d;
  const checks = [];
  const isStable = KNOWN_STABLECOINS[d.tokenAddress];
  const priceChange24h = topPool && topPool.price_change_percentage ? parseFloat(topPool.price_change_percentage.h24) : null;

  // 1. Price
  checks.push({
    title: 'Price',
    status: 'ok', points: 0,
    text: priceChange24h == null
      ? `This token costs ${fmtUsd(parseFloat(t.price_usd))} right now. No 24-hour change was available.`
      : `This token costs ${fmtUsd(parseFloat(t.price_usd))} right now — ${priceChange24h >= 0 ? 'up' : 'down'} ${Math.abs(priceChange24h).toFixed(1)}% in the last 24 hours.`,
    detail: `Market value: ${fmtUsd(parseFloat(t.market_cap_usd) || parseFloat(t.fdv_usd))} · 24h trading volume: ${fmtUsd(t.volume_usd ? parseFloat(t.volume_usd.h24) : null)}`,
  });

  // 2. Liquidity — no pool data means the check is skipped (0 points),
  //    never scored as high risk: "could not load" is not "no liquidity".
  if (!topPool) {
    checks.push({ title: 'Liquidity', status: 'unknown', points: 0, text: 'Trading pool data could not be loaded right now — this check was skipped, and it does not count for or against the token.', detail: '' });
  } else {
    const liq = parseFloat(topPool.reserve_in_usd);
    const liqPts = liq >= 100000 ? 0 : liq >= 10000 ? 1 : 2;
    checks.push({
      title: 'Liquidity', status: liqPts === 0 ? 'ok' : liqPts === 1 ? 'warn' : 'bad', points: liqPts,
      text: liq >= 100000
        ? `The biggest pool (${topPool.name}) holds ${fmtUsd(liq)}, so you can usually buy and sell without the price jumping around.`
        : liq >= 10000
          ? `The biggest pool (${topPool.name}) holds only ${fmtUsd(liq)} — a bigger buy or sell could move the price a lot.`
          : `The biggest pool (${topPool.name}) holds only ${fmtUsd(liq)} — very thin. Even a small trade can swing the price.`,
      detail: `Top pool: ${topPool.name} · 24h volume: ${fmtUsd(parseFloat(topPool.volume_usd && topPool.volume_usd.h24))}`,
    });
  }

  // 3. Pool age — judged on the OLDEST pool, not the biggest one.
  // (A big token's largest pool can be a brand-new pair — e.g. a wrapped
  // asset that just launched — while the token itself has traded for years.)
  const allPools = Array.isArray(d.pools) ? d.pools : [];
  const createdDates = allPools
    .map((p) => p.attributes && p.attributes.pool_created_at)
    .filter(Boolean)
    .map((s) => new Date(s).getTime())
    .filter((t) => !Number.isNaN(t));
  const oldestMs = createdDates.length ? Math.min(...createdDates) : null;
  if (!topPool || oldestMs == null) {
    checks.push({ title: 'Pool age', status: 'unknown', points: 0, text: 'Pool age could not be loaded right now — this check was skipped.', detail: '' });
  } else {
    const ageDays = (Date.now() - oldestMs) / 86400000;
    const agePts = ageDays > 30 ? 0 : ageDays > 7 ? 1 : 2;
    const oldestIso = new Date(oldestMs).toISOString();
    checks.push({
      title: 'Pool age', status: agePts === 0 ? 'ok' : agePts === 1 ? 'warn' : 'bad', points: agePts,
      text: ageDays > 30
        ? `This token has been trading in pools since ${fmtDate(oldestIso)} (${timeAgo(oldestIso)}) — it has been around for a while.`
        : ageDays > 7
          ? `The oldest pool opened on ${fmtDate(oldestIso)} (${timeAgo(oldestIso)}) — still fairly new.`
          : `The oldest pool opened on ${fmtDate(oldestIso)} (${timeAgo(oldestIso)}) — brand new, which is when most scams appear.`,
      detail: '',
    });
  }

  // 4. Mint authority
  if (!authority) {
    checks.push({ title: 'Can more be made?', status: 'unknown', points: 0, text: 'Mint authority could not be loaded right now — this check was skipped.', detail: 'Source: Solana blockchain' });
  } else if (isStable) {
    checks.push({ title: 'Can more be made?', status: 'ok', points: 0, text: `${isStable.symbol} is issued by ${isStable.issuer}, a regulated company — it can mint new coins by design, and that is normal for this token.`, detail: 'Source: Solana blockchain' });
  } else if (authority.mintAuthority === null) {
    checks.push({ title: 'Can more be made?', status: 'ok', points: 0, text: 'No — nobody can make more of this token. The mint switch is turned off.', detail: 'Source: Solana blockchain' });
  } else {
    checks.push({ title: 'Can more be made?', status: 'bad', points: 2, text: 'Yes — the creator can still make more tokens at any time, which can dilute your share.', detail: `Mint authority: ${authority.mintAuthority} · Source: Solana blockchain` });
  }

  // 5. Freeze authority
  if (!authority) {
    checks.push({ title: 'Can transfers be frozen?', status: 'unknown', points: 0, text: 'Freeze authority could not be loaded right now — this check was skipped.', detail: 'Source: Solana blockchain' });
  } else if (isStable) {
    checks.push({ title: 'Can transfers be frozen?', status: 'ok', points: 0, text: `${isStable.symbol} is issued by ${isStable.issuer}, a regulated company — it can freeze coins by design (for example if a wallet is hacked), and that is normal for this token.`, detail: 'Source: Solana blockchain' });
  } else if (authority.freezeAuthority === null) {
    checks.push({ title: 'Can transfers be frozen?', status: 'ok', points: 0, text: 'No — nobody can freeze your tokens once you hold them.', detail: 'Source: Solana blockchain' });
  } else {
    checks.push({ title: 'Can transfers be frozen?', status: 'warn', points: 1, text: 'Yes — the creator can freeze transfers, so your tokens could be locked.', detail: `Freeze authority: ${authority.freezeAuthority} · Source: Solana blockchain` });
  }

  // 6. Holder concentration
  if (top10Share == null) {
    checks.push({ title: 'Who holds it?', status: 'unknown', points: 0, text: 'Holder data could not be loaded right now (the Solana network was busy) — this check was skipped. Try again in a minute.', detail: 'Source: Solana blockchain' });
  } else if ((parseFloat(t.market_cap_usd) || parseFloat(t.fdv_usd) || 0) >= 1e9) {
    // For a billion-dollar token the biggest wallets are usually exchanges
    // holding coins for their users, so concentration alone is not a warning.
    checks.push({ title: 'Who holds it?', status: 'ok', points: 0, text: `The 10 biggest wallets hold ${top10Share.toFixed(1)}% of all tokens. For a token this big, those wallets are usually exchanges holding coins for their users, so this alone is not a warning sign.`, detail: 'Source: Solana blockchain (largest token accounts)' });
  } else {
    const hPts = top10Share < 30 ? 0 : top10Share <= 50 ? 1 : 2;
    checks.push({
      title: 'Who holds it?', status: hPts === 0 ? 'ok' : hPts === 1 ? 'warn' : 'bad', points: hPts,
      text: hPts === 0
        ? `The 10 biggest wallets hold ${top10Share.toFixed(1)}% of all tokens — ownership is spread out.`
        : hPts === 1
          ? `The 10 biggest wallets hold ${top10Share.toFixed(1)}% of all tokens — a few wallets hold a big chunk.`
          : `The 10 biggest wallets hold ${top10Share.toFixed(1)}% of all tokens — a few wallets could crash the price by selling.`,
      detail: 'Source: Solana blockchain (largest token accounts)',
    });
  }

  // 7. Buy vs sell pressure (top pool, last 24h)
  if (!topPool || !topPool.transactions || !topPool.transactions.h24) {
    checks.push({ title: 'Buying or selling?', status: 'unknown', points: 0, text: 'Trading data could not be loaded right now — this check was skipped.', detail: '' });
  } else {
    const tx = topPool.transactions.h24;
    const buys = tx.buys || 0, sells = tx.sells || 0;
    const sellHeavy = sells > buys;
    checks.push({
      title: 'Buying or selling?', status: sellHeavy ? 'warn' : 'ok', points: sellHeavy ? 1 : 0,
      text: sellHeavy
        ? `In the last 24 hours there were ${fmtInt(buys)} buys and ${fmtInt(sells)} sells — more people sold than bought.`
        : `In the last 24 hours there were ${fmtInt(buys)} buys and ${fmtInt(sells)} sells — more people bought than sold.`,
      detail: `${fmtInt(tx.buyers || 0)} buyers vs ${fmtInt(tx.sellers || 0)} sellers in the top pool`,
    });
  }

  return checks;
}

/* ---------- rendering ---------- */
function sectionCard(c) {
  const dot = { ok: '●', warn: '●', bad: '●', unknown: '○' }[c.status];
  const label = { ok: 'OK', warn: 'Watch out', bad: 'Warning', unknown: 'Not loaded' }[c.status];
  return `<article class="section ${c.status}">
    <div class="section-head"><span class="dot" aria-hidden="true">${dot}</span><h3>${c.title}</h3><span class="pill">${label}</span></div>
    <p>${c.text}</p>
    ${c.detail ? `<p class="detail">${c.detail}</p>` : ''}
  </article>`;
}

function showStatus(msg) {
  statusEl.hidden = false;
  statusEl.textContent = msg;
  resultEl.hidden = true;
}
function showError(msg) {
  statusEl.hidden = false;
  statusEl.className = 'status error';
  statusEl.textContent = msg;
  resultEl.hidden = true;
}

async function runCheck() {
  const mint = mintInput.value.trim();
  inputError.hidden = true;
  statusEl.className = 'status';
  if (!isValidMint(mint)) {
    inputError.textContent = 'That does not look like a Solana token address — it should be 32–44 letters and numbers (no 0, O, I or l).';
    inputError.hidden = false;
    return;
  }
  checkBtn.disabled = true;
  checkBtn.textContent = 'Checking…';
  showStatus('Checking live data…');
  try {
    const d = await checkToken(mint);
    d.tokenAddress = mint;
    const checks = buildSections(d);
    const verdict = scoreVerdict(checks);

    $('verdictCard').className = 'verdict ' + verdict.level;
    $('verdictTitle').textContent = verdict.title;
    $('verdictSummary').textContent = verdict.summary;
    $('tokenName').textContent = d.token.name || 'Unknown token';
    $('tokenSymbol').textContent = d.token.symbol ? '(' + d.token.symbol + ')' : '';
    $('sections').innerHTML = checks.map(sectionCard).join('');

    // Recent trades line, if available
    if (d.recentTrades && d.recentTrades.length) {
      const rows = d.recentTrades.map((tr) => {
        const a = tr.attributes;
        return `<li><span class="trade-${a.kind}">${a.kind === 'buy' ? 'Bought' : 'Sold'}</span> ${fmtUsd(parseFloat(a.volume_in_usd))} · ${timeAgo(a.block_timestamp)}</li>`;
      }).join('');
      $('sections').insertAdjacentHTML('beforeend',
        `<article class="section ok"><div class="section-head"><span class="dot">●</span><h3>Latest trades</h3></div><ul class="trades">${rows}</ul><p class="detail">From the biggest pool · Data by CoinGecko</p></article>`);
    }

    $('solscanLink').href = SOLSCAN_TOKEN + mint;
    $('sourceNote').textContent = (d.fallbackNote || '') +
      `Live data from ${d.sourceLabel} · Solana onchain data from the Solana network · Checked just now (${new Date().toLocaleTimeString()}). Data by CoinGecko.`;
    statusEl.hidden = true;
    resultEl.hidden = false;
  } catch (e) {
    if (e.message === 'NOT_FOUND') showError('No token found at that address. Double-check the address and try again.');
    else if (e.message === 'KEY_ERROR') showError('The CoinGecko API key was rejected. Check the key, or clear it to use the keyless feed.');
    else if (e.message === 'RATE_LIMIT') showError('The data provider is busy (rate limit). Wait a minute and try again — no made-up numbers are shown.');
    else if (e.message === 'SOURCE_BUSY') showError('The data provider is busy right now — please try again in a minute. Nothing was made up, and the token was not judged.');
    else showError('Could not reach the data providers. Check your connection and try again.');
  } finally {
    checkBtn.disabled = false;
    checkBtn.textContent = 'Check';
  }
}

checkBtn.addEventListener('click', runCheck);
mintInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') runCheck(); });
document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => { mintInput.value = chip.dataset.mint; runCheck(); });
});

/* API key UI */
const apiKeyInput = $('apiKeyInput');
const keyPlan = $('keyPlan');
const keyStatus = $('keyStatus');
(function initKeyUI() {
  const { key, plan } = loadKey();
  apiKeyInput.value = key;
  keyPlan.value = plan;
  keyStatus.textContent = key ? 'A key is saved in this browser.' : 'No key saved — the app uses the keyless feed.';
})();
$('saveKeyBtn').addEventListener('click', () => {
  const key = apiKeyInput.value.trim();
  saveKey(key, keyPlan.value);
  keyStatus.textContent = key ? 'Key saved in this browser only.' : 'No key saved — the app uses the keyless feed.';
});
$('clearKeyBtn').addEventListener('click', () => {
  apiKeyInput.value = '';
  saveKey('', 'demo');
  keyPlan.value = 'demo';
  keyStatus.textContent = 'Key cleared — the app uses the keyless feed.';
});
