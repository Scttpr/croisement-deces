// Télécharge un fichier mensuel INSEE (~10 Mo) servant de jeu d'essai aux tests, et vérifie son empreinte :
// les résultats attendus par les tests dépendent de son contenu exact.
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const dest = join(here, 'fixtures', 'deces-2026-m08.txt');
const URL = 'https://static.data.gouv.fr/resources/fichier-des-personnes-decedees/20260908-081047/deces-2026-m08.txt';
const SHA256 = 'cfc4459378b39a4e80718fada62ab43b2d30c006e7058a46d952d92370d85b90';
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

mkdirSync(dirname(dest), { recursive: true });
if (existsSync(dest) && sha256(readFileSync(dest)) === SHA256) {
  console.log(`${dest} : déjà présent, empreinte vérifiée`);
} else {
  const r = await fetch(URL);
  if (!r.ok) throw new Error(`téléchargement impossible : HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const got = sha256(buf);
  if (got !== SHA256) throw new Error(`empreinte inattendue pour ${URL} : ${got} (attendue ${SHA256}). Le fichier a-t-il été republié ?`);
  writeFileSync(dest, buf);
  console.log(`${dest} : ${buf.length} octets, empreinte vérifiée`);
}
