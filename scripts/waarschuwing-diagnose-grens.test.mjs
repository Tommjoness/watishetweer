/* Netwerkloze grensproeven: echte Pages Function, vooraf gevulde oude cache. */
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/waarschuwingen.js';
import { _intern, metEdgeCache } from '../lib/cloudflare-edge-cache.mjs';
import { valideerWaarschuwingDiagnose as valideer, ONBEKENDE_DIAGNOSE } from '../lib/waarschuwing-diagnose.mjs';

export async function controleerDiagnoseGrens(bestaandeHeaders) {
  const H = 'X-WIW-Waarschuwing-Pad';
  const goed = 'compat; klasse=ok; compat=ok; land=query';
  // Alle twintig oorspronkelijke reproducties, daarna aanvullende tegenproeven.
  const gevallen = [
    [null, 'onbekend'], ['', 'onbekend'], ['onzin; klasse=ok', 'ongeldig'],
    ['compat', 'ongeldig'], ['klasse=ok', 'ongeldig'], ['compat; klasse=gezond', 'ongeldig'],
    ['compat; klasse=ok; klasse=upstream_timeout', 'ongeldig'], ['compat; atom; klasse=ok', 'ongeldig'],
    ['compat; klasse=ok; geheim=interne_fouttekst', 'ongeldig'],
    ['compat; klasse=ok; compat=ok; compat=upstream_timeout', 'ongeldig'],
    ['compat; klasse=ok; compat=onzin', 'ongeldig'], ['compat; klasse=ok; land=onzin', 'ongeldig'],
    ['geen; klasse=upstream_http_999; compat=upstream_http_999', 'ongeldig'],
    ['compat; klasse=ok; compat=', 'ongeldig'], ['   ', 'onbekend'],
    ['compat; klasse=ok; lat=52.3702', 'ongeldig'], ['a'.repeat(201), 'ongeldig'],
    [goed, goed],
    ['atom; klasse=upstream_timeout; compat=upstream_timeout; atom=ok; land=query'],
    [ONBEKENDE_DIAGNOSE, ONBEKENDE_DIAGNOSE],
    ['compat; klasse=ok; land=query', 'ongeldig'],
    ['compat; klasse=ok; compat=upstream_timeout; land=query', 'ongeldig'],
    ['compat; klasse=ok; compat=ok; feedcache=verwerkingsfout; land=query', 'ongeldig'],
    ['atom; klasse=ok; compat=upstream_timeout; atom=ok; land=query', 'ongeldig'],
    ['atom; klasse=upstream_timeout; compat=upstream_timeout; atom=lopend; land=query', 'ongeldig'],
    ['feedcache_vers; klasse=ok; feedcache=stale; land=query', 'ongeldig'],
    ['nws; klasse=ok; nws=ok; compat=ok; land=query', 'ongeldig'],
    ['geen; klasse=upstream_timeout; compat=upstream_timeout; atom=ok; land=query', 'ongeldig'],
    ['geen_bron; klasse=ok', 'ongeldig'],
    ['land_onbekend; klasse=ok; nominatim=upstream_timeout; land=nominatim_fout', 'ongeldig'],
    ['compat; klasse=ok; compat=ok; land=nominatim', 'ongeldig'],
    ['compat; klasse=ok; compat=ok; nominatim=ok; land=query', 'ongeldig'],
    ['onbekend; klasse=ok', 'ongeldig'], ['intern; klasse=ok', 'ongeldig'],
    ['intern; klasse=verwerkingsfout; nws=ok; compat=ok; land=query', 'ongeldig'],
    ['methode_niet_toegestaan; klasse=ok', 'ongeldig'],
    ['compat; klasse=ok; compat=ok; land=query; land=query', 'ongeldig'],
    ['compat; klasse=ok; compat=ok; land=query;', 'ongeldig'],
    ['compat; klasse=ok; compat=ok; land=query; __proto__=ok', 'ongeldig'],
    [goed + ', ' + goed, 'ongeldig'],
    [goed.replace('; ', ';' + ' '.repeat(200 - goed.length + 1))],
    [goed.replace('; ', ';' + ' '.repeat(201 - goed.length + 1)), 'ongeldig'],
    ['geen; klasse=upstream_http_200; compat=upstream_http_200; atom=upstream_timeout; land=query', 'ongeldig'],
    ['x', 'ongeldig']
  ].map(([waarde, log = waarde]) => ({waarde, log}));
  const fouten = ['upstream_timeout', 'upstream_netwerk', 'upstream_ongeldig', 'upstream_http_100',
    'upstream_http_302', 'upstream_http_400', 'upstream_http_599', 'verwerkingsfout'];
  const geldig = new Set([...bestaandeHeaders, goed, ONBEKENDE_DIAGNOSE]);
  // Voltooide/verloren hedges mogen een geldige compat-response niet ongeldig maken.
  for (const atom of ['lopend', 'cache', 'ok', ...fouten]) {
    geldig.add('compat; klasse=' + (atom === 'verwerkingsfout' ? atom : 'ok') + '; compat=ok; atom=' + atom + '; land=query');
  }
  for (const compat of [...fouten, 'upstream_te_laat']) {
    for (const atom of ['ok', 'cache', ...fouten]) {
      const klasse = [compat, atom].includes('verwerkingsfout') ? 'verwerkingsfout' : compat;
      geldig.add((['ok', 'cache'].includes(atom) ? 'atom' : 'geen') + '; klasse=' + klasse + '; compat=' + compat + '; atom=' + atom + '; land=query');
    }
  }
  for (const h of [...geldig]) {
    geldig.add(h.replace(/^[^;]+; klasse=[^;]+/, 'intern; klasse=verwerkingsfout'));
  }
  for (const waarde of geldig) gevallen.push({waarde, log:waarde});
  const origineel = {fetch:globalThis.fetch, log:console.log};
  let records = [], fetches = 0, writes = 0, achtergrond = 0;
  globalThis.fetch = async () => { fetches++; throw new Error('Geen netwerk in grensproef'); };
  console.log = r => records.push(r);
  try {
    for (const {waarde, log} of gevallen) {
      records = [];
      const verwacht = ['onbekend', 'ongeldig'].includes(log) ? ONBEKENDE_DIAGNOSE : waarde;
      assert.deepEqual(valideer(waarde), {header:verwacht, log}, String(waarde));
      const request = new Request('https://example.invalid/api/waarschuwingen?lat=52.3702&lon=4.8952&land=NL');
      const body = '{"bron":"MeteoAlarm","dekking":true,"lijst":[]}';
      const headers = new Headers({'Content-Type':'application/json', 'Cache-Control':'public, max-age=600',
        'Cloudflare-CDN-Cache-Control':'s-maxage=600, stale-while-revalidate=1800'});
      if (waarde !== null) headers.set(H, waarde);
      const entry = new Response(body, {headers});
      const map = new Map([['https://example.invalid/api/waarschuwingen?__wiw_cache=v2&lat=52.3702&lon=4.8952&land=NL', entry]]);
      const cache = {async match(req) {return map.get(req.url)?.clone();}, async put() {writes++;}};
      const response = await onRequest({request, env:{}, cache, waitUntil() {achtergrond++;}});
      assert.equal(response.headers.get(H), verwacht, String(waarde));
      assert.equal(response.headers.get('X-WIW-Edge-Cache'), 'HIT');
      assert.equal(response.status, 200);
      assert.equal(await response.text(), body);
      assert.equal(response.headers.get('Cache-Control'), 'public, max-age=0, must-revalidate');
      assert.equal(response.headers.get('Cloudflare-CDN-Cache-Control'), headers.get('Cloudflare-CDN-Cache-Control'));
      assert.deepEqual([...entry.headers], [...headers], 'opgeslagen entry ongewijzigd');
      assert.equal(records.length, 1, 'geen nieuw bronrecord');
      assert.equal(records[0].event, 'wiw_api_request');
      assert.equal(records[0].request_id, response.headers.get('X-WIW-Request-ID'));
      assert.equal(records[0].waarschuwing_pad, log);
      assert.equal(_intern.observabilityRecord('waarschuwingen', request, entry, 'HIT', 0, 'test', 1).waarschuwing_pad, log);
    }
    const dubbel = new Headers();
    dubbel.append(H, goed); dubbel.append(H, goed);
    assert.equal(valideer(dubbel.get(H)).log, 'ongeldig', 'dubbele HTTP-headerwaarden');
    // Gemeenschappelijke afronding werkt ook zonder HIT en raakt andere routes niet.
    for (const route of ['waarschuwingen', 'neerslag', 'plaatsnaam', 'forecast']) {
      records = [];
      const request = new Request('https://example.invalid/api/' + route);
      const response = await metEdgeCache({request}, route, async () => new Response('{}', {status:503, headers:{[H]:'onzin; klasse=ok'}}));
      assert.equal(response.status, 503);
      assert.equal(await response.text(), '{}');
      assert.equal(response.headers.get(H), route === 'waarschuwingen' ? ONBEKENDE_DIAGNOSE : 'onzin; klasse=ok');
      assert.equal(records.length, 1);
      assert.equal(records[0].waarschuwing_pad, route === 'waarschuwingen' ? 'ongeldig' : undefined);
    }
    assert.equal(fetches, 0); assert.equal(writes, 0); assert.equal(achtergrond, 0);
  } finally {globalThis.fetch = origineel.fetch; console.log = origineel.log;}
  console.log('waarschuwing-diagnose-grens: ' + gevallen.length + ' cache-HIT-proeven; 20 oorspronkelijke reproducties, duplicaten, consistentie, 200/201 tekens; geldige snapshots exact behouden; 0 fetches/writes/achtergrondtaken');
}
