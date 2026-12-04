/* ============================================================
 * BillLens — PSP002 Studio 8 / Group 16 prototype
 *
 * Division of labour (this is the point we explain in class):
 *   AI (DeepSeek API) does the semantic judgement: guess the amount unit,
 *   map custom category ids / comments onto 10 fixed categories, write advice.
 *   The program does the mechanical work: replay the event log, convert units,
 *   add up, draw, compute the overrun, and check every number AI gives.
 *   No amount or percentage from the model is ever shown as-is.
 * ============================================================ */
(function () {
  'use strict';

  /* ================= constants ================= */

  const API_URL = 'https://api.deepseek.com/chat/completions';

  const CATS = [
    { key: 'food',      name: 'Food',            short: 'Food',      color: '#e4572e' },
    { key: 'drinks',    name: 'Drinks & snacks', short: 'Drinks',    color: '#f2a900' },
    { key: 'transport', name: 'Transport',       short: 'Transport', color: '#4c86c6' },
    { key: 'daily',     name: 'Daily goods',     short: 'Daily',     color: '#6b8e23' },
    { key: 'housing',   name: 'Housing & bills', short: 'Housing',   color: '#8e6cb0' },
    { key: 'study',     name: 'Study & work',    short: 'Study',     color: '#7f8c8d' },
    { key: 'fun',       name: 'Fun & social',    short: 'Fun',       color: '#c0392b' },
    { key: 'shop',      name: 'Shopping',        short: 'Shopping',  color: '#2c9ea6' },
    { key: 'health',    name: 'Health',          short: 'Health',    color: '#a8724a' },
    { key: 'other',     name: 'Other',           short: 'Other',     color: '#9aa6b2' },
  ];
  const CAT = Object.fromEntries(CATS.map(c => [c.key, c]));

  /* Fallback rules: used when there is no API key or the call fails.
     This is NOT AI output and the interface says so. */
  const FALLBACK = {
    launch: 'food', dinner: 'food', breakfast: 'food',
    snack: 'drinks', '89705D72-AACB-4E7D-8761-E69B7A4C7244': 'drinks',
    cleaning: 'daily', household: 'daily', 'other-expenses': 'daily',
    taxi: 'transport', '6CFDE105-8629-4141-8A5B-8A098E770AA0': 'transport',
    subway: 'transport', 'C91E9670-55D7-4523-87F6-CA33D0E475A9': 'transport',
    electricity: 'housing', travel: 'housing',
    office: 'study',
    entertainment: 'fun',
    shopping: 'shop', electronics: 'shop', gifts: 'shop',
    '4DF1F587-4EBF-42A3-BAF8-01DD36E5409E': 'shop',
    charity: 'other', refund: 'other',
  };

  /* Fallback advice copy, pre-written per category; only amounts and shares are injected. */
  const PRESET = {
    food:      { title: 'Swap two meals a day for the canteen', how: 'Replace delivery with an 8–15 yuan canteen set; start with the place you order from most.', cut: 12, diff: 'Easy' },
    drinks:    { title: 'Drinks allowance: 3 cups a week', how: 'Cap milk tea and iced tea at 3 a week; otherwise use the dorm kettle or a refillable bottle.', cut: 30, diff: 'Easy' },
    transport: { title: 'Walk or ride, keep taxis for when you are late', how: 'Under 1.5 km, walk or cycle; check the bus before ordering a car.', cut: 15, diff: 'Easy' },
    daily:     { title: 'Buy household goods in one trip', how: 'Tissue, detergent and so on: one supermarket or online order instead of convenience-store top-ups.', cut: 8, diff: 'Easy' },
    housing:   { title: 'Audit utilities and phone plans', how: 'Look for monthly add-ons you no longer use and keep only the ones you actually use.', cut: 5, diff: 'Easy' },
    study:     { title: 'Subscribe per project, not per month', how: 'Start AI tools and cloud storage when a project starts, cancel when it ships; never run two of the same.', cut: 10, diff: 'Easy' },
    fun:       { title: 'Fun cap: 200 yuan a month', how: 'Game passes, memberships and nights out all come out of this; over it, wait until next week.', cut: 20, diff: 'Medium' },
    shop:      { title: 'Hold big purchases for 48 hours', how: 'Anything above 100 yuan goes on a list; decide two days later and half of it drops off.', cut: 25, diff: 'Medium' },
    health:    { title: 'Keep basics at hand, do not sit on minor illness', how: 'Use the campus clinic first; a small stock of common medicine avoids late-night pharmacy runs.', cut: 5, diff: 'Easy' },
    other:     { title: 'Read every "Other" line before cutting', how: 'Go through this bucket item by item; move what belongs elsewhere, cut only what repeats.', cut: 5, diff: 'Easy' },
  };

  const DEFAULT_AVOID = [
    'Payday or campus loans to plug the gap',
    'Instalments on things you do not need',
    'Letting someone pay or front for you',
    'Borrowing from classmates to cover it',
  ];

  const DIFFS = ['Easy', 'Medium', 'Hard'];

  /* ================= state ================= */

  const S = {
    rawText: '', fileName: '',
    parsed: null,          // { txns, updates, deletes, ops, schema }
    unit: null,            // { perYuan, why, source }
    months: [],            // ['2026-10', '2026-09']
    month: null,
    agg: null,
    cls: null,
    advice: null,
    adviceForKey: null,
    aiOk: false,
    budget: 3500,
    apiKey: '', model: 'deepseek-chat', remember: true, sendComments: true,
  };

  /* ================= helpers ================= */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad = n => String(n).padStart(2, '0');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  function money(n) {
    if (!isFinite(n)) n = 0;
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  const yuan = n => '¥' + money(n);
  const yuanShort = n => (Math.abs(n) >= 10000 ? '¥' + (n / 1000).toFixed(1) + 'k' : yuan(n));
  const pct = n => (n * 100).toFixed(1) + '%';
  const yuan0 = n => '¥' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function monthLabel(key) {
    const [y, mo] = key.split('-').map(Number);
    return MONTHS[mo - 1] + ' ' + y;
  }
  function monthShort(key) {
    const [y, mo] = key.split('-').map(Number);
    return MONTHS_SHORT[mo - 1] + ' ' + y;
  }

  function median(a) {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;

  function toast(msg, isErr) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (isErr ? ' err' : '');
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.classList.remove('show'); }, isErr ? 6000 : 3600);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  /* ================= ① parse the ledger ================= */

  function parseLedger(text) {
    let data;
    try { data = JSON.parse(text); }
    catch (e) { throw new Error('Not valid JSON: ' + e.message); }

    if (!Array.isArray(data)) {
      const cand = data && (data.data || data.transactions || data.records || data.list || data.items);
      if (Array.isArray(cand)) data = cand;
      else throw new Error('The top level is neither an array nor an object with a data / transactions array');
    }
    if (!data.length) throw new Error('The file contains no records');

    const isEventLog = data.some(x => x && typeof x === 'object' && 'type' in x && 'value' in x);
    let txns, updates = 0, deletes = 0, ops = data.length, schema;

    if (isEventLog) {
      const byId = new Map();
      for (const op of data) {
        const t = String(op.type || '').toLowerCase();
        if (t === 'delete') {
          const id = typeof op.value === 'string' ? op.value : (op.value && op.value.id);
          byId.delete(id);
          deletes++;
        } else if (op.value && typeof op.value === 'object') {
          byId.set(op.value.id, op.value);
          updates++;
        }
      }
      txns = [...byId.values()];
      schema = 'event-log';
    } else {
      txns = data.slice();
      schema = 'plain-array';
    }

    const norm = [];
    for (const t of txns) {
      if (!t || typeof t !== 'object') continue;
      const rawAmt = Number(t.amount != null ? t.amount : t.value);
      if (!isFinite(rawAmt)) continue;
      let ts = t.time != null ? t.time : (t.timestamp != null ? t.timestamp : t.date);
      if (typeof ts === 'string') ts = Date.parse(ts);
      if (typeof ts === 'number' && ts < 1e11) ts *= 1000; // seconds → ms
      if (!isFinite(ts)) continue;
      const type = String(t.type || 'expense').toLowerCase() === 'income' ? 'income' : 'expense';
      norm.push({
        id: t.id,
        ts,
        amountRaw: rawAmt,
        type,
        categoryId: String(t.categoryId || t.category || 'unknown'),
        comment: String(t.comment || t.note || t.remark || '').trim(),
        accountId: t.accountId,
      });
    }
    if (!norm.length) throw new Error('No usable transactions after replay (check the time / amount / type fields)');

    return { txns: norm, updates, deletes, ops, schema };
  }

  /* Unit detection: the stored amount may be in 1/100, 1/1000 or 1/10000 yuan.
     Score every candidate against the median single transaction and the monthly total. */
  function detectUnit(txns) {
    const CANDS = [1, 10, 100, 1000, 10000, 100000, 1000000];
    const exp = txns.filter(t => t.type === 'expense').map(t => t.amountRaw);
    if (!exp.length) return { perYuan: 1, why: 'no expense records, treated 1 stored unit as 1 yuan', source: 'program' };

    const byMonth = new Map();
    for (const t of txns) {
      if (t.type !== 'expense') continue;
      const k = monthKey(t.ts);
      byMonth.set(k, (byMonth.get(k) || 0) + t.amountRaw);
    }
    const monthly = [...byMonth.values()];
    const incomes = txns.filter(t => t.type === 'income').map(t => t.amountRaw);
    const maxIncome = incomes.length ? Math.max(...incomes) : 0;

    let best = null;
    for (const p of CANDS) {
      const perTx = exp.map(a => a / p);
      const med = median(perTx);
      const avgMonth = mean(monthly.map(t => t / p));
      let score = 0;
      const why = [];

      if (med >= 4 && med <= 80) { score += 3; why.push('median transaction ' + med.toFixed(1) + ' yuan, fits student spending'); }
      else if (med >= 1 && med < 4) { why.push('median transaction only ' + med.toFixed(2) + ' yuan, too low'); }
      else if (med > 80 && med <= 300) { why.push('median transaction ' + med.toFixed(0) + ' yuan, too high'); }
      else { score -= 3; why.push('median transaction ' + med.toFixed(0) + ' yuan, not a single purchase'); }

      if (avgMonth >= 500 && avgMonth <= 8000) { score += 2; }
      else if (avgMonth >= 300 && avgMonth <= 20000) { score += 0; }
      else { score -= 2; }

      if (maxIncome) {
        const inc = maxIncome / p;
        if (inc >= 800 && inc <= 8000) { score += 2; why.push('largest income ' + inc.toFixed(0) + ' yuan, looks like a monthly allowance'); }
        else if (inc >= 300 && inc <= 20000) { score += 0; }
        else { score -= 2; }
      }

      if (!best || score > best.score || (score === best.score && p > best.p)) {
        best = { perYuan: p, score, why };
      }
    }
    return {
      perYuan: best.perYuan,
      why: best.why.join('; ') || 'picked because the totals land in a plausible range',
      source: 'program',
    };
  }

  const monthKey = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };

  function dateLabel(ts) {
    const d = new Date(ts);
    return (d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /* ================= ② aggregate ================= */

  function classOf(categoryId) {
    if (S.cls && S.cls.map[categoryId]) return S.cls.map[categoryId];
    const k = FALLBACK[categoryId];
    return k ? { key: k, confidence: null } : { key: 'other', confidence: null };
  }

  function buildAgg() {
    const months = [...new Set(S.parsed.txns.map(t => monthKey(t.ts)))].sort().reverse();
    S.months = months;
    const agg = {};
    for (const m of months) {
      agg[m] = {
        key: m, expense: 0, income: 0, count: 0, incCount: 0,
        byCat: {}, txns: [],
      };
      for (const c of CATS) agg[m].byCat[c.key] = { key: c.key, sum: 0, n: 0 };
    }
    for (const t of S.parsed.txns) {
      const m = monthKey(t.ts), a = agg[m];
      const cny = t.amountRaw / S.unit.perYuan;
      if (t.type === 'income') { a.income += cny; a.incCount++; }
      else {
        a.expense += cny; a.count++;
        const cl = classOf(t.categoryId);
        a.byCat[cl.key].sum += cny;
        a.byCat[cl.key].n++;
        t._cat = cl.key;
        t._cny = cny;
      }
      t._month = m;
      a.txns.push(t);
    }
    for (const m of months) agg[m].txns.sort((x, y) => y.ts - x.ts);
    S.agg = agg;
    return agg;
  }

  function monthInfo(key) {
    const [y, mo] = key.split('-').map(Number);
    const days = new Date(y, mo, 0).getDate();
    const now = new Date();
    let elapsed = days;
    if (now.getFullYear() === y && now.getMonth() + 1 === mo) elapsed = now.getDate();
    else if (now < new Date(y, mo - 1, 1)) elapsed = 0;
    return { y, mo, days, elapsed };
  }

  function prevMonthKey(key) {
    const [y, mo] = key.split('-').map(Number);
    const d = new Date(y, mo - 2, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }

  /* ================= DeepSeek call ================= */

  async function callDeepseek({ messages, temperature, maxTokens }) {
    if (!S.apiKey) throw new Error('No API key yet');
    const t0 = performance.now();
    let res;
    try {
      res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.apiKey },
        body: JSON.stringify({
          model: S.model,
          messages,
          temperature,
          max_tokens: maxTokens,
          response_format: { type: 'json_object' },
          stream: false,
        }),
      });
    } catch (e) {
      throw new Error('Cannot reach api.deepseek.com (' + e.message + '); check the network or proxy');
    }
    const text = await res.text();
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) {
      let detail = text.slice(0, 300);
      try { const j = JSON.parse(text); detail = (j.error && j.error.message) || detail; } catch (_) {}
      throw new Error('API ' + res.status + ': ' + detail);
    }
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('The API did not return JSON'); }
    const content = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
    return { data, content, usage: data.usage || {}, ms };
  }

  function jsonFromContent(content) {
    let s = String(content || '').trim();
    s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const i = s.indexOf('{'), j = s.lastIndexOf('}');
    if (i >= 0 && j > i) s = s.slice(i, j + 1);
    return JSON.parse(s);
  }

  /* ---------- step one: classify ---------- */

  function classifyPayload(txns) {
    const groups = new Map();
    for (const t of txns) {
      if (t.type !== 'expense') continue;
      let g = groups.get(t.categoryId);
      if (!g) { g = { id: t.categoryId, n: 0, sum: 0, min: Infinity, max: -Infinity, comments: [] }; groups.set(t.categoryId, g); }
      g.n++; g.sum += t.amountRaw; g.min = Math.min(g.min, t.amountRaw); g.max = Math.max(g.max, t.amountRaw);
      if (S.sendComments && t.comment && g.comments.indexOf(t.comment) < 0 && g.comments.length < 5) {
        g.comments.push(t.comment.slice(0, 20));
      }
    }
    const expN = txns.filter(t => t.type === 'expense').length;
    const incN = txns.filter(t => t.type === 'income').length;
    const times = txns.map(t => t.ts).sort((a, b) => a - b);
    const d0 = new Date(times[0]), d1 = new Date(times[times.length - 1]);
    const fmtD = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

    const lines = [...groups.values()].sort((a, b) => b.sum - a.sum).map(g => {
      const m = g.n ? Math.round(g.sum / g.n) : 0;
      return `[categoryId=${g.id}] n=${g.n} mean=${m} min=${g.min} max=${g.max}` +
        (g.comments.length ? ' comments: ' + g.comments.join(' / ') : ' comments: none');
    });

    const maxIncome = Math.max(0, ...txns.filter(t => t.type === 'income').map(t => t.amountRaw));

    const sys = 'You are a ledger data cleaning assistant. You output JSON only — no prose, no markdown code fences.';
    const user = [
      'This is a ledger exported from my budgeting app. Work out the amount unit, then map my custom category ids onto fixed categories.',
      '',
      `Overview: ${txns.length} live transactions, ${expN} expenses and ${incN} incomes, dated ${fmtD(d0)} → ${fmtD(d1)}.`,
      S.parsed.schema === 'event-log'
        ? `The raw file is an event log (update / delete upserted by id). I already replayed it: ${S.parsed.ops} operations, ${S.parsed.deletes} of them deletes.`
        : 'The raw file is a plain transaction array.',
      '',
      'Amounts are stored as integers with an unknown unit. Below, each group shows raw values: n=count, mean, min, max.',
      ...lines,
      '',
      `Income raw values: ${incN} transactions, largest ${maxIncome}.`,
      '',
      'Sanity anchors: one canteen meal on a Chinese campus costs 8–25 yuan; one drink 5–15 yuan; a student allowance is 1000–5000 yuan a month.',
      'If your unit makes those numbers implausible, the unit is wrong — recompute.',
      '',
      'Allowed category keys (this is the complete list):',
      'food / drinks / transport / daily / housing / study / fun / shop / health / other',
      '',
      'Output JSON with exactly these fields:',
      '{',
      '  "amount_unit_per_yuan": 10000,          // how many stored units equal 1 yuan',
      '  "unit_check": "recompute with two or three groups and show the arithmetic",',
      '  "schema": "event-log or plain-array",',
      '  "categories": [{"source_id": "original categoryId", "key": "fixed category key", "confidence": 0.0-1.0, "reason": "one short clause"}],',
      '  "unknown": ["source_id you cannot place"],',
      '  "observations": ["2-4 observations about this ledger, one sentence each"]',
      '}',
      '',
      'Rules:',
      '1. categories must cover every categoryId listed above — none may be missing.',
      '2. confidence must reflect real certainty; put doubtful ids in unknown instead of guessing.',
      '3. reason is English, at most 10 words, citing the amount pattern or a comment word.',
      '4. observations and unit_check are English.',
    ].join('\n');

    return {
      messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
      meta: { groups: groups.size, expN, incN },
    };
  }

  async function runClassify() {
    const { messages, meta } = classifyPayload(S.parsed.txns);
    const r = await callDeepseek({ messages, temperature: 0.1, maxTokens: 1500 });
    let obj;
    try { obj = jsonFromContent(r.content); }
    catch (e) { throw new Error('The classification result is not valid JSON'); }

    const map = {};
    (obj.categories || []).forEach(c => {
      if (!c || !c.source_id) return;
      const key = CAT[c.key] ? c.key : 'other';
      map[String(c.source_id)] = {
        key,
        confidence: typeof c.confidence === 'number' ? clamp(c.confidence, 0, 1) : null,
        reason: c.reason || '',
      };
    });
    const unknown = Array.isArray(obj.unknown) ? obj.unknown.map(String) : [];
    for (const u of unknown) if (!map[u]) map[u] = { key: 'other', confidence: null, reason: 'AI could not place it' };

    const aiUnit = Number(obj.amount_unit_per_yuan);
    return {
      map, unknown,
      observations: Array.isArray(obj.observations) ? obj.observations.map(String) : [],
      aiUnit: isFinite(aiUnit) && aiUnit > 0 ? aiUnit : null,
      unitCheck: obj.unit_check || '',
      meta,
      model: S.model,
      usage: r.usage,
      ms: r.ms,
      raw: r.content,
      payload: messages[1].content,
    };
  }

  /* ---------- step two: advice ---------- */

  function adviceFacts() {
    const m = S.month, a = S.agg[m], info = monthInfo(m);
    const prevK = prevMonthKey(m), prev = S.agg[prevK] || null;
    const spent = a.expense, budget = S.budget;
    const over = spent - budget;
    const rows = CATS
      .map(c => ({ c, now: a.byCat[c.key].sum, prev: prev ? prev.byCat[c.key].sum : 0, n: a.byCat[c.key].n }))
      .filter(r => r.now > 0)
      .sort((x, y) => y.now - x.now);
    return { m, info, a, prevK, prev, spent, budget, over, rows };
  }

  function advicePayload() {
    const f = adviceFacts();
    const overPct = f.budget > 0 ? f.over / f.budget : 0;
    const prevSpent = f.prev ? f.prev.expense : 0;
    const momPct = prevSpent > 0 ? (f.spent - prevSpent) / prevSpent : null;

    const catLines = f.rows.map(r => {
      const delta = r.prev > 0 ? ((r.now - r.prev) / r.prev) : null;
      return `${r.c.name} (${r.c.key}): this month ${r.now.toFixed(1)} yuan / last month ${r.prev.toFixed(1)} yuan` +
        (delta != null ? ` (${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(0)}%)` : ' (nothing last month)') +
        `, ${r.n} transactions`;
    });

    const sys = 'You are an adviser who diagnoses a university student\'s monthly spending. You output JSON only — no prose, no markdown fences.';
    const user = [
      'Here is one month of a university student\'s spending, summarised. Run an over-budget diagnosis.',
      '',
      `Month: ${monthLabel(f.m)} (${f.info.elapsed} of ${f.info.days} days elapsed)`,
      `Total spent: ${f.spent.toFixed(1)} yuan`,
      `Income (allowance received): ${f.a.income.toFixed(0)} yuan`,
      `Monthly budget: ${f.budget} yuan → ${f.over > 0 ? 'over by ' + f.over.toFixed(1) + ' yuan (' + (overPct * 100).toFixed(1) + '%)' : 'under by ' + (-f.over).toFixed(1) + ' yuan'}`,
      `Previous month (${f.prevK}) spent: ${prevSpent.toFixed(1)} yuan` + (momPct != null ? `, month on month ${momPct >= 0 ? '+' : ''}${(momPct * 100).toFixed(1)}%` : ''),
      '',
      'Categories (this month / last month):',
      ...catLines,
      '',
      'User profile: undergraduate living on campus, parents send an allowance monthly, spends mostly on meals, drinks, ride-hailing and daily goods; no income of their own, no credit card.',
      '',
      'The decision rules built into our product — follow them, do not invent your own:',
      '1. Identify the pressure point: the biggest category, or the fastest-rising one; pick whichever deserves action more.',
      '2. Touch only 1–3 categories, cut each by 5%–30%, ordered by "fast effect, low pain".',
      '3. Give a weekly cap derived from the monthly budget spread over the week.',
      '4. Name the forbidden routes: payday loans, instalments on non-essentials, having someone else pay.',
      '5. Set a month-end checkpoint: one right after the allowance lands, one before month end.',
      '',
      'Output JSON with exactly these fields:',
      '{',
      '  "pressure_point": {"key": "category key", "why": "why this one and not another, one or two sentences, cite concrete numbers"},',
      '  "gap_note": "one sentence on how to close the remaining gap",',
      '  "actions": [',
      '    {"key": "category key", "title": "imperative title, max 8 words", "how": "one concrete step, max 25 words",',
      '     "cut_pct": 15, "difficulty": "Easy|Medium|Hard"}',
      '  ],',
      '  "weekly_cap": {"key": "category key or all", "amount": 800, "rule": "one sentence on where the number comes from"},',
      '  "avoid": ["things not to do, 3-4 items, max 8 words each"],',
      '  "next_check": "one sentence on the month-end checkpoint"',
      '}',
      '',
      'Rules:',
      '1. Give 2–3 actions; each must point at a category listed above; cut_pct is an integer percentage.',
      '2. No platitudes ("spend wisely", "budget better"). Each "how" must be doable the same day.',
      '3. Amounts in yuan (the currency), never in stored units.',
      '4. Reason only from the numbers given; do not invent spending that is not there.',
      '5. All text fields are English.',
    ].join('\n');

    return {
      messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
      facts: f,
    };
  }

  async function runAdvice() {
    const { messages, facts } = advicePayload();
    const r = await callDeepseek({ messages, temperature: 0.4, maxTokens: 1300 });
    let obj;
    try { obj = jsonFromContent(r.content); }
    catch (e) { throw new Error('The advice is not valid JSON'); }

    const ppKey = obj.pressure_point && CAT[obj.pressure_point.key] ? obj.pressure_point.key : null;
    const actions = (Array.isArray(obj.actions) ? obj.actions : [])
      .filter(x => x && (CAT[x.key] || !x.key))
      .slice(0, 3)
      .map(x => {
        const d = String(x.difficulty || '').trim();
        const diff = DIFFS.find(v => v.toLowerCase() === d.toLowerCase()) || 'Medium';
        return {
          key: CAT[x.key] ? x.key : null,
          title: String(x.title || '').slice(0, 80),
          how: String(x.how || '').slice(0, 200),
          cut: clamp(Number(x.cut_pct) || 0, 0, 60),
          diff,
        };
      });

    const wc = obj.weekly_cap || {};
    return {
      month: S.month,
      pressure: { key: ppKey, why: String((obj.pressure_point && obj.pressure_point.why) || '') },
      gap: String(obj.gap_note || ''),
      actions,
      weekly: {
        key: CAT[wc.key] ? wc.key : 'all',
        amount: Number(wc.amount) || null,
        rule: String(wc.rule || ''),
      },
      avoid: Array.isArray(obj.avoid) && obj.avoid.length ? obj.avoid.map(String).slice(0, 5) : DEFAULT_AVOID,
      nextCheck: String(obj.next_check || ''),
      usage: r.usage, ms: r.ms, raw: r.content, ai: true,
    };
  }

  /* fallback: the whole flow still works without an API key */
  function fallbackClassify() {
    const map = {};
    for (const t of S.parsed.txns) {
      if (t.type !== 'expense') continue;
      if (!map[t.categoryId]) map[t.categoryId] = { key: FALLBACK[t.categoryId] || 'other', confidence: null, reason: 'rule table' };
    }
    return { map, unknown: [], observations: ['AI not called: categories come from the local rule table.'], aiUnit: null, unitCheck: '', model: 'local', usage: {}, ms: 0, raw: '', payload: '', meta: {}, fallback: true };
  }

  function fallbackAdvice() {
    const f = adviceFacts();
    const rows = f.rows.filter(r => r.now > 0);
    const top = rows[0];
    let pressure = top, why = '';
    if (top) {
      let rise = null;
      rows.forEach(r => {
        if (r.prev > 0) { const d = (r.now - r.prev) / r.prev; if (!rise || d > rise.d) rise = { r, d }; }
        else if (r.now >= 50) { const d = Infinity; if (!rise || d > rise.d) rise = { r, d }; }
      });
      if (rise && rise.d !== Infinity && rise.d > 0.3 && rise.r.now >= f.spent * 0.08) {
        pressure = rise.r;
        why = `${pressure.c.name} is the fastest riser this month: ${pressure.now.toFixed(0)} yuan, up ${(rise.d * 100).toFixed(0)}% on last month.`;
      } else {
        why = `${top.c.name} is the largest category this month (${top.now.toFixed(0)} yuan, ${(top.now / f.spent * 100).toFixed(0)}% of spending).`;
      }
    }
    const acts = rows.slice(0, 3).map(r => {
      const p = PRESET[r.c.key] || PRESET.other;
      return { key: r.c.key, title: p.title, how: p.how, cut: p.cut, diff: p.diff };
    });
    const weekly = Math.round(f.budget / 4.33 / 5) * 5;
    return {
      month: S.month,
      pressure: { key: pressure ? pressure.c.key : null, why },
      gap: f.over > 0
        ? `This month is already ${f.over.toFixed(0)} yuan over; spend the remaining ${Math.max(0, f.info.days - f.info.elapsed)} days inside the weekly cap, and do not borrow to close the gap.`
        : `There is ${(-f.over).toFixed(0)} yuan left this month; carry it into next month.`,
      actions: acts,
      weekly: { key: 'all', amount: weekly, rule: `monthly budget ${f.budget} yuan ÷ 4.33 weeks ≈ ${weekly} yuan a week` },
      avoid: DEFAULT_AVOID,
      nextCheck: 'Reconcile at month end: did the weekly cap hold, and did the pressure category come down? Move a fixed amount aside the day the allowance lands.',
      usage: {}, ms: 0, raw: '', ai: false,
    };
  }

  /* ================= render: step 1 ================= */

  function setFileInfo(name, parsed) {
    const el = $('#fileInfo');
    const amt = parsed.txns.filter(t => t.type === 'expense').length;
    el.innerHTML = `
      <span class="fi-check">✓</span>
      <div>
        <div class="fi-name">${esc(name)}</div>
        <div class="fi-meta">${parsed.ops} operations${parsed.schema === 'event-log' ? ` (update ${parsed.updates} / delete ${parsed.deletes})` : ''} → ${parsed.txns.length} live transactions, ${amt} of them expenses</div>
      </div>`;
    el.hidden = false;
  }

  function renderTimeline(items) {
    const ol = $('#timeline');
    ol.hidden = false;
    ol.innerHTML = items.map(it => `
      <li class="${it.state || ''}">
        <span class="tl-label">${esc(it.label)}</span>
        ${it.note ? `<span class="tl-note">${esc(it.note)}</span>` : ''}
      </li>`).join('');
    const last = ol.lastElementChild;
    if (last) last.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  /* ================= render: step 2 ================= */

  function renderSummary() {
    const m = S.month, a = S.agg[m], info = monthInfo(m);
    $('#sumTitle').textContent = `Where the money went in ${monthLabel(m)}`;

    $('#monthTabs').innerHTML = S.months.map(k =>
      `<button class="month-tab${k === m ? ' active' : ''}" data-month="${k}" type="button">${monthShort(k)}</button>`
    ).join('');

    const prevK = prevMonthKey(m), prev = S.agg[prevK];
    const over = a.expense - S.budget;
    const mom = prev && prev.expense > 0 ? (a.expense - prev.expense) / prev.expense : null;
    const daily = info.elapsed > 0 ? a.expense / info.elapsed : 0;
    const rank = CATS.map(c => ({ c, sum: a.byCat[c.key].sum, n: a.byCat[c.key].n }))
      .filter(r => r.sum > 0).sort((x, y) => y.sum - x.sum);
    const top = rank[0];

    $('#kpis').innerHTML = `
      <div class="kpi ${over > 0 ? 'warn' : 'good'}">
        <div class="k-label">Total spent</div>
        <div class="k-value">${yuan(a.expense)}</div>
        <div class="k-sub">${a.count} transactions · ${yuan(daily)} a day</div>
      </div>
      <div class="kpi">
        <div class="k-label">Income received</div>
        <div class="k-value">${yuan(a.income)}</div>
        <div class="k-sub">${a.incCount} transactions${a.income > 0 && a.expense > a.income ? ' · spending exceeds income' : ''}</div>
      </div>
      <div class="kpi ${over > 0 ? 'warn' : ''}">
        <div class="k-label">Against a ${yuan0(S.budget)} budget</div>
        <div class="k-value">${over > 0 ? '+' : '−'}${yuan(Math.abs(over))}</div>
        <div class="k-sub">
          <span class="chip ${over > 0 ? 'up' : 'down'}">${over > 0 ? 'over' : 'under'} ${pct(Math.abs(over) / Math.max(1, S.budget))}</span>
          ${mom != null ? ` <span class="chip ${mom > 0.02 ? 'up' : mom < -0.02 ? 'down' : 'flat'}">MoM ${mom >= 0 ? '+' : ''}${(mom * 100).toFixed(0)}%</span>` : ''}
        </div>
      </div>
      <div class="kpi">
        <div class="k-label">Largest category</div>
        <div class="k-value" style="font-size:23px">${top ? esc(top.c.name) : '—'}</div>
        <div class="k-sub">${top ? `${yuan(top.sum)} · ${(top.sum / Math.max(1, a.expense) * 100).toFixed(0)}% · ${top.n} transactions` : 'no spending this month'}</div>
      </div>`;

    const rows = rank;
    const total = a.expense || 1;
    let acc = 0;
    const stops = rows.map(r => {
      const start = acc / total * 100; acc += r.sum;
      const end = acc / total * 100;
      return `${r.c.color} ${start.toFixed(2)}% ${end.toFixed(2)}%`;
    }).join(', ');
    $('#donut').style.background = rows.length ? `conic-gradient(${stops})` : 'conic-gradient(#e1e5ea 0 100%)';
    $('#donutCenter').innerHTML = `<span class="dc-label">Spent this month</span><span class="dc-value">${yuanShort(a.expense)}</span>`;
    $('#donutNote').textContent = `${rows.length} categories · day ${info.elapsed} of ${info.days}`;

    $('#legend').innerHTML = rows.slice(0, 6).map(r => `
      <div class="legend-row">
        <span class="dot" style="background:${r.c.color}"></span>
        <span class="l-name">${esc(r.c.name)}</span>
        <span class="l-pct">${(r.sum / total * 100).toFixed(0)}%</span>
      </div>`).join('') + (rows.length > 6 ? `<div class="legend-row"><span class="dot" style="background:#dfe4e9"></span><span class="l-name">${rows.length - 6} more</span><span class="l-pct">${(rows.slice(6).reduce((s, r) => s + r.sum, 0) / total * 100).toFixed(0)}%</span></div>` : '');

    if (!prev) {
      $('#compare').innerHTML = `<p class="muted" style="padding:6px 0">No data for ${monthLabel(prevK)} — a comparison starts next month.</p>`;
      $('#compareNote').textContent = '';
    } else {
      const cmp = CATS.map(c => ({
        c, now: a.byCat[c.key].sum, prev: prev.byCat[c.key].sum,
      })).filter(r => r.now > 0 || r.prev > 0).sort((x, y) => Math.max(y.now, y.prev) - Math.max(x.now, x.prev)).slice(0, 5);
      const maxV = Math.max(1, ...cmp.map(r => Math.max(r.now, r.prev)));
      $('#compareNote').textContent = `grey = ${monthShort(prevK)} · black = this month`;
      $('#compare').innerHTML = cmp.map(r => {
        const d = r.prev > 0 ? (r.now - r.prev) / r.prev : (r.now > 0 ? 1 : 0);
        return `<div class="cmp-row">
          <span class="c-name">${esc(r.c.short || r.c.name)}</span>
          <span class="cmp-bars">
            <span class="cmp-track"><i class="cmp-fill prev" style="width:${(r.prev / maxV * 100).toFixed(1)}%"></i></span>
            <span class="cmp-track"><i class="cmp-fill now ${d > 0.05 ? 'up' : ''}" style="width:${(r.now / maxV * 100).toFixed(1)}%"></i></span>
          </span>
          <span class="c-delta ${d > 0.05 ? 'up' : ''}">${r.prev > 0 ? (d >= 0 ? '+' : '') + (d * 100).toFixed(0) + '%' : 'new'}</span>
        </div>`;
      }).join('') + `<div class="cmp-legend"><span><i style="background:#cfd6dd"></i>last month</span><span><i style="background:#17202a"></i>this month</span><span><i style="background:#e4572e"></i>up</span></div>`;
    }

    const catRows = CATS.map(c => ({ c, sum: a.byCat[c.key].sum, n: a.byCat[c.key].n }))
      .filter(r => r.sum > 0).sort((x, y) => y.sum - x.sum);
    const maxCat = Math.max(1, ...catRows.map(r => r.sum));
    $('#catList').innerHTML = catRows.map(r => `
      <div class="cat-row">
        <div class="cat-name"><span class="dot" style="background:${r.c.color}"></span><span class="zh">${esc(r.c.name)}</span></div>
        <div class="cat-bar"><i style="width:${(r.sum / maxCat * 100).toFixed(1)}%;background:${r.c.color}"></i></div>
        <div class="cat-amt">${yuan(r.sum)}</div>
        <div class="cat-pct">${(r.sum / total * 100).toFixed(1)}%<span class="cat-meta">${r.n} transactions</span></div>
      </div>`).join('') || '<p class="muted">No expenses this month.</p>';
    $('#catNote').textContent = S.cls && S.cls.fallback
      ? 'Categories from the local rule table — not AI output'
      : (S.cls ? 'Categories judged by AI · amounts recomputed by the program' : '');

    renderTxnTable();
    renderAiLog();
  }

  function renderTxnTable() {
    const exp = S.agg[S.month].txns.filter(t => t.type === 'expense');
    $('#txnCount').textContent = exp.length;
    const rows = exp.slice(0, 300);
    $('#txnTable').innerHTML = `
      <thead><tr><th>Time</th><th>Note</th><th>Filed under</th><th class="num">Amount</th><th class="num">Confidence</th></tr></thead>
      <tbody>${rows.map(t => {
        const cl = classOf(t.categoryId);
        const c = CAT[cl.key];
        const low = cl.confidence != null && cl.confidence < 0.7;
        return `<tr>
          <td class="num" style="text-align:left">${dateLabel(t.ts)}</td>
          <td class="c-comment">${esc(t.comment || '—')}<div class="note-inline">${esc(t.categoryId)}</div></td>
          <td><span class="tagcat"><i style="background:${c.color}"></i>${esc(c.name)}</span></td>
          <td class="num">${yuan(t.amountRaw / S.unit.perYuan)}</td>
          <td class="num ${low ? 'lowconf' : ''}">${cl.confidence != null ? (cl.confidence * 100).toFixed(0) + '%' : '—'}</td>
        </tr>`;
      }).join('')}</tbody>`;
    if (exp.length > 300) {
      $('#txnTable').insertAdjacentHTML('beforeend', `<tfoot><tr><td colspan="5" class="muted">Showing the latest 300 of ${exp.length} transactions</td></tr></tfoot>`);
    }
  }

  function renderAiLog() {
    const el = $('#aiLog');
    if (!S.cls) { el.innerHTML = '<p class="muted">No classification record.</p>'; return; }
    const c = S.cls;
    const agree = c.aiUnit && S.unit.perYuan ? (c.aiUnit === S.unit.perYuan) : null;
    const usage = c.usage || {};
    const lowConf = Object.entries(c.map).filter(([, v]) => v.confidence != null && v.confidence < 0.7);
    el.innerHTML = `
      <div class="log-block">
        <h4>Call details</h4>
        <dl class="kv">
          <dt>Model</dt><dd>${esc(c.model)}${c.fallback ? ' (local rule table, API not called)' : ''}</dd>
          <dt>Latency</dt><dd>${c.ms} ms</dd>
          <dt>Tokens</dt><dd>${usage.total_tokens != null ? `${usage.prompt_tokens} in / ${usage.completion_tokens} out / ${usage.total_tokens} total` : '—'}</dd>
          <dt>Category ids</dt><dd>${Object.keys(c.map).length} mapped${c.unknown.length ? `, ${c.unknown.length} could not be placed` : ''}</dd>
        </dl>
      </div>
      <div class="log-block">
        <h4>Unit check (AI vs program)</h4>
        <p>Program inferred: 1 yuan = <b>${S.unit.perYuan}</b> stored units (${esc(S.unit.why)})</p>
        ${c.aiUnit ? `<p>AI read: 1 yuan = <b>${c.aiUnit}</b> stored units
          <span class="check ${agree ? 'ok' : 'bad'}">${agree ? '✓ agrees' : '✕ disagrees'}</span></p>` : ''}
        ${c.unitCheck ? `<p class="note-inline">AI arithmetic: ${esc(c.unitCheck)}</p>` : ''}
        ${agree === false ? `<p class="note-inline" style="color:var(--red)">When the two disagree, every amount on the page is shown in the program's conversion.</p>` : ''}
      </div>
      ${lowConf.length ? `<div class="log-block"><h4>Low confidence (&lt;70%)</h4><p class="note-inline">These placements are shaky and worth admitting when we present:</p>
        ${lowConf.map(([id, v]) => `<p>· <span class="mono">${esc(id.slice(0, 12))}…</span> → ${esc(CAT[v.key].name)} ${v.confidence != null ? (v.confidence * 100).toFixed(0) + '%' : ''} ${v.reason ? '· ' + esc(v.reason) : ''}</p>`).join('')}</div>` : ''}
      ${c.observations.length ? `<div class="log-block"><h4>What the model noticed</h4>${c.observations.map(o => `<p>· ${esc(o)}</p>`).join('')}</div>` : ''}
      ${c.raw ? `<div class="log-block"><h4>Raw response</h4><pre>${esc(c.raw)}</pre></div>` : ''}
      ${c.payload ? `<div class="log-block"><h4>What was sent (classification step)</h4><pre>${esc(c.payload)}</pre></div>` : ''}`;
  }

  /* ================= render: step 3 ================= */

  function renderAdvice() {
    const f = adviceFacts();
    const adv = S.advice;
    $('#adviceMonth').textContent = monthLabel(S.month);

    const over = f.spent - f.budget, op = f.budget > 0 ? over / f.budget : 0;
    const daysLeft = Math.max(0, f.info.days - f.info.elapsed);
    const ov = $('#overrun');
    ov.className = 'overrun' + (over <= 0 ? ' ok' : '');
    ov.innerHTML = `
      <div class="ov-main">
        ${over > 0
          ? `You spent <b>${yuan(f.spent)}</b> against a ${yuan(f.budget)} budget — <span class="ov-amber">${yuan(over)} over</span>. ${daysLeft > 0 ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} left with no allowance remaining; to land back on budget you would have to spend <b>${yuan(over / daysLeft)}</b> less per day from here.` : 'The month is over; this gap has to come out of next month\'s allowance.'}`
          : `You spent <b>${yuan(f.spent)}</b> against a ${yuan(f.budget)} budget — <b>${yuan(-over)}</b> left. Carry it over, or use it to cover last month's gap.`}
      </div>
      <div class="ov-badge">
        <div class="ov-num">${over > 0 ? '+' : '−'}${pct(Math.abs(op))}</div>
        <div class="ov-lab">vs budget</div>
      </div>`;

    const pKey = adv.pressure.key;
    const pRow = pKey && f.a.byCat[pKey] ? { c: CAT[pKey], sum: f.a.byCat[pKey].sum, n: f.a.byCat[pKey].n } : null;
    $('#pressureBody').innerHTML = pRow ? `
      <div class="p-big"><span class="dot" style="background:${pRow.c.color}"></span>${esc(pRow.c.name)}</div>
      <div class="p-amt">${yuan(pRow.sum)} this month · ${pRow.n} transactions · ${(pRow.sum / Math.max(1, f.spent) * 100).toFixed(0)}% of spending</div>
      <p class="why">${esc(adv.pressure.why || '')}</p>
      <p class="note-inline">${adv.ai ? 'That reasoning was written by the model; the amounts and shares are recomputed by the program from the ledger.' : 'Generated by the rule fallback, no AI call.'}</p>`
      : `<p class="muted">The model did not name a clear pressure point. Rerun, or read the category ranking above.</p>`;

    const wk = adv.weekly;
    const progWeekly = Math.round(f.budget / 4.33);
    const aiWeekly = Number(wk.amount) > 0 ? Number(wk.amount) : 0;
    const diffPct = aiWeekly > 0 && progWeekly > 0 ? Math.abs(aiWeekly - progWeekly) / progWeekly : 0;
    const maxW = Math.max(progWeekly, aiWeekly, 1);
    $('#weeklyBody').innerHTML = `
      <div class="weekly-big">${yuan(progWeekly)}<small> / week</small></div>
      <div class="weekly-rule">Monthly budget ${yuan(f.budget)} ÷ 4.33 weeks — total spending per week must stay under this.</div>
      <div class="wk-cmp">
        <div class="wk-row">
          <span class="wk-lab">Program</span>
          <span class="wk-bar"><i style="width:${(progWeekly / maxW * 100).toFixed(1)}%;background:var(--ink)"></i></span>
          <span class="wk-num">${yuan(progWeekly)}</span>
        </div>
        ${aiWeekly > 0 ? `<div class="wk-row">
          <span class="wk-lab">${adv.ai ? 'AI proposed' : 'Rule estimate'}</span>
          <span class="wk-bar"><i style="width:${(aiWeekly / maxW * 100).toFixed(1)}%;background:var(--accent)"></i></span>
          <span class="wk-num">${yuan(aiWeekly)}</span>
        </div>` : ''}
      </div>
      <p class="note-inline">${esc(wk.rule ? `${adv.ai ? 'The model said' : 'The rule table gave'}: “${String(wk.rule).replace(/[。.\s]+$/, '')}”.` : '')}${
        aiWeekly > 0 && diffPct > 0.08
          ? ` That differs from the program by ${(diffPct * 100).toFixed(0)}%; the program figure of ${yuan(progWeekly)}/week wins.`
          : aiWeekly > 0
            ? ` ${adv.ai ? 'AI' : 'The rule table'} and the program agree (${(diffPct * 100).toFixed(0)}% apart).`
            : ' No weekly figure came back, so the program applied "monthly budget ÷ 4.33 weeks".'
      }</p>`;

    const acts = adv.actions.length ? adv.actions : [];
    $('#actions').innerHTML = acts.map((a, i) => {
      const c = a.key ? CAT[a.key] : null;
      return `<li class="action">
        <span class="a-num">${i + 1}</span>
        <div>
          <div class="a-title">${esc(a.title)}${c ? `<span class="muted"> · ${esc(c.name)}</span>` : ''}</div>
          <div class="a-how">${esc(a.how)}</div>
        </div>
        <div class="a-side">
          <span class="cut-chip">cut ${a.cut}%</span>
          <span class="diff-chip ${a.diff === 'Easy' ? 'easy' : a.diff === 'Hard' ? 'hard' : ''}">${esc(a.diff)}</span>
        </div>
      </li>`;
    }).join('') || '<li class="muted" style="padding:12px">No concrete actions came back — try "recompute with another run".</li>';

    $('#avoidList').innerHTML = adv.avoid.map(x => `<li>${esc(x)}</li>`).join('');
    $('#nextCheck').textContent = adv.nextCheck || 'Reconcile at month end: did the weekly cap hold and did the pressure category fall?';
    $('#aiGap').innerHTML = adv.gap ? `<b>How to close the gap: </b>${esc(adv.gap)}` : '';

    const footnote = $('#view-advice .disclaimer');
    if (footnote) {
      footnote.innerHTML = adv.ai
        ? `This page was written by <b>${esc(S.model)}</b> (${adv.ms} ms, ${adv.usage && adv.usage.total_tokens ? adv.usage.total_tokens + ' tokens' : '—'}); every number (amounts, percentages, the weekly figure) was recomputed by the program from the category totals. Advice is a reference, not financial advice. Data sources and how AI is used are in the <a href="README.md">README</a>.`
        : `This is the <b>rule-based fallback</b>: no AI call was made; the text comes from local presets and the amounts from the program. Add an API key for the AI version.`;
    }
  }

  function renderAdviceLoading(msg) {
    $('#actions').innerHTML = `<li class="action" style="align-items:center">
      <span class="a-num"><span style="display:inline-block;width:14px;height:14px;border-radius:50%;border:2px solid rgba(228,87,46,.3);border-top-color:var(--accent);animation:spin .7s linear infinite"></span></span>
      <div><div class="a-title">Writing the advice…</div><div class="a-how">${esc(msg || 'The model is reading this month\'s category totals and ranking actions by "fast effect, low pain".')}</div></div>
    </li>`;
  }

  /* ================= flow ================= */

  let stepsDone = { 1: false, 2: false, 3: false };

  function showView(n) {
    $$('.view').forEach(v => { v.hidden = true; });
    const el = $('#view-' + (n === 1 ? 'import' : n === 2 ? 'summary' : 'advice'));
    if (el) el.hidden = false;
    $$('.step').forEach(b => {
      const k = Number(b.dataset.step);
      b.classList.toggle('active', k === n);
      b.classList.toggle('done', stepsDone[k] && k !== n);
      b.disabled = !stepsDone[k];
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function enableStep(n, on) {
    stepsDone[n] = on !== false;
    const b = $(`.step[data-step="${n}"]`);
    if (b) b.disabled = !stepsDone[n];
  }

  async function acceptLedger(text, name) {
    let parsed;
    try { parsed = parseLedger(text); }
    catch (e) { toast(e.message, true); return false; }

    S.rawText = text;
    S.fileName = name;
    S.parsed = parsed;
    S.unit = detectUnit(parsed.txns);
    S.agg = buildAgg();
    S.cls = null;
    S.advice = null;
    S.month = S.months[0];
    setFileInfo(name, parsed);
    enableStep(1, true);
    $('#runBtn').disabled = false;
    $('#runBtn .btn-label').textContent = 'Read this ledger with AI';
    $('#timeline').hidden = true;
    enableStep(2, false);
    enableStep(3, false);
    return true;
  }

  async function runPipeline() {
    const btn = $('#runBtn');
    btn.classList.add('loading');
    btn.disabled = true;

    const items = [
      { label: 'Read the file', note: `${S.fileName} · ${S.parsed.ops} operations`, state: 'done' },
      { label: 'Replay the event log', note: S.parsed.schema === 'event-log'
          ? `${S.parsed.updates} updates / ${S.parsed.deletes} deletes → ${S.parsed.txns.length} live transactions`
          : `${S.parsed.txns.length} transactions read directly`, state: 'done' },
      { label: 'Convert amounts (program)', note: `1 yuan = ${S.unit.perYuan} stored units · ${S.unit.why}`, state: 'done' },
    ];
    renderTimeline(items);

    let usedAi = false;
    if (S.apiKey) {
      items.push({ label: 'Classify with AI', note: 'Mapping custom ids and comments onto the 10 categories…', state: 'run' });
      renderTimeline(items);
      try {
        const cls = await runClassify();
        usedAi = true;
        S.cls = cls;
        S.aiOk = true;
        items[items.length - 1] = {
          label: 'Classify with AI',
          note: `${Object.keys(cls.map).length} category ids → 10 categories${cls.unknown.length ? `; ${cls.unknown.length} unplaced, filed under Other` : ''} · ${cls.ms} ms · ${(cls.usage.total_tokens || 0)} tokens`,
          state: 'done',
        };
        renderTimeline(items);

        items.push({ label: 'Cross-check AI against the program', note: '', state: 'run' });
        renderTimeline(items);
        await sleep(220);
        const same = cls.aiUnit === S.unit.perYuan;
        items[items.length - 1] = {
          label: 'Cross-check AI against the program',
          note: cls.aiUnit == null ? 'The model gave no unit, so the program\'s stands'
            : same ? `Units agree (1 yuan = ${cls.aiUnit}); amounts use the program conversion`
            : `Units disagree: AI said ${cls.aiUnit}, the program computed ${S.unit.perYuan} → the page uses the program`,
          state: same || cls.aiUnit == null ? 'done' : 'warn',
        };
        renderTimeline(items);
        buildAgg();
      } catch (e) {
        items[items.length - 1] = { label: 'Classify with AI', note: 'Failed: ' + e.message + ' → falling back to the rule table', state: 'err' };
        renderTimeline(items);
        S.cls = fallbackClassify();
        S.aiOk = false;
        toast('AI call failed, using the local rule table: ' + e.message, true);
      }
    } else {
      items.push({ label: 'Skip AI', note: 'No API key → categories come from the local rule table (add a key in settings)', state: 'warn' });
      renderTimeline(items);
      S.cls = fallbackClassify();
      S.aiOk = false;
    }

    if (!S.cls) S.cls = fallbackClassify();
    buildAgg();
    S.month = S.months[0];

    items.push({ label: 'Summary ready', note: usedAi ? 'Go on to the category view' : 'Rule-based result — go on to the category view', state: 'done' });
    renderTimeline(items);

    enableStep(2, true);
    btn.classList.remove('loading');
    btn.disabled = false;

    await sleep(420);
    renderSummary();
    showView(2);
  }

  async function openAdvice() {
    if (!S.month) return;
    showView(3);

    if (S.advice && S.adviceForKey === S.month) { renderAdvice(); return; }

    renderAdviceLoading();
    $('#overrun').innerHTML = '<div class="ov-main">Working out this month\'s overrun…</div>';
    $('#pressureBody').innerHTML = '<p class="muted">Looking for the pressure point…</p>';
    $('#weeklyBody').innerHTML = '<p class="muted">…</p>';
    $('#avoidList').innerHTML = '';
    $('#nextCheck').textContent = '';

    if (S.apiKey && S.aiOk) {
      try {
        S.advice = await runAdvice();
      } catch (e) {
        toast('Advice generation failed, using the rule fallback: ' + e.message, true);
        S.advice = fallbackAdvice();
      }
    } else {
      await sleep(320);
      S.advice = fallbackAdvice();
    }
    S.adviceForKey = S.month;
    renderAdvice();
    enableStep(3, true);
  }

  /* ================= settings ================= */

  function loadSettings() {
    try {
      S.model = localStorage.getItem('billlens.model') || 'deepseek-chat';
      S.budget = Number(localStorage.getItem('billlens.budget')) || 3500;
      S.remember = localStorage.getItem('billlens.remember') !== '0';
      if (S.remember) S.apiKey = localStorage.getItem('billlens.key') || '';
    } catch (e) { /* localStorage may be unavailable in private mode */ }
  }

  function saveSettings({ key, model, budget, remember }) {
    S.apiKey = key != null ? key : S.apiKey;
    S.model = model || S.model;
    S.budget = budget || S.budget;
    S.remember = !!remember;
    try {
      localStorage.setItem('billlens.model', S.model);
      localStorage.setItem('billlens.budget', String(S.budget));
      localStorage.setItem('billlens.remember', S.remember ? '1' : '0');
      if (S.remember && S.apiKey) localStorage.setItem('billlens.key', S.apiKey);
      else localStorage.removeItem('billlens.key');
    } catch (e) {}
  }

  function openSettings() {
    $('#keyInput').value = S.apiKey;
    $('#modelSelect').value = S.model;
    $('#budgetInput').value = S.budget;
    $('#rememberKey').checked = S.remember;
    $('#keyState').textContent = S.apiKey
      ? (S.remember ? 'Stored in this browser\'s localStorage.' : 'Valid for this session only.')
      : 'No key yet. Create one at platform.deepseek.com and paste it here.';
    $('#settingsDialog').showModal();
  }

  /* ================= events ================= */

  function bind() {
    $$('.step').forEach(b => b.addEventListener('click', () => {
      const n = Number(b.dataset.step);
      if (b.disabled) return;
      if (n === 3) { openAdvice(); return; }
      if (n === 2) { renderSummary(); showView(2); return; }
      showView(1);
    }));

    $$('.tab').forEach(t => t.addEventListener('click', () => {
      $$('.tab').forEach(x => x.classList.toggle('active', x === t));
      $$('.tabpane').forEach(p => { p.hidden = p.dataset.pane !== t.dataset.tab; });
    }));

    $('#dropzone').addEventListener('click', () => $('#fileInput').click());
    $('#dropzone').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileInput').click(); } });
    $('#fileInput').addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const text = await f.text();
      if (await acceptLedger(text, f.name)) toast('Loaded ' + f.name);
      e.target.value = '';
    });

    const dz = $('#dropzone');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); if (ev === 'dragleave' && dz.contains(e.relatedTarget)) return; dz.classList.remove('over'); }));
    dz.addEventListener('drop', async e => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      const text = await f.text();
      if (await acceptLedger(text, f.name)) toast('Loaded ' + f.name);
    });

    $('#parsePasteBtn').addEventListener('click', async () => {
      const text = $('#pasteBox').value.trim();
      if (!text) { toast('Paste some JSON first', true); return; }
      if (await acceptLedger(text, 'pasted JSON')) toast('Parsed');
    });

    $('#loadDemoBtn').addEventListener('click', async () => {
      try {
        const res = await fetch('data/ledger-0.json', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        if (await acceptLedger(text, 'ledger-0.json (sample)')) toast('Sample ledger loaded');
      } catch (e) {
        toast('Could not load the sample (' + e.message + '). Use "Upload file" and pick billlens/data/ledger-0.json instead.', true);
      }
    });

    $('#sendComments').addEventListener('change', e => { S.sendComments = e.target.checked; });

    $('#runBtn').addEventListener('click', async () => {
      if (!S.parsed) { toast('Pick a ledger first', true); return; }
      if (!S.apiKey) {
        openSettings();
        toast('Add a DeepSeek API key first — or click "Run the rule-based version" in the dialog to see the flow.');
        return;
      }
      runPipeline();
    });

    $('#monthTabs').addEventListener('click', e => {
      const b = e.target.closest('.month-tab');
      if (!b) return;
      S.month = b.dataset.month;
      renderSummary();
      if (S.adviceForKey !== S.month) enableStep(3, false);
    });
    $('#backTo1').addEventListener('click', () => showView(1));
    $('#toAdvice').addEventListener('click', openAdvice);
    $('#backTo2').addEventListener('click', () => { renderSummary(); showView(2); });
    $('#printBtn').addEventListener('click', () => window.print());
    $('#rerunBtn').addEventListener('click', async () => {
      S.advice = null;
      await openAdvice();
    });

    $('#settingsBtn').addEventListener('click', openSettings);
    $('#settingsForm').addEventListener('submit', () => {
      saveSettings({
        key: $('#keyInput').value.trim(),
        model: $('#modelSelect').value,
        budget: Number($('#budgetInput').value) || 3500,
        remember: $('#rememberKey').checked,
      });
      toast('Settings saved');
    });
    $('#clearKeyBtn').addEventListener('click', () => {
      S.apiKey = '';
      try { localStorage.removeItem('billlens.key'); } catch (e) {}
      $('#keyInput').value = '';
      $('#keyState').textContent = 'The stored key has been cleared.';
      toast('Key cleared from this browser');
    });
    /* no key? still let people walk the whole flow with the rule table — the UI says it is not AI */
    $('#ruleBtn').addEventListener('click', () => {
      const dlg = $('#settingsDialog');
      if (dlg && dlg.open) dlg.close();
      if (!S.parsed) { toast('Pick a ledger first', true); return; }
      runPipeline();
    });

    $('#brandHome').addEventListener('click', e => { e.preventDefault(); showView(1); });
  }

  /* ================= boot ================= */

  loadSettings();
  $('#budgetInput').value = S.budget;
  S.sendComments = $('#sendComments').checked;
  bind();
  showView(1);
  if (!S.apiKey) {
    $('#keyState').textContent = 'No key yet. Create one at platform.deepseek.com and paste it here.';
  }
})();
