// Test de bout en bout : charge client/Croisement deces.html dans un navigateur headless, dépose un CSV construit à partir
// du fichier d'essai (40 décès réels + 1 personne fictive) et vérifie le résultat.
// Le catalogue et le fichier des oppositions de data.gouv.fr sont simulés, pour que le test ne dépende pas du réseau ;
// « node ui.mjs live » vérifie à part que le vrai catalogue est lisible.
// Usage : node ui.mjs [chrome|firefox|live]. Navigateur : variable BROWSER_PATH, sinon emplacements
// habituels (Edge ou Chrome sous Windows et macOS, chromium / google-chrome / firefox dans le PATH).
import puppeteer from 'puppeteer-core';
import { execSync } from 'child_process';
import { readFileSync, writeFileSync, existsSync, rmSync, utimesSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, 'fixtures', 'deces-2026-m08.txt');
const csvPath = join(here, 'fixtures', 'personnes.csv');
const pageUrl = pathToFileURL(join(here, '..', 'client', 'Croisement deces.html')).href;
const firefox = process.argv[2] === 'firefox';
const live = process.argv[2] === 'live';

const lines = readFileSync(fixture, 'utf8').split('\n').filter(l => l.length > 160);
const picked = lines.filter((_, i) => i % 997 === 996).slice(0, 40);
const rows = picked.map(l => {
  const [last, rest] = l.substring(0, 80).split('*');
  const d = l.substring(81, 89);
  return `${last};${rest.split('/')[0].split(' ')[0]};${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}`;
});
writeFileSync(csvPath, ['nom;prénom;date de naissance', ...rows, 'DUPONTEL;Arthurin;01/02/1950'].join('\n'));

// ---- data.gouv.fr simulé ----
const API = 'https://www.data.gouv.fr/api/1/datasets/fichier-des-personnes-decedees/';
const STATIC = 'https://static.data.gouv.fr/resources/fichier-des-personnes-decedees';
const OPP_URL = `${STATIC}/20261127-000000/fichier-opposition-deces-test.csv`;
const res = (title, url, filesize = 10_000_000) => ({ title, url, filesize });
const CATALOG = { resources: [
  res('deces-2025.txt', `${STATIC}/20260115-000000/deces-2025.txt`, 120_000_000),
  res('deces-2026-t1.txt', `${STATIC}/20260415-000000/deces-2026-t1.txt`),
  res('deces-2026-t2.txt', `${STATIC}/20260715-000000/deces-2026-t2.txt`),
  res('deces-2026-m05.txt', `${STATIC}/20260615-000000/deces-2026-m05.txt`), // couvert par t2 : écarté
  res('deces-2026-m07.txt', `${STATIC}/20260815-000000/deces-2026-m07.txt`),
  res('deces-2026-m08.txt', `${STATIC}/20260908-000000/deces-2026-m08.txt`),
  res('deces-2026-m09.txt', `${STATIC}/20261008-000000/deces-2025-m09.txt`), // mal nommé : écarté
  res('deces-2026-m10.txt', 'https://exemple.invalid/deces-2026-m10.txt'), // hors data.gouv.fr : écarté
  res('Fichier des oppositions à la publication des décès - Version du 20261127', OPP_URL, 100)
] };
// le premier décès de la liste fait l'objet d'une opposition (n° d'acte avec zéros initiaux, comme dans le vrai fichier)
const opposed = picked[0];
const OPP_CSV = '﻿Date de décès;Code du lieu de décès;Numéro d\'acte de décès\r\n'
  + `${opposed.substring(154, 162)};${opposed.substring(162, 167).trim()};00${opposed.substring(167, 176).trim()}\r\n`;
const stub = async (p) => {
  await p.setRequestInterception(true);
  p.on('request', r => {
    const u = r.url(), cors = { 'Access-Control-Allow-Origin': '*' };
    if (u === API) return r.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(CATALOG) });
    if (u === OPP_URL) return r.respond({ status: 200, contentType: 'text/csv', headers: cors, body: OPP_CSV });
    if (/^https?:/.test(u)) return r.respond({ status: 404, headers: cors, body: '' }); // aucun autre accès réseau
    return r.continue();
  });
};

const findBrowser = () => {
  if (process.env.BROWSER_PATH) return process.env.BROWSER_PATH;
  const env = process.env;
  const known = {
    win32: firefox
      ? [`${env.PROGRAMFILES}\\Mozilla Firefox\\firefox.exe`, `${env['PROGRAMFILES(X86)']}\\Mozilla Firefox\\firefox.exe`]
      : [`${env['PROGRAMFILES(X86)']}\\Microsoft\\Edge\\Application\\msedge.exe`, `${env.PROGRAMFILES}\\Microsoft\\Edge\\Application\\msedge.exe`,
         `${env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`, `${env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`],
    darwin: firefox
      ? ['/Applications/Firefox.app/Contents/MacOS/firefox']
      : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium'],
  }[process.platform] || [];
  const found = known.find(p => existsSync(p));
  if (found) return found;
  const names = firefox ? ['firefox'] : ['chromium', 'chromium-browser', 'google-chrome', 'microsoft-edge'];
  for (const n of names) {
    try { return execSync(`command -v ${n}`, { shell: '/bin/sh', stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}
  }
  throw new Error(`navigateur introuvable : indiquez son chemin dans BROWSER_PATH`);
};
const browser = await puppeteer.launch({
  executablePath: findBrowser(), protocolTimeout: 600000,
  ...(firefox ? { browser: 'firefox' } : { args: ['--no-sandbox'] })
});

let ok = true;
const check = (cond, msg) => { console.log(`${cond ? '✔' : '✘'} ${msg}`); ok = ok && cond; };
const waitFor = (p, fn, msg, timeout = 5000, arg) => p.waitForFunction(fn, { timeout }, arg).then(() => check(true, msg), () => check(false, msg));
console.log(`Navigateur : ${await browser.version()}`);

// ---- vrai catalogue data.gouv.fr (dépend du réseau) ----
if (live) {
  const p = await browser.newPage();
  await p.goto(pageUrl);
  await waitFor(p, () => /fichier\(s\)/.test(document.getElementById('remoteSummary').textContent), 'catalogue data.gouv.fr réel chargé', 30000);
  const summary = await p.$eval('#remoteSummary', e => e.textContent);
  check(/^[1-9]\d* fichier\(s\)/.test(summary), `fichiers sélectionnés : ${summary.split(',')[0]}`);
  await browser.close();
  process.exit(ok ? 0 : 1);
}

const page = await browser.newPage();
await stub(page);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
const hosts = new Set();
page.on('request', r => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol)) hosts.add(u.hostname); });

await page.goto(pageUrl);
await waitFor(page, () => /fichier\(s\)/.test(document.getElementById('remoteSummary').textContent), 'catalogue data.gouv.fr chargé', 30000);
const summary = await page.$eval('#remoteSummary', e => e.textContent);
check(summary.startsWith('5 fichier(s)'), `sélection : annuel, trimestriels puis mensuels postérieurs (${summary.split(',')[0]})`);
const remoteWarn = await page.$eval('#remoteWarn', e => e.textContent);
check(/deces-2026-m09\.txt ignoré/.test(remoteWarn), 'fichier mal nommé écarté et signalé');
check(/deces-2026-m10\.txt ignoré : il est hébergé hors de data\.gouv\.fr \(exemple\.invalid\)/.test(remoteWarn), 'fichier hébergé hors de data.gouv.fr écarté et signalé');

await (await page.$('#csvInput')).uploadFile(csvPath);
await page.waitForSelector('#csvInfo:not(.hidden)');
const mapping = await page.$$eval('#mapping select', s => Object.fromEntries(s.map(x => [x.id.slice(4), x.value])));
check(mapping.last === 'nom' && mapping.first === 'prénom' && mapping.birthDate === 'date de naissance', 'colonnes détectées');
check(await page.$eval('#dateFormat', s => s.options[0].text) === 'Automatique (JJ/MM/AAAA détecté)', 'format JJ/MM/AAAA détecté');

await page.click('input[name=src][value=local]');
await (await page.$('#localInput')).uploadFile(fixture);
await page.click('#run');
await page.waitForSelector('#results:not(.hidden), #runErr .err', { timeout: 600000 });
const runErr = await page.$eval('#runErr', e => e.textContent.trim());
check(!/Erreur/.test(runErr), `traitement sans erreur ${runErr ? '(' + runErr + ')' : ''}`);
const stats = await page.$$eval('#resStats .stat b', s => s.map(x => x.textContent.replace(/\s/g, '')));
check(stats[0] === '41', `41 personnes lues (${stats[0]})`);
check(stats[2] === '39', `39 correspondances fiables, le décès frappé d'opposition étant exclu (${stats[2]})`);
const fictive = await page.$$eval('#resTable tr', r => r.some(x => x.innerText.includes('DUPONTEL')));
check(!fictive, 'la personne fictive n\'est pas trouvée');
check(/Croisement terminé : 39 personne\(s\) trouvée\(s\) sur 41/.test(await page.$eval('#srStatus', e => e.textContent)), 'fin du croisement annoncée aux lecteurs d\'écran');

// date du décès le plus récent du fichier
const lastDeath = lines.map(l => l.substring(154, 162)).filter(d => /^\d{8}$/.test(d)).sort().pop();
const lastFr = `${lastDeath.slice(6, 8)}/${lastDeath.slice(4, 6)}/${lastDeath.slice(0, 4)}`;
check(stats[4] === lastFr, `décès connus jusqu'au ${lastFr} (${stats[4]})`);

// export du CSV enrichi : piloté par des commandes propres à Chromium
if (!firefox) {
  const downloads = join(here, 'fixtures', 'downloads');
  rmSync(downloads, { recursive: true, force: true });
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await page.click('#export');
  const exported = join(downloads, 'personnes-deces.csv');
  for (let t = 0; t < 50 && !existsSync(exported); t++) await new Promise(r => setTimeout(r, 100));
  const text = existsSync(exported) ? readFileSync(exported, 'utf8').replace(/^﻿/, '') : '';
  const out = await page.evaluate((t) => parseCsv(t, ';'), text);
  const head = out[0] || [];
  check(out.length === 42 && head.slice(0, 4).join(';') === 'nom;prénom;date de naissance;Score', `export : en-tête + 41 lignes (${out.length} lignes)`);
  const score = head.indexOf('Score');
  check(out.slice(1).filter(r => /^(0,(7[5-9]|[89]\d)|1,00)$/.test(r[score])).length === 39, 'export : 39 scores fiables, avec une virgule décimale pour Excel');
  const codeCols = ['Code lieu naissance', 'Code lieu décès', 'N° acte de décès'].map(h => head.indexOf(h));
  const codes = out.slice(1).flatMap(r => codeCols.map(k => r[k])).filter(Boolean);
  check(codes.length > 0 && codes.every(c => /^="0\d*"$/.test(c) || !/^0/.test(c)), `export : codes à zéro initial protégés pour Excel (${codes.filter(c => c.startsWith('=')).length} sur ${codes.length})`);
} else console.log('- export : non vérifié sous Firefox');

// fichier local de plus de 45 jours signalé
const stale = join(here, 'fixtures', 'ancien.txt');
writeFileSync(stale, lines.slice(0, 10).join('\n'));
const old = new Date(Date.now() - 100 * 86400000);
utimesSync(stale, old, old);
await (await page.$('#localInput')).uploadFile(stale);
await waitFor(page, () => /il y a \d+ jours/.test(document.getElementById('localWarn').textContent), 'fichier de plus de 45 jours signalé');

// le mode « fichier téléchargé » est mémorisé d'une ouverture à l'autre
const again = await browser.newPage();
await stub(again);
await again.goto(pageUrl);
const remembered = await again.evaluate(() => document.querySelector('input[name=src]:checked').value
  + (document.getElementById('localSrc').classList.contains('hidden') ? ' masqué' : ''));
check(remembered === 'local', `mode « fichier téléchargé » mémorisé (${remembered})`);
await again.close();

// lecteur CSV intégré : guillemets, séparateur et retour à la ligne dans un champ, CRLF, aller-retour export
const csvChecks = await page.evaluate(() => {
  const tricky = 'nom,"prénom, autres",date\r\n"D\'ARC","Jeanne ""la Pucelle""",06/01/1412\r\n"MARTIN","Jean\nPaul",01/02/1950\r\n\r\n';
  const rows = parseCsv(tricky, guessDelimiter(tricky)).filter(r => r.some(v => v.trim()));
  const again = parseCsv(toCsv(rows[0], rows.slice(1), ';'), ';');
  return {
    delimiter: guessDelimiter(tricky), semicolon: guessDelimiter('a;b;c\n1;2;3'), tab: guessDelimiter('a\tb\n1\t2'),
    rows, roundTrip: JSON.stringify(again) === JSON.stringify(rows)
  };
});
check(csvChecks.delimiter === ',' && csvChecks.semicolon === ';' && csvChecks.tab === '\t', 'détection du séparateur');
check(JSON.stringify(csvChecks.rows) === JSON.stringify([['nom', 'prénom, autres', 'date'], ["D'ARC", 'Jeanne "la Pucelle"', '06/01/1412'], ['MARTIN', 'Jean\nPaul', '01/02/1950']]),
  'CSV avec guillemets, séparateur et retour à la ligne dans un champ');
check(csvChecks.roundTrip, 'aller-retour lecture / export CSV');

// cellules qu'Excel exécuterait comme formule
const cells = await page.evaluate(() => ['=1+1', '+33 1 23', '-x', '@SUM(A1)', '-5', '+3,5', 'DUPONT', ''].map(safeCell));
check(JSON.stringify(cells) === JSON.stringify(["'=1+1", "'+33 1 23", "'-x", "'@SUM(A1)", '-5', '+3,5', 'DUPONT', '']), 'export : formules neutralisées, nombres intacts');

// lecture des dates : dates impossibles refusées, années sur deux chiffres, heure ignorée
const dates = await page.evaluate(() => [
  ['19501399', 'auto'], ['1950-02-30', 'auto'], ['31/02/1950', 'auto'], ['12345', 'compact'], ['06/01/1950', 'compact'],
  ['06/01/50', 'auto'], ['06/01/1950 00:00', 'auto'], ['1950-01-06T00:00:00', 'auto'], ['03/1950', 'auto'], ['19500006', 'auto'],
  ['01/06/1950', 'auto-mdy'], ['01/06/1950', 'mdy'], ['1950', 'auto']
].map(([v, f]) => parseDate(v, f)));
check(JSON.stringify(dates) === JSON.stringify([null, null, null, null, null, '19500106', '19500106', '19500106', '19500300', '19500006', '19500106', '19500106', '1950']),
  `lecture des dates ${JSON.stringify(dates)}`);

// format automatique : dates américaines reconnues dès qu'une date l'impose
const us = join(here, 'fixtures', 'us.csv');
writeFileSync(us, 'nom;prénom;date de naissance\r\nMARTIN;Jean;01/06/1950\r\nDURAND;Paul;12/25/1950\r\n');
await (await page.$('#csvInput')).uploadFile(us);
await waitFor(page, () => /MM\/JJ\/AAAA détecté/.test(document.getElementById('dateFormat').options[0].text), 'format MM/JJ/AAAA détecté');
check(/→ 6 janvier 1950/.test(await page.$eval('#ex_dateFormat', e => e.textContent)), 'date d\'exemple lue en MM/JJ');

// export Excel en Windows-1252 : « é » codé 0xE9
const latin1 = join(here, 'fixtures', 'latin1.csv');
writeFileSync(latin1, Buffer.from('nom;prénom;date de naissance\r\nLEFÈVRE;Hélène;01/02/1950\r\n', 'latin1'));
await (await page.$('#csvInput')).uploadFile(latin1);
await waitFor(page, () => /Windows-1252/.test(document.getElementById('csvSummary').textContent), 'encodage Windows-1252 détecté');
const latinMapping = await page.$$eval('#mapping select', s => Object.fromEntries(s.map(x => [x.id.slice(4), x.value])));
check(latinMapping.first === 'prénom', 'accents lus correctement en Windows-1252');

check(errors.length === 0, `aucune erreur JavaScript ${errors.length ? JSON.stringify(errors) : ''}`);
const foreign = [...hosts].filter(h => !/(^|\.)data\.gouv\.fr$/.test(h));
check(foreign.length === 0, `aucune requête hors data.gouv.fr ${foreign.length ? JSON.stringify(foreign) : ''}`);

// hors ligne (commande propre à Chromium) : fichiers locaux, catalogue et oppositions indisponibles
if (!firefox) {
  const off = await browser.newPage();
  const offErrors = [];
  off.on('pageerror', e => offErrors.push(e.message));
  await off.setOfflineMode(true);
  await off.goto(pageUrl);
  await waitFor(off, () => /Impossible de lire le catalogue/.test(document.getElementById('remoteWarn').textContent), 'hors ligne : catalogue indisponible signalé', 15000);
  await (await off.$('#csvInput')).uploadFile(csvPath);
  await off.waitForSelector('#csvInfo:not(.hidden)');
  await off.click('input[name=src][value=local]');
  await (await off.$('#localInput')).uploadFile(fixture);
  await off.click('#run');
  await off.waitForSelector('#results:not(.hidden), #runErr .err', { timeout: 600000 });
  const offStats = await off.$$eval('#resStats .stat b', s => s.map(x => x.textContent.replace(/\s/g, '')));
  check(offStats[2] === '40', `hors ligne : 40 correspondances fiables, sans exclusion (${offStats[2]})`);
  check(/oppositions connues lors de la dernière mise à jour de deces\.txt\.gz/.test(await off.$eval('#runErr', e => e.textContent)), 'hors ligne : absence d\'exclusion RGPD signalée');
  check(offErrors.length === 0, `hors ligne : aucune erreur JavaScript ${offErrors.length ? JSON.stringify(offErrors) : ''}`);
} else console.log('- hors ligne : non vérifié sous Firefox');

await browser.close();
process.exit(ok ? 0 : 1);
