#!/usr/bin/env node
/**
 * Builds the catalog (src/data/catalog/people.json, quotes.json, organizations.json)
 * from the frozen seed (research/seed/*.seed.json, taken from the owner's brief) plus
 * the fact-checked research files:
 *
 *   research/quotes/*.verified.json   quotes, bios and mockup-quote checks
 *   research/d9/*.verified.json       organization details, mottos, full founder rosters
 *   research/portraits/manifest.json  processed portrait masks with provenance
 *   research/overrides.json           optional manual corrections (see bottom of file)
 *
 * It also writes docs/quote-audit.md, a report for the owner.
 * The script is idempotent: it always starts from the seed, never from its own output.
 *
 * Usage: node scripts/build-catalog.mjs [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dryRun = process.argv.includes('--dry-run');
const rel = (...p) => path.join(root, ...p);
const readJson = (file, fallback) => {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
const listJson = (dir, suffix) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(suffix)).sort().map((f) => path.join(dir, f)) : [];

const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);

const EM_DASH = /—/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isHttp = (u) => typeof u === 'string' && /^https?:\/\//.test(u);
const clean = (s) => (typeof s === 'string' ? s.trim() : s);
const normalizeText = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// ---------- inputs ----------
const seedPeople = readJson(rel('research/seed/people.seed.json'), []);
const seedQuotes = readJson(rel('research/seed/quotes.seed.json'), []);
const seedOrgs = readJson(rel('research/seed/organizations.seed.json'), []);
const garments = readJson(rel('src/data/catalog/garments.json'), []);
const quoteFiles = listJson(rel('research/quotes'), '.verified.json');
const rosterFiles = listJson(rel('research/d9'), '.verified.json');
const manifest = readJson(rel('research/portraits/manifest.json'), []);
const overrides = readJson(rel('research/overrides.json'), {});

if (!seedPeople.length) fail('Seed people missing: research/seed/people.seed.json');

const people = new Map(seedPeople.map((p) => [p.id, structuredClone(p)]));
const orgs = new Map(seedOrgs.map((o) => [o.id, structuredClone(o)]));
const quotes = new Map();
const audit = []; // rows for docs/quote-audit.md
const rejectedAll = [];
const rosterOrder = new Map(); // orgId -> [personId] in official order

function addQuote(q, origin) {
  const quote = {
    id: clean(q.id),
    text: clean(q.text),
    type: q.type,
    ...(q.personId ? { personId: q.personId } : {}),
    ...(q.organizationId ? { organizationId: q.organizationId } : {}),
    ...(q.label ? { label: clean(q.label) } : {}),
    sourceUrl: clean(q.sourceUrl),
    sourceTitle: clean(q.sourceTitle),
    ...(q.context ? { context: clean(q.context) } : {}),
    ...(q.onApprovedDesign ? { onApprovedDesign: true } : {}),
    // Flag only owner-supplied lines that our fact-check could NOT confirm.
    ...(q.ownerSupplied && !['confirmed', 'corrected'].includes(q.verification?.verdict) ? { ownerSupplied: true } : {}),
  };
  if (!quote.id || !ID.test(quote.id)) return fail(`${origin}: bad quote id ${quote.id}`);
  if (quotes.has(quote.id)) return warn(`${origin}: duplicate quote id ${quote.id} ignored`);
  if (!['personal', 'excerpt', 'organization-slogan'].includes(quote.type)) return fail(`${origin}: quote ${quote.id} has bad type ${quote.type}`);
  if (!quote.text) return fail(`${origin}: quote ${quote.id} has no text`);
  if (!isHttp(quote.sourceUrl)) return fail(`${origin}: quote ${quote.id} has no source URL`);
  if (!quote.sourceTitle) quote.sourceTitle = new URL(quote.sourceUrl).hostname.replace(/^www\./, '');
  if (quote.type === 'organization-slogan') {
    delete quote.personId;
    if (!quote.organizationId) return fail(`${origin}: slogan ${quote.id} has no organizationId`);
    if (!quote.label) return fail(`${origin}: slogan ${quote.id} has no label`);
  }
  quotes.set(quote.id, quote);
}

function mergePersonFields(target, src) {
  for (const key of ['born', 'died']) {
    if (Number.isInteger(src[key])) target[key] = src[key];
  }
  for (const key of ['role', 'bio', 'bioSourceUrl', 'founderSourceUrl']) {
    const v = clean(src[key]);
    if (v) target[key] = v;
  }
  if (src.noQuoteNote) target.noQuoteNote = clean(src.noQuoteNote);
}

// ---------- Divine Nine rosters and organizations ----------
for (const file of rosterFiles) {
  const data = readJson(file, {});
  const origin = path.relative(root, file);
  for (const o of data.organizations ?? []) {
    const org = orgs.get(o.id);
    if (!org) {
      fail(`${origin}: unknown organization ${o.id}`);
      continue;
    }
    if (o.legalName) org.legalName = clean(o.legalName);
    if (o.foundingDate) org.foundingDate = clean(o.foundingDate);
    if (o.foundedAt) org.foundedAt = clean(o.foundedAt);
    if (o.founderGroupName) org.founderGroupName = clean(o.founderGroupName);
    if (isHttp(o.officialSiteUrl)) org.officialSiteUrl = clean(o.officialSiteUrl);
    if (isHttp(o.founderRosterUrl)) org.founderRosterUrl = clean(o.founderRosterUrl);
    if (Array.isArray(o.colors) && o.colors.length) {
      const palette = o.colors
        .filter((c) => c && c.name)
        .map((c, i) => ({ name: clean(c.name), hex: /^#[0-9A-Fa-f]{6}$/.test(c.hex ?? '') ? c.hex.toUpperCase() : org.palette[i]?.hex ?? '#888888' }));
      if (palette.length) org.palette = palette;
    }
    if (o.foundingYear && o.foundingYear !== org.foundingYear) {
      warn(`${origin}: research founding year ${o.foundingYear} for ${o.id} differs from the brief (${org.foundingYear}); kept the brief's value`);
    }
    for (const s of o.slogans ?? []) addQuote({ ...s, type: 'organization-slogan', organizationId: o.id }, origin);
  }
  for (const f of data.founders ?? []) {
    if (!f.personId || !ID.test(f.personId)) {
      fail(`${origin}: founder with bad personId ${f.personId}`);
      continue;
    }
    if (!orgs.has(f.organizationId)) {
      fail(`${origin}: founder ${f.personId} has unknown organization ${f.organizationId}`);
      continue;
    }
    const order = rosterOrder.get(f.organizationId) ?? [];
    order.push(f.personId);
    rosterOrder.set(f.organizationId, order);
    let person = people.get(f.personId);
    if (person) {
      if (person.collection !== 'divine-nine' || person.organizationId !== f.organizationId) {
        fail(`${origin}: founder ID ${f.personId} collides with an existing person in another collection or organization`);
        continue;
      }
    } else {
      person = {
        id: f.personId,
        displayName: clean(f.displayName),
        collection: 'divine-nine',
        organizationId: f.organizationId,
        bio: '',
        defaultGarmentId: orgs.get(f.organizationId).signatureGarmentId,
      };
      people.set(f.personId, person);
    }
    mergePersonFields(person, f);
    for (const q of f.quotes ?? []) addQuote({ ...q, personId: f.personId }, origin);
  }
  for (const r of data.rejected ?? []) rejectedAll.push({ ...r, origin });
}

// ---------- quotes and bios ----------
for (const file of quoteFiles) {
  const data = readJson(file, {});
  const origin = path.relative(root, file);
  for (const entry of data.people ?? []) {
    const person = people.get(entry.personId);
    if (!person) {
      fail(`${origin}: unknown personId ${entry.personId}`);
      continue;
    }
    mergePersonFields(person, entry);
    for (const q of entry.quotes ?? []) addQuote({ ...q, personId: entry.personId }, origin);
    if (entry.featuredQuoteId) person.featuredQuoteId = entry.featuredQuoteId;
    else delete person.featuredQuoteId;
    const mq = entry.mockupQuote ?? {};
    audit.push({
      personId: entry.personId,
      name: person.displayName,
      printed: mq.printedText ?? '',
      status: mq.status ?? 'unknown',
      documented: mq.documentedText ?? '',
      notes: mq.notes ?? '',
      featuredQuoteId: entry.featuredQuoteId ?? null,
    });
  }
  for (const r of data.rejected ?? []) rejectedAll.push({ ...r, origin });
}

// ---------- manual quote overrides (applied before the seed fallback) ----------
const withoutNotes = (obj) => Object.fromEntries(Object.entries(obj).filter(([k]) => !k.startsWith('_')));
for (const [id, rawPatch] of Object.entries(overrides.quotes ?? {})) {
  if (rawPatch === null) {
    quotes.delete(id);
    continue;
  }
  const patch = withoutNotes(rawPatch);
  if (quotes.has(id)) Object.assign(quotes.get(id), patch);
  else addQuote({ id, ...patch }, 'research/overrides.json');
}
for (const [personId, rawPatch] of Object.entries(overrides.mockupStatus ?? {})) {
  const row = audit.find((r) => r.personId === personId);
  if (!row) fail(`overrides.mockupStatus: no audit row for ${personId}`);
  else Object.assign(row, withoutNotes(rawPatch));
}

// ---------- owner-supplied starter quotes the research could not replace ----------
for (const sq of seedQuotes) {
  if (quotes.has(sq.id)) continue;
  const sameText = [...quotes.values()].some(
    (q) => (q.personId ?? q.organizationId) === (sq.personId ?? sq.organizationId) && normalizeText(q.text) === normalizeText(sq.text),
  );
  if (sameText) continue;
  // The brief supplied this record. Keep it, clearly marked, and report it.
  addQuote({ ...sq, ownerSupplied: true }, 'research/seed/quotes.seed.json');
  warn(`Kept owner-supplied starter quote ${sq.id} (not confirmed by research; see docs/quote-audit.md)`);
}

// Featured quotes: keep seed featured quotes when research did not set one.
for (const sp of seedPeople) {
  const person = people.get(sp.id);
  if (!person.featuredQuoteId && sp.featuredQuoteId && quotes.has(sp.featuredQuoteId)) person.featuredQuoteId = sp.featuredQuoteId;
}
// Sigma Gamma Rho example from the brief: Mary Lou Allison Gardner Little's design uses the slogan.
{
  const little = people.get('mary-lou-allison-gardner-little');
  const slogan = [...quotes.values()].find((q) => q.type === 'organization-slogan' && q.organizationId === 'sigma-gamma-rho');
  if (little && slogan && !little.featuredQuoteId) little.featuredQuoteId = slogan.id;
}

// ---------- portraits ----------
const asPublicPath = (p) => '/' + String(p).replace(/^\.?\/?(public\/)?/, '');
for (const m of manifest) {
  const person = people.get(m.personId);
  if (!person) {
    warn(`portrait manifest: unknown person ${m.personId}`);
    continue;
  }
  const light = asPublicPath(m.light);
  const dark = asPublicPath(m.dark);
  for (const f of [light, dark]) if (!fs.existsSync(rel('public', f))) fail(`portrait file missing: public${f}`);
  if (!m.license || !isHttp(m.sourceUrl)) fail(`portrait ${m.personId} lacks license or source`);
  person.portrait = {
    light,
    dark,
    alt: clean(m.alt) || `Halftone portrait of ${person.displayName}`,
    credit: clean(m.credit) || 'Public domain',
    sourceUrl: clean(m.sourceUrl),
    license: clean(m.license),
  };
}

// ---------- manual person overrides (null removes a field) ----------
for (const [id, rawPatch] of Object.entries(overrides.people ?? {})) {
  const person = people.get(id);
  if (!person) {
    fail(`overrides: unknown person ${id}`);
    continue;
  }
  for (const [key, value] of Object.entries(withoutNotes(rawPatch))) {
    if (value === null) delete person[key];
    else person[key] = value;
  }
}

// ---------- derived fields ----------
const statusNeedsNote = new Set(['documented-different-wording', 'unverified', 'misattributed']);
for (const row of audit) {
  const person = people.get(row.personId);
  if (person?.mockup && !person.mockupNote && statusNeedsNote.has(row.status)) {
    person.mockupNote =
      row.status === 'documented-different-wording'
        ? 'This concept mockup shows an earlier wording. Your shirt prints the documented quote shown on this page.'
        : 'This concept mockup shows a line we could not document. Your shirt prints only documented quotes shown on this page.';
  }
}
for (const person of people.values()) {
  const personal = [...quotes.values()].filter((q) => q.type !== 'organization-slogan' && q.personId === person.id);
  if (person.featuredQuoteId && !quotes.has(person.featuredQuoteId)) {
    warn(`${person.id}: featured quote ${person.featuredQuoteId} not in catalog; cleared`);
    delete person.featuredQuoteId;
  }
  if (!personal.length && !person.noQuoteNote) {
    const hasOrgLine = [...quotes.values()].some((q) => q.type === 'organization-slogan' && q.organizationId === person.organizationId);
    person.noQuoteNote = hasOrgLine
      ? `We have not yet confirmed a documented personal quote from ${person.displayName}. The organization line below is labeled as such and is never presented as ${person.displayName}'s own words.`
      : `We have not yet confirmed a documented quote from ${person.displayName} that fits a shirt.`;
  }
  if (personal.length && person.noQuoteNote && /not yet confirmed/.test(person.noQuoteNote)) delete person.noQuoteNote;
}

// ---------- ordering ----------
const orgList = [...orgs.values()].sort((a, b) => (a.foundingDate ?? String(a.foundingYear)).localeCompare(b.foundingDate ?? String(b.foundingYear)));
const bhPeople = seedPeople.filter((p) => p.collection === 'black-history').map((p) => people.get(p.id));
const d9People = [];
for (const org of orgList) {
  const official = rosterOrder.get(org.id) ?? [];
  const members = [...people.values()].filter((p) => p.organizationId === org.id);
  members.sort((a, b) => {
    const ia = official.indexOf(a.id);
    const ib = official.indexOf(b.id);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });
  d9People.push(...members);
}
const outPeople = [...bhPeople, ...d9People];
const outQuotes = [...quotes.values()].sort((a, b) => {
  const pa = outPeople.findIndex((p) => p.id === a.personId);
  const pb = outPeople.findIndex((p) => p.id === b.personId);
  const ka = a.type === 'organization-slogan' ? 10000 + orgList.findIndex((o) => o.id === a.organizationId) : pa;
  const kb = b.type === 'organization-slogan' ? 10000 + orgList.findIndex((o) => o.id === b.organizationId) : pb;
  return ka - kb || Number(Boolean(b.onApprovedDesign)) - Number(Boolean(a.onApprovedDesign));
});

// ---------- validation ----------
const garmentIds = new Set(garments.map((g) => g.id));
const seenIds = new Set();
for (const p of outPeople) {
  if (seenIds.has(p.id)) fail(`duplicate person id ${p.id}`);
  seenIds.add(p.id);
  if (!p.displayName) fail(`${p.id}: no display name`);
  if (!garmentIds.has(p.defaultGarmentId)) fail(`${p.id}: unknown garment ${p.defaultGarmentId}`);
  for (const key of ['bio', 'role', 'noQuoteNote', 'mockupNote']) if (EM_DASH.test(p[key] ?? '')) fail(`${p.id}: em dash in ${key}`);
  if (!p.bio) warn(`${p.id}: empty bio`);
}
for (const q of outQuotes) {
  if (q.personId && !seenIds.has(q.personId)) fail(`quote ${q.id}: unknown person ${q.personId}`);
  if (q.organizationId && !orgs.has(q.organizationId)) fail(`quote ${q.id}: unknown organization ${q.organizationId}`);
  if (EM_DASH.test(q.context ?? '')) warn(`quote ${q.id}: em dash in context (left as is if quoting a source)`);
}

// ---------- audit report ----------
function mdEscape(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}
const statusLabel = {
  'verified-exact': 'Documented, matches the mockup',
  'verified-minor-variance': 'Documented, small punctuation or capitalization change',
  'documented-different-wording': 'Documented, but the words differ from the mockup',
  unverified: 'Could not be documented',
  misattributed: 'Misattributed',
};
const lines = [];
lines.push('# Quote audit for the approved mockups', '');
lines.push('Generated by `node scripts/build-catalog.mjs` from the fact-checked research in `research/`.', '');
lines.push('Every line printed on an approved concept mockup was checked against acceptable sources (see `research/README.md`).');
lines.push('The site only offers documented quotes. Where a mockup shows different or undocumented wording, the artwork should be corrected before production.', '');
const needsAction = audit.filter((r) => r.status !== 'verified-exact');
lines.push('## Mockups that need attention', '');
if (!needsAction.length) lines.push('None.', '');
else {
  lines.push('| Person | Printed on mockup | Finding | Documented wording | Notes |', '|---|---|---|---|---|');
  for (const r of needsAction) lines.push(`| ${mdEscape(r.name)} | ${mdEscape(r.printed)} | ${mdEscape(statusLabel[r.status] ?? r.status)} | ${mdEscape(r.documented)} | ${mdEscape(r.notes)} |`);
  lines.push('');
}
lines.push('## All approved mockups', '');
lines.push('| Person | Printed on mockup | Finding | Featured quote in the catalog |', '|---|---|---|---|');
for (const r of audit) {
  const fq = r.featuredQuoteId ? quotes.get(r.featuredQuoteId) : undefined;
  lines.push(`| ${mdEscape(r.name)} | ${mdEscape(r.printed)} | ${mdEscape(statusLabel[r.status] ?? r.status)} | ${fq ? mdEscape(fq.text) + ` ([source](${fq.sourceUrl}))` : 'None'} |`);
}
lines.push('');
const ownerSupplied = outQuotes.filter((q) => q.ownerSupplied);
lines.push('## Starter quotes supplied in the brief', '');
lines.push(ownerSupplied.length ? 'These are kept because the brief supplied them, but the fact-check could not fully confirm them at the cited source:' : 'All starter quotes from the brief were confirmed or replaced by documented wording.');
for (const q of ownerSupplied) lines.push(`- ${mdEscape(q.text)} (${q.personId ?? q.organizationId}), ${q.sourceUrl}`);
lines.push('');
lines.push('## Rejected during fact-checking', '');
if (!rejectedAll.length) lines.push('None.');
for (const r of rejectedAll) {
  const owner = r.personId ?? r.organizationId;
  const restored = (r.id && quotes.has(r.id)) || [...quotes.values()].some((q) => (q.personId ?? q.organizationId) === owner && normalizeText(q.text) === normalizeText(r.text));
  lines.push(`- ${mdEscape(owner ?? '')}: "${mdEscape(r.text ?? '')}". ${mdEscape(r.reason ?? '')}${restored ? ' **Restored:** confirmed later in a browser check; see research/overrides.json.' : ''}`);
}
lines.push('');
const noted = outPeople.filter((p) => p.mockupNote);
lines.push('## Notes shown on the site next to concept mockups', '');
if (!noted.length) lines.push('None.');
for (const p of noted) lines.push(`- ${mdEscape(p.displayName)}: ${mdEscape(p.mockupNote)}`);
lines.push('');
lines.push('## Catalog totals', '');
lines.push(`- People: ${outPeople.length} (${bhPeople.length} Black History, ${d9People.length} Divine Nine founders)`);
lines.push(`- Quotes: ${outQuotes.filter((q) => q.type !== 'organization-slogan').length} personal quotes and excerpts, ${outQuotes.filter((q) => q.type === 'organization-slogan').length} organization slogans`);
lines.push(`- Portraits: ${outPeople.filter((p) => p.portrait).length}`);
lines.push('');

// ---------- output ----------
console.log(`people ${outPeople.length} (BH ${bhPeople.length}, D9 ${d9People.length}); quotes ${outQuotes.length}; portraits ${outPeople.filter((p) => p.portrait).length}`);
console.log(`inputs: ${quoteFiles.length} quote files, ${rosterFiles.length} roster files, ${manifest.length} portraits`);
for (const w of warnings) console.warn('warning:', w);
if (errors.length) {
  for (const e of errors) console.error('error:', e);
  console.error(`\n${errors.length} error(s). Catalog not written.`);
  process.exit(1);
}
if (dryRun) {
  console.log('Dry run: nothing written.');
} else {
  const write = (file, data) => fs.writeFileSync(rel(file), JSON.stringify(data, null, 2) + '\n');
  write('src/data/catalog/people.json', outPeople);
  write('src/data/catalog/quotes.json', outQuotes);
  write('src/data/catalog/organizations.json', orgList);
  fs.mkdirSync(rel('docs'), { recursive: true });
  fs.writeFileSync(rel('docs/quote-audit.md'), lines.join('\n'));
  console.log('Wrote src/data/catalog/{people,quotes,organizations}.json and docs/quote-audit.md');
}

/*
 * research/overrides.json (optional):
 * {
 *   "people": { "<personId>": { "role": "...", "bio": "..." } },
 *   "quotes": { "<quoteId>": { "text": "..." }, "<quoteIdToRemove>": null }
 * }
 */
