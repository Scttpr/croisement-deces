// Compare le scoring porté dans client/Croisement deces.html au score.ts d'origine (copie figée dans reference/),
// puis fait passer des variantes de personnes réelles dans le pipeline de lecture complet.
// Échoue si un score diffère de la référence ou si une personne recopiée à l'identique n'est pas retrouvée.
import { readFileSync, openAsBlob } from 'fs';
import { join } from 'path';
// communes.ts lit COMMUNES_JSON au chargement : on le fixe avant de charger la référence (portable, sans syntaxe shell)
process.env.COMMUNES_JSON = join(__dirname, 'reference', 'communes.json');
const { ScoreResult, scoreResults } = require('./reference/score');

const html = readFileSync(join(__dirname, '..', 'client', 'Croisement deces.html'), 'utf8');
const src = html.match(/<script id="worker-src" type="text\/plain">([\s\S]*?)<\/script>/)![1];
const msgs: any[] = [];
const self: any = {};
const W = new Function('self', 'postMessage', src + '\n;return { scorePair, finalizeCandidates, parseRecord };')(self, (m: any) => msgs.push(m));

const FILE = join(__dirname, 'fixtures', 'deces-2026-m08.txt');
const lines = readFileSync(FILE, 'utf8').split('\n').filter(l => l.length > 160);

// graine déterministe
let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];

const toRec = (l: string) => W.parseRecord(l, l.indexOf('*'), l.indexOf('/'));
// enregistrement INSEE au format Person du backend
const toB = (r: any) => ({ name: { first: r.first, last: r.last }, sex: r.sex,
  birth: { date: r.birthDate, location: { code: r.birthLoc.code, codeHistory: r.birthLoc.code, city: r.birthLoc.city, country: r.birthLoc.country, countryCode: r.birthLoc.countryCode, departmentCode: r.birthLoc.departmentCode } } });
const range = (d: string) => d.length === 4 ? `${d}0101-${d}1231` : d;
// personne de la page au format Person du backend (ScoreResult) et RequestBody (scoreResults)
const toA = (p: any) => ({
  ...(p.first || p.last) && { name: { ...p.first && { first: p.first }, ...p.last && { last: p.last }, ...p.legal && { legal: p.legal } } },
  ...p.sex && { sex: p.sex },
  ...(p.birthDate || p.birthLoc.city || p.birthLoc.code || p.birthLoc.departmentCode || p.birthLoc.country) && { birth: {
    ...p.birthDate && { date: range(p.birthDate) },
    ...(p.birthLoc.city || p.birthLoc.code || p.birthLoc.departmentCode || p.birthLoc.country) && { location: Object.fromEntries(Object.entries({ city: p.birthLoc.city, code: p.birthLoc.code, departmentCode: p.birthLoc.departmentCode, country: p.birthLoc.country }).filter(([, v]) => v)) } } }
});
const toReq = (p: any) => ({ firstName: p.first, lastName: p.last, legalName: p.legal || undefined, birthDate: range(p.birthDate), sex: p.sex,
  birthCity: p.birthLoc.city, birthLocationCode: p.birthLoc.code, birthDepartment: p.birthLoc.departmentCode, birthCountry: p.birthLoc.country });

const typo = (s: string) => { if (s.length < 4) return s; const i = 1 + Math.floor(rnd() * (s.length - 2)); return s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2); };
const variants = (r: any) => {
  const other = toRec(pick(lines)).last;
  const base = { legal: '', last: r.last.toLowerCase(), first: r.first, birthDate: r.birthDate, sex: '', birthLoc: { city: '', code: '', departmentCode: '', country: '' } };
  return [
    { kind: 'exact', ...base, sex: r.sex, birthLoc: { ...base.birthLoc, city: r.birthLoc.city } },
    { kind: 'typo-nom', ...base, last: typo(r.last), first: r.first.split(' ')[0] },
    { kind: 'date-inversee', ...base, birthDate: r.birthDate.slice(0, 4) + r.birthDate.slice(6, 8) + r.birthDate.slice(4, 6) },
    { kind: 'sans-date', ...base, birthDate: '', birthLoc: { ...base.birthLoc, departmentCode: r.birthLoc.departmentCode } },
    { kind: 'annee-seule', ...base, birthDate: r.birthDate.slice(0, 4) },
    { kind: 'inversion-nom-prenom', ...base, last: r.first.split(' ')[0], first: r.last },
    { kind: 'code-insee', ...base, birthLoc: { ...base.birthLoc, code: r.birthLoc.code } },
    { kind: 'nom-usage', ...base, legal: other },
    { kind: 'usage-en-nom', ...base, last: other, legal: r.last },
  ];
};

// ---- 1. comparaison paire à paire et score final ----
let n = 0, diffs = 0, maxDiff = 0; const worst: any[] = [];
for (const l of Array.from({ length: 400 }, () => pick(lines))) {
  const r = toRec(l);
  for (const p of variants(r)) {
    const others = [r, toRec(pick(lines)), toRec(pick(lines))];
    for (const o of others) {
      const d = Math.abs(new ScoreResult(toA(p) as any, toB(o) as any).score - W.scorePair(p, o).score);
      n++; maxDiff = Math.max(maxDiff, d);
      if (d > 0.011) { diffs++; if (worst.length < 8) worst.push({ kind: p.kind, p: [p.last, p.legal, p.first, p.birthDate], o: [o.last, o.first, o.birthDate] }); }
    }
    const fin = W.finalizeCandidates(p, others.map(o => ({ rec: o, scores: W.scorePair(p, o) }))).best;
    const ref = scoreResults(toReq(p) as any, others.map(o => ({ ...toB(o), score: 100 })) as any, {} as any)[0] as any;
    const d = Math.abs((fin ? fin.score : 0) - (ref ? ref.score : 0));
    n++; maxDiff = Math.max(maxDiff, d);
    if (d > 0.011) { diffs++; if (worst.length < 8) worst.push({ final: true, kind: p.kind, page: fin && fin.score, ref: ref && ref.score }); }
  }
}
console.log(`Parité avec score.ts : ${n} comparaisons, ${diffs} écart(s) > 0,01, écart max ${maxDiff.toFixed(3)}`);
worst.forEach(w => console.log('  ', JSON.stringify(w)));

// ---- 2. pipeline complet sur le fichier d'essai ----
(async () => {
  const persons: any[] = [], expected: string[] = [];
  for (const r of Array.from({ length: 150 }, () => pick(lines)).map(toRec)) {
    for (const v of variants(r)) { persons.push(v); expected.push(`${r.deathDate}|${r.deathCode}|${r.act}`); }
  }
  // personnes absentes : nom d'un décès, date de naissance d'un autre
  for (let i = 0; i < 300; i++) {
    const a = toRec(pick(lines)), b = toRec(pick(lines));
    persons.push({ kind: 'absent', legal: '', last: a.last, first: a.first, birthDate: b.birthDate, sex: '', birthLoc: { city: '', code: '', departmentCode: '', country: '' } });
    expected.push('');
  }
  const blob = await openAsBlob(FILE);
  const t0 = Date.now();
  await new Promise<void>((resolve) => {
    const orig = msgs.push.bind(msgs);
    (msgs as any).push = (m: any) => { orig(m); if (m.type === 'done' || m.type === 'error') resolve(); return msgs.length; };
    self.onmessage({ data: { type: 'start', persons, sources: [{ name: 'fixture', file: { name: 'deces-2026-m08.txt', stream: () => blob.stream() }, size: blob.size }], concurrency: 1 } });
  });
  const err = msgs.find(m => m.type === 'error');
  if (err) { console.log('ERREUR', err.message); process.exit(1); }
  const done = msgs.find(m => m.type === 'done');
  console.log(`Pipeline : ${persons.length} personnes contre ${lines.length} décès en ${Date.now() - t0} ms (seuil 0,5)`);
  const byKind: Record<string, { tot: number; ok: number; wrong: number }> = {};
  done.results.forEach((r: any, i: number) => {
    const e = byKind[persons[i].kind] ||= { tot: 0, ok: 0, wrong: 0 };
    e.tot++;
    const got = r && r.score >= 0.5 ? `${r.rec.deathDate}|${r.rec.deathCode}|${r.rec.act}` : '';
    if (got && got === expected[i]) e.ok++; else if (got) e.wrong++;
  });
  for (const [k, e] of Object.entries(byKind)) console.log(`  ${k.padEnd(22)} ${String(e.ok).padStart(4)}/${e.tot} retrouvés, ${e.wrong} faux positif(s)`);
  const exact = byKind['exact'];
  process.exit(diffs === 0 && exact.ok === exact.tot ? 0 : 1);
})();
