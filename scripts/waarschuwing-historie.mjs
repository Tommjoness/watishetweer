import { EPOCH, UUR, JOB_MS, REQUEST_MS, METADATA_MAX, MARKER, UITKOMSTEN, PROTOCOL_FILES } from "./waarschuwing-responscontrole.mjs";

export const REPO = "Tommjoness/watishetweer";
export const REPO_ID = 1308747380;
export const WORKFLOW_ID = 334589964;
export const WORKFLOW_PATH = ".github/workflows/production-smoke.yml";
const sha = v => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
const int = v => Number.isSafeInteger(v) && v > 0;
export class ProtocolFout extends Error {}
const eis = (ok, code) => { if (!ok) throw new ProtocolFout(code); };
const foutCode = e => e instanceof ProtocolFout ? e.message : "metadata_onbetrouwbaar";
export const tijd = v => { const t = Date.parse(v); eis(Number.isFinite(t), "tijd_ongeldig"); return t; };
export const vak = run => Math.floor((tijd(run.created_at) - 17 * 60000) / UUR);
export const vakeinde = run => (vak(run) + 1) * UUR + 17 * 60000;

function duid403(headers) {
  const limiet = headers.get("x-ratelimit-limit");
  const resterend = headers.get("x-ratelimit-remaining");
  const coreNul = headers.get("x-ratelimit-resource") === "core"
    && typeof limiet === "string" && /^[1-9][0-9]{0,15}$/.test(limiet)
    && Number.isSafeInteger(Number(limiet)) && resterend === "0";
  return {
    quotum403: coreNul ? "core_nul" : "onbekend",
    retryAfter403: headers.has("retry-after") ? "aanwezig" : "onbekend"
  };
}

export function controleerMetadataToken(token) {
  eis(typeof token === "string" && /^[A-Za-z0-9._~+/-]+=*$/.test(token) && !/[^!-~]/.test(token), "metadata_token_config");
}

export function publiekeApi({ token, fetcher = fetch, nu = Date.now, deadline = Infinity, verbruikt = 0, bijPoging = () => {} } = {}) {
  let aantal = verbruikt;
  let ontvangen = 0, geldig = 0;
  const quota = [];
  let aanwijzingen403;
  return { get aantal() { return aantal; }, get ontvangen() { return ontvangen; }, get geldig() { return geldig; },
    get aanwijzingen403() { return aanwijzingen403; }, quota, async get(pad) {
    eis(/^\/(actions\/runs\/\d+|actions\/runs\/\d+\/attempts\/1\/jobs\?per_page=100&page=1|actions\/workflows\/334589964\/runs\?per_page=100&page=[12]|git\/trees\/[a-f0-9]{40}\?recursive=1|compare\/[a-f0-9]{40}\.\.\.[a-f0-9]{40}|git\/ref\/heads\/main)$/.test(pad), "api_pad");
    const url = new URL(`https://api.github.com/repos/${REPO}${pad}`);
    eis(url.origin === "https://api.github.com" && url.pathname.startsWith(`/repos/${REPO}/`), "api_pad");
    controleerMetadataToken(token);
    eis(aantal < METADATA_MAX && nu() + REQUEST_MS < deadline, "metadata_budget");
    aantal++;
    // Schrijf de gereserveerde poging vóór fetch. Bij schrijffalen is aantoonbaar
    // niets verstuurd; de finally-registratie kan dan de werkelijke nul bewaren.
    try { bijPoging(); } catch (e) { aantal--; throw e; }
    // Alleen de vaste GitHub-origin ontvangt de header. Geen redirect of retry.
    let r;
    try { r = await fetcher(url.href, {
      redirect: "error", credentials: "omit", signal: AbortSignal.timeout(REQUEST_MS),
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }
    }); } catch { throw new ProtocolFout("metadata_transport"); }
    ontvangen++;
    if (r.status === 403) aanwijzingen403 = duid403(r.headers);
    eis(r.status === 200, `metadata_http_${r.status}`);
    const rawLimiet = r.headers.get("x-ratelimit-limit"), rawResterend = r.headers.get("x-ratelimit-remaining");
    eis(typeof rawLimiet === "string" && /^\d+$/.test(rawLimiet) && typeof rawResterend === "string" && /^\d+$/.test(rawResterend), "metadata_quota_vorm");
    const limiet = Number(rawLimiet);
    const resterend = Number(rawResterend);
    eis(r.headers.get("x-ratelimit-resource") === "core" && Number.isSafeInteger(limiet)
      && limiet > 0 && r.headers.has("x-ratelimit-remaining") && Number.isSafeInteger(resterend) && resterend >= 0, "metadata_quota");
    quota.push({ limiet, resterend });
    eis(resterend >= METADATA_MAX - aantal, "metadata_quota_onvoldoende");
    let tekst;
    try { tekst = await r.text(); } catch { throw new ProtocolFout("metadata_transport"); }
    eis(Buffer.byteLength(tekst) <= 4 * 1024 * 1024, "metadata_omvang");
    let data;
    try { data = JSON.parse(tekst); } catch { throw new ProtocolFout("metadata_json"); }
    geldig++;
    return { data, volgende: /rel="next"/.test(r.headers.get("link") || "") };
  } };
}

export function identiteit(r) {
  eis(r && int(r.id) && int(r.run_number) && int(r.run_attempt)
    && r.repository?.id === REPO_ID && r.head_repository?.id === REPO_ID
    && r.workflow_id === WORKFLOW_ID && r.path === WORKFLOW_PATH
    && ["push", "schedule", "workflow_dispatch"].includes(r.event)
    && sha(r.head_sha) && r.head_commit?.id === r.head_sha && sha(r.head_commit?.tree_id), "run_identiteit");
  tijd(r.created_at);
  return r;
}
export function contextControle(run, env, lokaal) {
  identiteit(run);
  eis(lokaal && Object.keys(lokaal.blobs || {}).length === PROTOCOL_FILES.length
    && PROTOCOL_FILES.every(p => sha(lokaal.blobs[p])), "lokale_provenance");
  eis(env.GITHUB_REPOSITORY === REPO && Number(env.GITHUB_REPOSITORY_ID) === REPO_ID
    && run.id === Number(env.GITHUB_RUN_ID) && run.run_attempt === Number(env.GITHUB_RUN_ATTEMPT)
    && run.head_sha === env.GITHUB_SHA && run.head_sha === lokaal.sha
    && run.head_commit.tree_id === lokaal.tree && run.event === env.GITHUB_EVENT_NAME
    && `refs/heads/${run.head_branch}` === env.GITHUB_REF, "context_identiteit");
  return run.event === "schedule" && run.head_branch === "main" && run.run_attempt === 1;
}

function record(run, jobs, volgende, current, blobs) {
  eis(!volgende && jobs && Number.isSafeInteger(jobs.total_count) && jobs.total_count <= 100
    && jobs.jobs?.length === jobs.total_count, "jobs_onvolledig");
  const kandidaten = jobs.jobs.filter(j => j.name === "production-contract");
  eis(kandidaten.length === 1, "job_identiteit");
  const j = kandidaten[0];
  eis(j.run_id === run.id && j.run_attempt === 1 && j.head_sha === run.head_sha && j.status === "completed", "attempt1_onvolledig");
  const start = tijd(j.started_at), eind = tijd(j.completed_at);
  eis(start >= tijd(run.created_at) && eind >= start && eind - start <= JOB_MS
    && eind < vakeinde(run) && eind < tijd(current.created_at), "historie_actualiteit");
  eis(blobs, "protocol_onbekend");
  const stappen = j.steps;
  eis(Array.isArray(stappen) && stappen.every(s => int(s.number))
    && new Set(stappen.map(s => s.number)).size === stappen.length, "stappen_ontbreken_of_dubbel");
  const markers = stappen.filter(s => s.name.startsWith(MARKER));
  eis(markers.length === 5 && new Set(markers.map(s => s.name)).size === 5, "markers_vorm");
  const compleet = markers.find(s => s.name === MARKER + "observation-complete");
  eis(compleet?.status === "completed" && compleet.conclusion === "success", "observatie_onvolledig");
  const actief = [];
  for (const naam of UITKOMSTEN) {
    const s = markers.find(m => m.name === MARKER + naam);
    eis(s?.status === "completed" && ["success", "skipped"].includes(s.conclusion), "marker_ongeldig");
    if (s.conclusion === "success") actief.push(s);
  }
  eis(actief.length === 1, "marker_uniciteit");
  for (const s of [compleet, ...actief]) {
    eis(tijd(s.started_at) >= start && tijd(s.completed_at) >= tijd(s.started_at)
      && tijd(s.completed_at) <= eind, "marker_tijd");
  }
  eis(tijd(compleet.completed_at) <= tijd(actief[0].started_at), "marker_volgorde");
  const collector = stappen.filter(s => s.name === "Controleer exacte productie, routes, redirects en API-contracten");
  eis(collector.length === 1 && collector[0].status === "completed"
    && ["success", "failure"].includes(collector[0].conclusion)
    && collector[0].number < compleet.number && compleet.number < actief[0].number
    && tijd(collector[0].started_at) >= start
    && tijd(collector[0].completed_at) >= tijd(collector[0].started_at)
    && tijd(collector[0].completed_at) <= eind
    && tijd(collector[0].completed_at) <= tijd(compleet.started_at), "collector_provenance");
  const uitkomst = actief[0].name.slice(MARKER.length);
  if (uitkomst === "healthy") {
    eis(j.conclusion === "success", "herstel_job");
    const namen = ["Controleer de verwachte productie-SHA", "Initialiseer begrensde waarschuwingsmonitor",
      collector[0].name, "Controleer exact live sitemapcontract", "Classificeer respons en controleer geplande historie",
      "Canarie geen live Open-Meteo", "Controle geen live Open-Meteo"];
    let laatstNummer = 0, laatstTijd = start;
    for (const naam of namen) {
      const bewijs = stappen.filter(s => s.name === naam);
      const s = bewijs[0];
      eis(bewijs.length === 1 && s.status === "completed" && s.conclusion === "success"
        && s.number > laatstNummer && s.number < compleet.number, "herstel_stap");
      const begin = tijd(s.started_at), klaar = tijd(s.completed_at);
      eis(begin >= laatstTijd && klaar >= begin && klaar <= tijd(compleet.started_at), "herstel_staptijd");
      laatstNummer = s.number;
      laatstTijd = klaar;
    }
  }
  return { uitkomst, runId: run.id, runNumber: run.run_number, vak: vak(run) };
}

export async function beoordeelHistorie({ api, run, resultaat, lokaal, nu = Date.now }) {
  const rood = code => ({ status: "monitor_onbekend", rood: true, code, reeks: null, publiceerbaar: false });
  if (["hard", "unknown"].includes(resultaat.uitkomst) || !resultaat.compleet) return rood("respons_rood");
  try {
    eis(run.event === "schedule" && run.head_branch === "main" && run.run_attempt === 1, "geen_bijdrage");
    eis(nu() >= resultaat.gemetenOp && resultaat.gemetenOp >= tijd(run.run_started_at)
      && nu() < vakeinde(run) && nu() < tijd(run.run_started_at) + JOB_MS, "huidige_actualiteit");
    const lijstPad = p => `/actions/workflows/${WORKFLOW_ID}/runs?per_page=100&page=${p}`;
    const eerste = await api.get(lijstPad(1));
    let alles = [...eerste.data.workflow_runs];
    let volgende = eerste.volgende;
    const genoeg = () => alles.some(r => r.id === run.id)
      && (resultaat.uitkomst === "healthy" || alles.filter(r => r.run_number < run.run_number && r.event === "schedule").length >= 2);
    if (!genoeg() && volgende) { const p = await api.get(lijstPad(2)); alles.push(...p.data.workflow_runs); volgende = p.volgende; }
    eis(alles.length > 0 && new Set(alles.map(r => r.id)).size === alles.length, "snapshot_dubbel");
    // Valideer incrementeel tot het werkelijk benodigde H-anker of twee D's.
    // Een irrelevant retentiegat vóór een bewezen resetanker is geen nieuw gat.
    const controleerPrefix = id => {
      const index = alles.findIndex(r => r.id === id);
      eis(index >= 0, "huidige_grens");
      const prefix = alles.slice(0, index + 1);
      prefix.forEach(identiteit);
      eis(new Set(prefix.map(r => r.run_number)).size === prefix.length, "runnummer_dubbel");
      eis(prefix.every((r, i) => i === 0 || prefix[i - 1].run_number === r.run_number + 1), "runnummer_gat");
    };
    controleerPrefix(run.id);
    eis(!alles.some(r => r.event === "schedule" && r.run_number > run.run_number), "nieuwere_schedule");
    const huidig = alles.find(r => r.id === run.id);
    eis(huidig?.run_number === run.run_number && huidig.head_sha === run.head_sha, "huidige_grens");
    const vorige = alles.filter(r => r.event === "schedule" && r.run_number < run.run_number).slice(0, 2);
    let reeks = 1, anker = null, historieFout = null;
    try {
    if (resultaat.uitkomst === "upstream") {
      for (let i = 0; i < 2; i++) {
        const r = vorige[i];
        eis(r && r.head_branch === "main" && vak(r) === vak(run) - i - 1, "gepland_vak_ontbreekt");
        controleerPrefix(r.id);
        let compatibel = r.head_sha === lokaal.sha;
        if (compatibel) eis(r.head_commit.tree_id === lokaal.tree, "commit_tree_identiteit");
        if (!compatibel) {
          const c = (await api.get(`/compare/${r.head_sha}...${lokaal.sha}`)).data;
          eis(c.base_commit?.sha === r.head_sha && c.merge_base_commit?.sha === r.head_sha && ["ahead", "identical"].includes(c.status), "main_afstamming");
          const tree = (await api.get(`/git/trees/${r.head_commit.tree_id}?recursive=1`)).data;
          eis(tree.sha === r.head_commit.tree_id && tree.truncated === false && Array.isArray(tree.tree), "tree_onvolledig");
          compatibel = Object.entries(lokaal.blobs).every(([pad, hash]) =>
            tree.tree.filter(e => e.path === pad && e.type === "blob" && e.sha === hash).length === 1);
        }
        const jobs = await api.get(`/actions/runs/${r.id}/attempts/1/jobs?per_page=100&page=1`);
        const bewijs = record(r, jobs.data, jobs.volgende, i === 0 ? run : vorige[i - 1], compatibel);
        if (bewijs.uitkomst === "healthy") { anker = bewijs.runId; break; }
        eis(bewijs.uitkomst === "upstream", "voorganger_onbekend_of_hard");
        reeks++;
      }
      eis(anker || reeks === 3, "bootstrap_onbekend");
    }
    } catch (e) { historieFout = foutCode(e); }
    // Detecteer verschoven pagina's/instroom en veranderde attempt/main vóór publicatie.
    const opnieuw = (await api.get(`/actions/runs/${run.id}`)).data;
    identiteit(opnieuw);
    eis(opnieuw.id === run.id && opnieuw.run_attempt === 1 && opnieuw.head_sha === run.head_sha && opnieuw.run_number === run.run_number
      && opnieuw.created_at === run.created_at && opnieuw.head_branch === "main" && opnieuw.event === "schedule"
      && opnieuw.head_commit.tree_id === run.head_commit.tree_id, "run_veranderd");
    const grens = await api.get(lijstPad(1));
    const fingerprint = a => JSON.stringify(a.map(r => [r.id, r.run_number, r.event, r.head_sha, r.created_at]));
    eis(fingerprint(grens.data.workflow_runs) === fingerprint(eerste.data.workflow_runs), "snapshot_veranderd");
    const main = (await api.get("/git/ref/heads/main")).data;
    eis(main.object?.type === "commit" && main.object.sha === run.head_sha && nu() < vakeinde(run) && nu() < tijd(run.run_started_at) + JOB_MS, "main_of_vak_veranderd");
    if (historieFout) return { ...rood(historieFout), publiceerbaar: true };
    return resultaat.uitkomst === "healthy"
      ? { status: "respons_gezond_waargenomen", rood: false, code: "resetanker", reeks: 0, anker: run.id, publiceerbaar: true }
      : { status: reeks === 3 ? "herhaalde_degradatie" : "respons_gedegradeerd_waargenomen",
        rood: reeks === 3, code: reeks === 3 ? "drie_geplande_vensters" : "upstream_waarschuwing", reeks, anker, publiceerbaar: true };
  } catch (e) { return rood(foutCode(e)); }
}
