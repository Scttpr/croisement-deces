// Vérifie la syntaxe des scripts embarqués dans client/Croisement deces.html (page et Web Worker),
// qu'aucun outil ne compile autrement avant l'ouverture de la page.
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import vm from 'vm';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'client', 'Croisement deces.html');
const html = readFileSync(file, 'utf8');
let ok = true, n = 0;
for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  n++;
  const line = html.slice(0, m.index).split('\n').length;
  const id = (m[1].match(/id="([^"]+)"/) || [])[1] || `script ${n}`;
  try {
    // décalage de lignes : les erreurs pointent vers la ligne réelle du fichier HTML
    new vm.Script('\n'.repeat(line - 1) + m[2], { filename: file });
    console.log(`✔ ${id} (ligne ${line})`);
  } catch (e) {
    ok = false;
    console.log(`✘ ${id} (ligne ${line}) : ${e.message}\n${(e.stack || '').split('\n').slice(0, 3).join('\n')}`);
  }
}
if (!n) { console.log('✘ aucun script trouvé'); ok = false; }
process.exit(ok ? 0 : 1);
