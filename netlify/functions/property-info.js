// property-info.js — the public property info page, lothq.com/info.
//
// POST { q }   → { results: [{ id, name, place }] }
//   Search by name or address (2+ characters), at most 8 results, and only
//   properties switched on for the info page (info_public). Never the whole list.
//
// POST { id }  → { property: {...} }
//   Everything the info page shows for one property. Works for any property,
//   shown in search or not, so a sticker link keeps working.
//
// Shows only what a visitor at the lot needs: name, address, what kind of
// parking it has, the parking rules, links to the right pages, and who to call
// if a vehicle was towed. No residents, plates, permits or prices.

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(statusCode, body) {
  return { statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) };
}
async function sb(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  return res.json();
}
// "2445 W 1680 N, Provo, UT 84601" → "Provo, UT"
function place(address) {
  const a = String(address || '').trim();
  const m = a.match(/,\s*([^,]+?),?\s+([A-Z]{2})\b/);
  return m ? `${m[1].trim()}, ${m[2]}` : a;
}
// The info page columns may not exist yet (supabase-property-info.sql not run)
const missingColumn = e => /info_public|info_tow_contact|42703|PGRST204/.test(String(e && e.message));

async function search(q) {
  const term = encodeURIComponent('*' + q + '*');
  const rows = await sb(`properties?info_public=eq.true&or=(name.ilike.${term},address.ilike.${term})&select=id,name,address&order=name&limit=8`);
  return rows.map(p => ({ id: p.id, name: p.name, place: place(p.address) }));
}

async function details(id) {
  let rows;
  try { rows = await sb(`properties?id=eq.${id}&select=*&limit=1`); }
  catch (e) { if (!missingColumn(e)) throw e; rows = await sb(`properties?id=eq.${id}&select=*&limit=1`); }
  const p = rows && rows[0];
  if (!p) return null;
  const feats = p.features || {};

  // How residents get permits
  let login = 'email';                                   // LotHQ Login (permits belong to people)
  if (p.property_type === 'self') login = 'none';        // handled by the property office
  const units = await sb(`property_units?property_id=eq.${p.id}&select=id&limit=1`).catch(() => []);
  if (login !== 'none' && Array.isArray(units) && units.length) login = 'unit';

  // Pay to Park: on when it isn't switched off and the property has a code and rates
  const rates = Array.isArray(p.transient_rates) ? p.transient_rates : [];
  const payToPark = feats.pay_to_park !== false && !!p.park_code && rates.length > 0;

  // Guest passes: on for the property and at least one active pass type set up
  let guestPasses = false;
  if (p.guest_passes_enabled) {
    const types = await sb(`guest_pass_types?property_id=eq.${p.id}&active=eq.true&select=id&limit=1`).catch(() => []);
    guestPasses = Array.isArray(types) && types.length > 0;
  }

  // Who enforces parking here
  let companies = [];
  try {
    const en = await sb(`enforcement_assignments?property_id=eq.${p.id}&select=company`);
    companies = [...new Set((en || []).map(r => String(r.company || '').trim()).filter(Boolean))];
  } catch { /* table not there yet */ }

  // Parking rules: the property's Parking Terms (first placement that's switched on)
  const { termsFor } = require('./lib/terms');
  let terms = null;
  for (const placement of ['resident_vehicle', 'signup', 'pay', 'guest']) {
    const t = await termsFor(p.id, placement);
    if (t && t.required) { terms = { title: t.title || 'Parking Terms', body: t.body || '', rules: t.rules || '' }; break; }
  }

  return {
    id: p.id,
    name: p.name,
    address: (p.address || '').trim(),
    place: place(p.address),
    word: String(p.space_word || 'Unit').trim() || 'Unit',
    login,
    payToPark,
    parkCode: payToPark ? p.park_code : null,
    guestPasses,
    towContact: String(p.info_tow_contact || '').trim(),
    enforcement: companies,
    terms,
  };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });
  let body;
  try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Invalid request' }); }
  try {
    if (body.id) {
      if (!UUID_RE.test(String(body.id))) return reply(404, { error: 'Property not found.' });
      const property = await details(body.id);
      return property ? reply(200, { property }) : reply(404, { error: 'Property not found.' });
    }
    const q = String(body.q || '').replace(/[^\p{L}\p{N}\s'&.#-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (q.length < 2) return reply(200, { results: [] });
    try { return reply(200, { results: await search(q) }); }
    catch (e) { if (missingColumn(e)) return reply(200, { results: [] }); throw e; }
  } catch (err) {
    console.error('property-info failed:', err.message);
    return reply(500, { error: 'This page is unavailable right now. Please try again.' });
  }
};
