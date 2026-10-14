// Télécharge un fichier mensuel INSEE (~10 Mo) servant de jeu d'essai aux tests.
import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const dest = join(here, 'fixtures', 'deces-2026-m08.txt');
const URL = 'https://static.data.gouv.fr/resources/fichier-des-personnes-decedees/20260908-081047/deces-2026-m08.txt';

mkdirSync(dirname(dest), { recursive: true });
if (!existsSync(dest) || statSync(dest).size === 0) {
  const r = await fetch(URL);
  if (!r.ok) throw new Error(`téléchargement impossible : HTTP ${r.status}`);
  writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}
console.log(`${dest} : ${statSync(dest).size} octets`);
