// Test de bout en bout : charge client/Croisement deces.html dans un navigateur headless, dépose un CSV construit à partir
// du fichier d'essai (40 décès réels + 1 personne fictive) et vérifie le résultat.
// Usage : node ui.mjs [chrome|firefox]. Navigateur : variable BROWSER_PATH, sinon emplacements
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

const lines = readFileSync(fixture, 'utf8').split('\n').filter(l => l.length > 160);
const rows = lines.filter((_, i) => i % 997 === 996).slice(0, 40).map(l => {
  const [last, rest] = l.substring(0, 80).split('*');
  const d = l.substring(81, 89);
  return `${last};${rest.split('/')[0].split(' ')[0]};${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}`;
});
writeFileSync(csvPath, ['nom;prénom;date de naissance', ...rows, 'DUPONTEL;Arthurin;01/02/1950'].join('\n'));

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
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const hosts = new Set();
page.on('request', r => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol)) hosts.add(u.hostname); });

let ok = true;
const check = (cond, msg) => { console.log(`${cond ? '✔' : '✘'} ${msg}`); ok = ok && cond; };
console.log(`Navigateur : ${await browser.version()}`);

await page.goto(pageUrl);
await page.waitForFunction(() => /fichier\(s\)/.test(document.getElementById('remoteSummary').textContent), { timeout: 30000 })
  .then(() => check(true, 'catalogue data.gouv.fr chargé'), () => check(false, 'catalogue data.gouv.fr chargé'));
await (await page.$('#csvInput')).uploadFile(csvPath);
await page.waitForSelector('#csvInfo:not(.hidden)');
const mapping = await page.$$eval('#mapping select', s => Object.fromEntries(s.map(x => [x.id.slice(4), x.value])));
check(mapping.last === 'nom' && mapping.first === 'prénom' && mapping.birthDate === 'date de naissance', 'colonnes détectées');

await page.click('input[name=src][value=local]');
await (await page.$('#localInput')).uploadFile(fixture);
await page.click('#run');
await page.waitForSelector('#results:not(.hidden), #runErr .err', { timeout: 600000 });
const runErr = await page.$eval('#runErr', e => e.textContent.trim());
check(!/Erreur/.test(runErr), `traitement sans erreur ${runErr ? '(' + runErr + ')' : ''}`);
const stats = await page.$$eval('#resStats .stat b', s => s.map(x => x.textContent.replace(/\s/g, '')));
check(stats[0] === '41', `41 personnes lues (${stats[0]})`);
check(stats[2] === '40', `40 correspondances fiables (${stats[2]})`);
const fictive = await page.$$eval('#resTable tr', r => r.some(x => x.innerText.includes('DUPONTEL')));
check(!fictive, 'la personne fictive n\'est pas trouvée');

// date du décès le plus récent du fichier
const lastDeath = lines.map(l => l.substring(154, 162)).filter(d => /^\d{8}$/.test(d)).sort().pop();
const lastFr = `${lastDeath.slice(6, 8)}/${lastDeath.slice(4, 6)}/${lastDeath.slice(0, 4)}`;
check(stats[4] === lastFr, `décès connus jusqu'au ${lastFr} (${stats[4]})`);

// fichier local de plus de 45 jours signalé
const stale = join(here, 'fixtures', 'ancien.txt');
writeFileSync(stale, lines.slice(0, 10).join('\n'));
const old = new Date(Date.now() - 100 * 86400000);
utimesSync(stale, old, old);
await (await page.$('#localInput')).uploadFile(stale);
await page.waitForFunction(() => /il y a \d+ jours/.test(document.getElementById('localWarn').textContent), { timeout: 5000 })
  .then(() => check(true, 'fichier de plus de 45 jours signalé'), () => check(false, 'fichier de plus de 45 jours signalé'));

// le mode « fichier téléchargé » est mémorisé d'une ouverture à l'autre
const again = await browser.newPage();
await again.goto(pageUrl);
const remembered = await again.evaluate(() => document.querySelector('input[name=src]:checked').value
  + (document.getElementById('localSrc').classList.contains('hidden') ? ' masqué' : ''));
check(remembered === 'local', `mode « fichier téléchargé » mémorisé (${remembered})`);
await again.close();

// export du CSV enrichi et hors ligne : pilotés par des commandes propres à Chromium
if (!firefox) {
const downloads = join(here, 'fixtures', 'downloads');
rmSync(downloads, { recursive: true, force: true });
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
await page.click('#export');
const exported = join(downloads, 'personnes-deces.csv');
for (let t = 0; t < 50 && !existsSync(exported); t++) await new Promise(r => setTimeout(r, 100));
const out = existsSync(exported) ? readFileSync(exported, 'utf8').replace(/^\uFEFF/, '').split('\r\n') : [];
check(out.length === 42 && out[0].startsWith('nom;prénom;date de naissance;Score;'), `export : en-tête + 41 lignes (${out.length} lignes)`);
check(out.filter(l => /;0\.(7[5-9]|[89]\d)|;1\.00/.test(l)).length === 40, 'export : 40 lignes avec un score fiable');
} else console.log('- export : non vérifié sous Firefox');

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

// export Excel en Windows-1252 : « é » codé 0xE9
const latin1 = join(here, 'fixtures', 'latin1.csv');
writeFileSync(latin1, Buffer.from('nom;prénom;date de naissance\r\nLEFÈVRE;Hélène;01/02/1950\r\n', 'latin1'));
await (await page.$('#csvInput')).uploadFile(latin1);
await page.waitForFunction(() => /Windows-1252/.test(document.getElementById('csvSummary').textContent), { timeout: 5000 })
  .then(() => check(true, 'encodage Windows-1252 détecté'), () => check(false, 'encodage Windows-1252 détecté'));
const latinMapping = await page.$$eval('#mapping select', s => Object.fromEntries(s.map(x => [x.id.slice(4), x.value])));
check(latinMapping.first === 'prénom', 'accents lus correctement en Windows-1252');

check(errors.length === 0, `aucune erreur JavaScript ${errors.length ? JSON.stringify(errors) : ''}`);
const foreign = [...hosts].filter(h => !/(^|\.)data\.gouv\.fr$/.test(h));
check(foreign.length === 0, `aucune requête hors data.gouv.fr ${foreign.length ? JSON.stringify(foreign) : ''}`);
if (!firefox) {
// hors ligne : fichiers locaux, catalogue et oppositions indisponibles
const off = await browser.newPage();
const offErrors = [];
off.on('pageerror', e => offErrors.push(e.message));
await off.setOfflineMode(true);
await off.goto(pageUrl);
await off.waitForFunction(() => /Impossible de lire le catalogue/.test(document.getElementById('remoteWarn').textContent), { timeout: 15000 })
  .then(() => check(true, 'hors ligne : catalogue indisponible signalé'), () => check(false, 'hors ligne : catalogue indisponible signalé'));
await (await off.$('#csvInput')).uploadFile(csvPath);
await off.waitForSelector('#csvInfo:not(.hidden)');
await off.click('input[name=src][value=local]');
await (await off.$('#localInput')).uploadFile(fixture);
await off.click('#run');
await off.waitForSelector('#results:not(.hidden), #runErr .err', { timeout: 600000 });
const offStats = await off.$$eval('#resStats .stat b', s => s.map(x => x.textContent.replace(/\s/g, '')));
check(offStats[2] === '40', `hors ligne : 40 correspondances fiables (${offStats[2]})`);
check(/opposition RGPD ne seront pas exclus/.test(await off.$eval('#runErr', e => e.textContent)), 'hors ligne : absence d\'exclusion RGPD signalée');
check(offErrors.length === 0, `hors ligne : aucune erreur JavaScript ${offErrors.length ? JSON.stringify(offErrors) : ''}`);
} else console.log('- hors ligne : non vérifié sous Firefox');

await browser.close();
process.exit(ok ? 0 : 1);
