// ChatGPT Ads pela API de anúncios da OpenAI (https://api.ads.openai.com/v1).
// Cada chave da API vale para uma única conta de anúncio e é criada no Ads Manager, em Configurações › Geral › Chaves de API.
// A chave pode ser só de leitura (a documentação diz que ela chama todas as rotas de leitura), e aqui ela só é usada para ler.
// Devolve as campanhas no mesmo formato de /api/meta e /api/google, então o painel funciona igual.
//
// POST /api/chatgptads { action: "account" }          header: x-oads-key -> { accounts: [{ id, name, currency, timezone, status, active }] }
// POST /api/chatgptads { action: "data", period }     header: x-oads-key -> campanhas no formato do painel
// POST /api/chatgptads { action: "portfolio" }        header: x-oads-key -> a conta como cliente da carteira da agência (mesmo formato de /api/meta)

import { periodOf } from "./_period.js";

const BASE = (process.env.OPENAI_ADS_API_URL || "https://api.ads.openai.com/v1").replace(/\/+$/, "");
const DAY = 86400e3;

class AdsError extends Error {
  constructor(message, status = 502, code) { super(message); this.status = status; this.code = code; }
}

function send(res, status, body) {
  res.status(status).setHeader("Cache-Control", "no-store");
  res.json(body);
}

// ---------- chamada à API ----------
// listas vão como "nome[]" repetido, com objetos codificados em JSON (time_ranges[], fields[], filters[])
async function ads(key, path, { query, body } = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(query || {})) {
    if (v == null) continue;
    if (Array.isArray(v)) v.forEach(x => url.searchParams.append(k + "[]", typeof x === "string" ? x : JSON.stringify(x)));
    else url.searchParams.set(k, String(v));
  }
  let r;
  try {
    r = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { authorization: "Bearer " + key, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (e) {
    throw new AdsError("Não consegui falar com o ChatGPT Ads agora. Tente de novo.");
  }
  const raw = await r.text();
  let j = null; try { j = raw ? JSON.parse(raw) : null; } catch (e) {}
  if (r.ok) return j || {};
  const msg = j && ((j.error && (j.error.message || j.error)) || j.message);
  const full = typeof msg === "string" ? msg : "";
  const detail = full.slice(0, 240);
  if (r.status === 401) throw new AdsError("A chave do ChatGPT Ads é inválida ou foi revogada. Gere uma nova no Ads Manager e conecte de novo.", 401, "unauthorized");
  if (r.status === 403) throw new AdsError("A chave não tem acesso a esse recurso da conta do ChatGPT Ads." + (detail ? " " + detail : ""), 403, "forbidden");
  if (r.status === 429) throw new AdsError("O ChatGPT Ads limitou as consultas por alguns minutos. Tente de novo daqui a pouco.", 429, "rate_limit");
  if (r.status === 413) throw new AdsError("O período tem dados demais para uma consulta. Escolha um período menor.", 400, "too_large");
  if (r.status >= 500) throw new AdsError("O ChatGPT Ads está instável agora. Tente de novo em instantes.", 502, "unavailable");
  const err = new AdsError("O ChatGPT Ads recusou a consulta" + (detail ? ": " + detail : ` (${r.status}).`), 400, "bad_request");
  err.detail = full; // a lista completa de campos aceitos vem aqui quando um campo é recusado
  throw err;
}

// listas paginadas: segue o cursor "after" com o last_id da página anterior
async function all(key, path, query, maxPages = 5) {
  let out = [], after;
  for (let p = 0; p < maxPages; p++) {
    const j = await ads(key, path, { query: { ...query, ...(after ? { after } : {}) } });
    out = out.concat(Array.isArray(j.data) ? j.data : []);
    if (!j.has_more || !j.last_id || j.last_id === after) break;
    after = j.last_id;
  }
  return out;
}

// ---------- leitura dos valores ----------
const num = v => { const n = typeof v === "number" ? v : parseFloat(v); return isFinite(n) ? n : 0; };
const r2 = v => Math.round(v * 100) / 100;
const micros = v => num(v) / 1e6;
// o exemplo da documentação traz spend em moeda (18.42); se vier em micros, converte
const spendOf = r => r.spend_micros != null ? micros(r.spend_micros) : num(r.spend);
// as linhas vêm com chaves planas (campaign_id, spend, impressions, clicks); partes da referência mostram
// também a forma com o nível na frente (campaign_spend, ad_account_spend_micros), então aceitamos as duas
const FLAT = ["spend", "spend_micros", "impressions", "clicks"];
function flat(r, level) {
  const o = { ...r };
  for (const k of FLAT) if (o[k] == null && r[level + "_" + k] != null) o[k] = r[level + "_" + k];
  if (o.campaign_id == null && r["campaign.id"] != null) o.campaign_id = r["campaign.id"];
  if (o.campaign_name == null && r["campaign.name"] != null) o.campaign_name = r["campaign.name"];
  if (o.readable_time == null && r["metadata.readable_time"] != null) o.readable_time = r["metadata.readable_time"];
  return o;
}
const ymd = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => ymd(new Date(Date.parse(s + "T00:00:00Z") + n * DAY));

// meia-noite de uma data no fuso da conta, em segundos Unix (a API de conversões pede intervalo Unix com fim exclusivo)
function tzOffsetMin(t, tz) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(t));
  const g = k => +parts.find(p => p.type === k).value;
  return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - t) / 60000;
}
function midnight(s, tz) {
  const guess = Date.parse(s + "T00:00:00Z");
  try {
    let t = guess - tzOffsetMin(guess, tz) * 60000;
    t = guess - tzOffsetMin(t, tz) * 60000; // segunda passada acerta a virada do horário de verão
    return Math.floor(t / 1000);
  } catch (e) { return Math.floor(guess / 1000); }
}
// data AAAA-MM-DD de uma linha de relatório: readable_time quando vem em dia, senão start_time no fuso da conta
function dayOf(r, tz) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(r.readable_time || ""))) return r.readable_time;
  const st = num(r.start_time);
  if (!st) return null;
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(st * 1000)); }
  catch (e) { return ymd(new Date(st * 1000)); }
}

const STATUS_PT = { active: "Ativa", paused: "Pausada", archived: "Arquivada" };

// ---------- consultas ----------
async function account(key) {
  const a = await ads(key, "/ad_account");
  return {
    id: String(a.id || ""),
    name: a.account_name || a.brand_name || a.name || a.legal_name || String(a.id || "Conta do ChatGPT Ads"),
    currency: a.currency_code || a.currency || "USD",
    timezone: a.timezone || "UTC",
    status: a.status || "",
    review: (a.review && a.review.status) || "",
  };
}

// métricas de entrega (impressões, cliques, investimento) por campanha ou da conta inteira
// campos aceitos que a API lista quando recusa um campo ("Each value in fields must be one of: a, b, c")
function allowedFields(e) {
  const m = /must be one of:\s*([\s\S]+)$/i.exec((e && e.detail) || "");
  return m ? new Set(m[1].split(/[,\s]+/).map(x => x.trim().replace(/[.\]]+$/, "")).filter(Boolean)) : null;
}

// A API recusa métricas no nível da conta (ad_account.spend etc.: nesse nível ela só aceita id, nome, url e orçamento),
// embora a documentação diga o contrário. Por isso a consulta é sempre por campanha, e os totais da conta
// (e a série diária) são a soma das campanhas.
async function delivery(key, range, level, granularity) {
  const want = ["metadata.readable_time", "campaign.id", "campaign.name", "campaign.impressions", "campaign.clicks", "campaign.spend"];
  const q = fields => all(key, "/ad_account/insights", {
    aggregation_level: "campaign",
    time_granularity: granularity,
    time_ranges: [{ type: "date_range", since: range.since, until: range.until }], // "until" é inclusivo
    fields, limit: 2000,
  });
  let rows;
  try { rows = await q(want); }
  catch (e) {
    // se a API recusar algum campo, tenta de novo só com os que ela aceita
    const ok = allowedFields(e);
    const keep = ok ? want.filter(f => ok.has(f)) : [];
    if (!ok || !keep.includes("campaign.spend")) throw e;
    rows = await q(keep);
  }
  rows = rows.map(r => flat(r, "campaign"));
  if (level === "campaign") return rows;
  const by = new Map();
  for (const r of rows) {
    const k = granularity === "daily" ? String(r.readable_time || r.start_time || "") : "total";
    const o = by.get(k) || { readable_time: r.readable_time, start_time: r.start_time, spend: 0, impressions: 0, clicks: 0 };
    o.spend += spendOf(r); o.impressions += num(r.impressions); o.clicks += num(r.clicks);
    by.set(k, o);
  }
  return [...by.values()];
}

// conversões e vendas atribuídas (Pixel / Conversions API da OpenAI)
async function conversions(key, range, tz, { ids, daily } = {}) {
  if (ids && !ids.length) return [];
  const j = await ads(key, "/conversions/insights", {
    body: {
      aggregation_level: "campaign",
      time_ranges: [JSON.stringify({ type: "unix_range", start: String(midnight(range.since, tz)), end: String(midnight(addDays(range.until, 1), tz)) })],
      time_granularity: daily ? "daily" : "none",
      ...(ids ? { entity_ids: ids.slice(0, 2000) } : { group_by_entity: false }),
    },
  });
  return Array.isArray(j.data) ? j.data : [];
}
const sales = r => r && r.order_created_attributed_sales != null ? num(r.order_created_attributed_sales) : 0;

async function campaignsList(key) {
  return all(key, "/campaigns", { limit: 500, order: "desc" }, 6);
}

async function data(key, period) {
  const P = periodOf(period);
  const acc = await account(key);
  const tz = acc.timezone;
  const [camps, cur, w1, w0, acctDays, prevTot] = await Promise.all([
    campaignsList(key),
    delivery(key, P, "campaign", "none"),
    delivery(key, P.w1, "campaign", "none"),
    delivery(key, P.w0, "campaign", "none"),
    delivery(key, P, "ad_account", "daily"),
    delivery(key, P.prev, "ad_account", "none"),
  ]);
  const byId = Object.fromEntries(camps.map(c => [String(c.id), c]));
  const spent = cur.filter(r => spendOf(r) > 0);
  const ids = spent.map(r => String(r.campaign_id));

  // conversões: se a conta não mede conversões (ou a consulta falhar), o painel segue só com a entrega
  let convNote = null;
  const soft = p => p.catch(e => { if (e.code === "unauthorized") throw e; convNote = e.message; return null; });
  const [conv, convW1, convW0, convPrev, convDays] = await Promise.all([
    soft(conversions(key, P, tz, { ids })),
    soft(conversions(key, P.w1, tz, { ids })),
    soft(conversions(key, P.w0, tz, { ids })),
    soft(conversions(key, P.prev, tz)),
    soft(conversions(key, P, tz, { daily: true })),
  ]);
  const cBy = rows => Object.fromEntries((rows || []).map(r => [String(r.entity_id), r]));
  const C = cBy(conv), CW1 = cBy(convW1), CW0 = cBy(convW0);
  const W1 = Object.fromEntries(w1.map(r => [String(r.campaign_id), r]));
  const W0 = Object.fromEntries(w0.map(r => [String(r.campaign_id), r]));

  const campaigns = spent.map(r => {
    const id = String(r.campaign_id), c = byId[id] || {}, k = C[id];
    const revenue = sales(k);
    const b = c.budget || {};
    // variação de 7 dias: receita quando a campanha vende, senão investimento
    const metric = (ins, cv) => revenue > 0 ? sales(cv) : (ins ? spendOf(ins) : 0);
    const last = metric(W1[id], CW1[id]), before = metric(W0[id], CW0[id]);
    const status = c.status || "archived";
    return {
      id: "o" + id, name: r.campaign_name || c.name || id, ch: "chatgpt",
      status: status === "active" ? "ativa" : "pausada",
      metaStatus: status, statusLabel: STATUS_PT[status] || status,
      type: c.bidding_type || null, objective: c.bidding_type || "",
      budget: b.daily_spend_limit_micros ? Math.round(micros(b.daily_spend_limit_micros)) : 0,
      lifetimeBudget: b.lifetime_spend_limit_micros ? Math.round(micros(b.lifetime_spend_limit_micros)) : undefined,
      budgetLevel: "campanha",
      spend: r2(spendOf(r)), purchases: r2(k ? num(k.conversions) : 0),
      revenue: r2(revenue), noRev: revenue <= 0, // sem venda atribuída não entra no ROAS: avaliada pelo CPA
      clicks: Math.round(num(r.clicks)), impr: Math.round(num(r.impressions)), freq: 0,
      d7: before > 0 ? Math.max(-1, Math.min(5, r2((last - before) / before))) : 0,
    };
  }).sort((a, b) => b.spend - a.spend);

  // período anterior da conta inteira; "tracked" é o investimento das campanhas que entram no ROAS
  const pd = prevTot[0] || {}, pc = (convPrev || [])[0];
  const prevRev = sales(pc), prevSpend = spendOf(pd);
  const prev = { spend: r2(prevSpend), revenue: r2(prevRev), purchases: r2(pc ? num(pc.conversions) : 0), clicks: num(pd.clicks), impr: num(pd.impressions), tracked: prevRev > 0 ? r2(prevSpend) : 0 };

  // um ponto por dia do período; conversões e vendas entram quando a API de conversões responde por dia
  const dBy = Object.fromEntries(acctDays.map(r => [dayOf(r, tz), r]).filter(([d]) => d));
  const cdBy = {};
  for (const r of convDays || []) { const d = dayOf(r, tz); if (d) cdBy[d] = r; }
  const days = [];
  for (let d = P.since; d <= P.until; d = addDays(d, 1)) {
    const x = dBy[d] || {}, cv = cdBy[d];
    days.push({ d, spend: r2(spendOf(x)), impr: num(x.impressions), clicks: num(x.clicks), compras: r2(cv ? num(cv.conversions) : 0), leads: 0, conversas: 0, revenue: r2(sales(cv)) });
  }

  // última data com investimento: no período, ou no último ano quando o período veio vazio
  let lastSpend = days.filter(x => x.spend > 0).map(x => x.d).pop() || null;
  if (!lastSpend) {
    const year = await delivery(key, { since: addDays(P.year.until, -364), until: P.year.until }, "ad_account", "daily").catch(() => []);
    lastSpend = year.filter(r => spendOf(r) > 0).map(r => dayOf(r, tz)).filter(Boolean).sort().pop() || null;
  }

  const spentIds = new Set(ids);
  const idleActive = camps.filter(c => c.status === "active" && !spentIds.has(String(c.id))).map(c => ({ id: String(c.id), name: c.name, objective: c.bidding_type || "" }));
  const others = camps.filter(c => !spentIds.has(String(c.id)) && c.status !== "archived").slice(0, 50).map(c => ({
    id: "o" + c.id, name: c.name, objective: c.bidding_type || "", on: c.status === "active", metaStatus: c.status, statusLabel: STATUS_PT[c.status] || c.status,
    budget: c.budget && c.budget.daily_spend_limit_micros ? Math.round(micros(c.budget.daily_spend_limit_micros)) : 0,
  })).sort((a, b) => (b.on - a.on) || String(a.name).localeCompare(String(b.name), "pt-BR"));

  const notes = [];
  if (!campaigns.length) notes.push(camps.length
    ? `Essa conta tem ${camps.length} ${camps.length === 1 ? "campanha" : "campanhas"}, mas nenhuma teve investimento nesse período.`
    : "Essa conta do ChatGPT Ads ainda não tem nenhuma campanha criada.");
  if (convNote) notes.push("As conversões não vieram (" + convNote.replace(/\.$/, "") + "). O painel mostra só investimento, impressões e cliques.");
  if (acc.currency !== "BRL") notes.push(`Valores na moeda da conta (${acc.currency}), sem conversão para reais.`);

  return {
    account: { id: acc.id, name: acc.name, label: acc.name, currency: acc.currency },
    campaigns, idleActive, others, prev, days, lastSpend,
    period: { since: P.since, until: P.until, days: P.days },
    note: notes.length ? notes.join(" ") : undefined,
  };
}

// hoje no fuso da conta (AAAA-MM-DD)
function todayIn(tz) {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
  catch (e) { return ymd(new Date()); }
}

// a conta da chave como uma linha da carteira: 30 dias, as duas últimas semanas, ontem e o mês
async function portfolio(key) {
  const acc = await account(key);
  const tz = acc.timezone, today = todayIn(tz);
  const R = (a, b) => ({ since: addDays(today, -a), until: addDays(today, -b) });
  const ranges = { m30: R(30, 1), w1: R(7, 1), w0: R(14, 8) };
  const tot = rng => delivery(key, rng, "ad_account", "none").then(rows => rows[0] || {});
  const conv = rng => conversions(key, rng, tz).then(rows => (rows || [])[0] || null).catch(e => { if (e.code === "unauthorized") throw e; return null; });
  const [d30, dw1, dw0, dy, dm, c30, cw1, cw0] = await Promise.all([
    tot(ranges.m30), tot(ranges.w1), tot(ranges.w0), tot(R(1, 1)), tot({ since: today.slice(0, 8) + "01", until: today }),
    conv(ranges.m30), conv(ranges.w1), conv(ranges.w0),
  ]);
  const ins = (d, c) => ({ spend: r2(spendOf(d)), revenue: r2(sales(c)), purchases: r2(c ? num(c.conversions) : 0), clicks: num(d.clicks), impr: num(d.impressions) });
  const active = acc.status === "active";
  return { account: {
    id: acc.id, name: acc.name, ch: "chatgpt",
    status: active ? 1 : 0, statusLabel: active ? "Ativa" : (STATUS_PT[acc.status] || acc.status || "Inativa"),
    reason: acc.review && acc.review !== "approved" ? "revisão: " + acc.review : "",
    business: "ChatGPT Ads", currency: acc.currency,
    m30: ins(d30, c30), w1: ins(dw1, cw1), w0: ins(dw0, cw0),
    yday: r2(spendOf(dy)), month: r2(spendOf(dm)),
  } };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  const key = String(req.headers["x-oads-key"] || "").trim();
  if (key.length < 20) return send(res, 400, { error: "Cole uma chave de API do ChatGPT Ads válida." });
  let body = req.body || {};
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  try {
    if (body.action === "account") {
      const a = await account(key);
      return send(res, 200, { accounts: [{ ...a, active: a.status === "active", statusLabel: a.status === "active" ? "Ativa" : a.status || "—" }] });
    }
    if (body.action === "data") return send(res, 200, await data(key, body.period));
    if (body.action === "portfolio") return send(res, 200, await portfolio(key));
    return send(res, 400, { error: "Ação desconhecida." });
  } catch (e) {
    if (e instanceof AdsError) return send(res, e.status, { error: e.message, code: e.code });
    return send(res, 502, { error: "Não consegui falar com o ChatGPT Ads agora. Tente de novo." });
  }
}
