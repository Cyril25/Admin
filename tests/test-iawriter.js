// ============================================================
// test-iawriter.js — Le projet « IA Writer Lab »
// ============================================================
// Lancer :  node tests/test-iawriter.js
//
// OU PORTE L'EFFORT. La page affiche des textes venus de Firestore à
// travers un convertisseur Markdown écrit ici, sans bibliothèque. Deux
// choses ne doivent jamais casser :
//   1. RIEN DU TEXTE NE DEVIENT UNE BALISE. Tout est échappé avant mise
//      en forme ; un lien javascript: perd son lien. Le superadmin est
//      le seul à écrire ces textes, mais un convertisseur qui laisse
//      passer du HTML le laisserait passer d'où qu'il vienne.
//   2. LES LIENS MÈNENT QUELQUE PART. Les textes se citent entre eux et
//      citent le code : un lien vers la cartographie ouvre son onglet,
//      un chemin de fichier ouvre le fichier sur GitHub.
//
// Les textes eux-mêmes ne sont PAS dans ce dépôt public (dépôt
// IA-Writer-Lab privé) : les exemples ci-dessous sont fabriqués.
// ============================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const REPO = path.join(__dirname, '..');
const DOSSIER = path.join(REPO, 'iawriter');

// --- DOM minimal -------------------------------------------------
const elements = {};
function fakeEl(id) {
  return { id, value: '', innerHTML: '', textContent: '', style: {}, className: '', files: [],
           getAttribute() { return null; }, click() { this.clics = (this.clics || 0) + 1; },
           scrollIntoView() { defilements.push(id); }, focus() {}, remove() {}, appendChild() {} };
}
const defilements = [];
const document = {
  addEventListener() {},
  getElementById(id) {
    // Une ancre n'existe que si le texte affiché la contient.
    if (/^iaw-.+--/.test(id)) {
      const contenu = elements['iaw-contenu'] ? elements['iaw-contenu'].innerHTML : '';
      if (contenu.indexOf('id="' + id + '"') === -1) return null;
    }
    elements[id] = elements[id] || fakeEl(id);
    return elements[id];
  },
  body: { appendChild() {}, removeChild() {} },
  createElement() {
    let txt = '';
    return {
      appendChild(node) { txt += node.data; },
      get innerHTML() { return txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
    };
  },
  createTextNode(t) { return { data: String(t) }; },
};

// --- Faux Firestore ----------------------------------------------
let textesEnBase = {};
const ecritures = [];
let lectures = 0;
const fauxDb = {
  collection(nom) {
    return {
      get() {
        lectures++;
        if (nom !== 'iawriter') return Promise.reject(new Error('collection inattendue : ' + nom));
        return Promise.resolve({
          forEach(f) { Object.keys(textesEnBase).forEach((id) => f({ id, data: () => textesEnBase[id] })); },
        });
      },
      doc(id) { return { collection: nom, id }; },
    };
  },
  batch() {
    const lot = [];
    return {
      set(ref, data) { lot.push({ collection: ref.collection, id: ref.id, data }); },
      commit() { ecritures.push(...lot); return Promise.resolve(); },
    };
  },
};

class FakeFileReader {
  readAsText(fichier) {
    Promise.resolve().then(() => { this.result = fichier.contenu; this.onload(); });
  }
}

const toasts = [];
const ecouteurs = {};
const sandbox = {
  document, console, JSON, Date, Promise, Object, Array, String, Number, Math, isNaN, parseInt, RegExp,
  encodeURI, decodeURIComponent, FileReader: FakeFileReader,
  firebase: { firestore: Object.assign(() => fauxDb, {
    FieldValue: { serverTimestamp: () => ({ __serveur: true }) },
  }) },
  window: {
    location: { pathname: '/iawriter/index.html', search: '', hash: '' },
    addEventListener(type, f) { ecouteurs[type] = f; },
    scrollTo() {},
  },
};
vm.createContext(sandbox);

vm.runInContext(`
  var HUB = { user: null, membre: null, effectif: null, impersonation: '' };
  function normaliserEmail(e) { return String(e || '').trim().toLowerCase(); }
  function estSuperadmin() { return !!(HUB.effectif && HUB.effectif.role === 'superadmin'); }
  function escapeHtml(t){ var d=document.createElement('div'); d.appendChild(document.createTextNode(t==null?'':t)); return d.innerHTML; }
  function showToast(m, t){ toasts.push({ message: m, type: t }); }
`, sandbox);
sandbox.toasts = toasts;

vm.runInContext(fs.readFileSync(path.join(REPO, 'projets.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(REPO, 'hub-utils.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(DOSSIER, 'iawriter-markdown.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(DOSSIER, 'iawriter.js'), 'utf8'), sandbox);

let echecs = 0;
function verifie(nom, condition, detail) {
  if (condition) console.log('  ok   ' + nom);
  else { console.log('  ECHEC ' + nom + (detail ? ' -> ' + detail : '')); echecs++; }
}

const { iawRendre, iawEnLigne, iawSlug, iawResoudreLien, iawSommaire, iawPreparerImport, iawLireHash, IAW_TEXTES } = sandbox;
const html = (md, doc) => iawRendre(md, doc || 'cartographie').html;
const DEPOT = 'https://github.com/Cyril25/IA-Writer-Lab/';

// ==================================================================
// 1. Registre, règles, page
// ==================================================================
console.log('\n1. Registre, regles et page');
const projet = sandbox.getProjet('iawriter');
verifie('le projet est au registre', !!projet);
verifie('...dans son dossier', projet && projet.url === 'iawriter/');
verifie('trois textes, dans l\'ordre de lecture',
  IAW_TEXTES.map((t) => t.id).join(',') === 'grand-public,cartographie,ai103', IAW_TEXTES.map((t) => t.id).join(','));
verifie('chaque texte a son fichier .md', IAW_TEXTES.every((t) => /^[\w-]+\.md$/.test(t.fichier)));

const regles = fs.readFileSync(path.join(REPO, 'firestore.rules'), 'utf8');
const bloc = (/match \/iawriter\/\{document\} \{([\s\S]*?)\n    \}/.exec(regles) || [])[1] || '';
verifie('les regles ont un bloc iawriter', bloc.length > 0);
verifie('...lecture par le droit du projet', /allow read: if aAcces\('iawriter'\);/.test(bloc));
verifie('...ecriture par le superadmin seul',
  /allow create, update: if superadmin\(\)/.test(bloc) && /allow delete: if superadmin\(\);/.test(bloc)
  && !/allow (create|update|write)[^;]*aAcces/.test(bloc));
// Un texte ajouté d'un côté seulement serait refusé à l'écriture, sans
// autre symptôme qu'un toast d'erreur.
const idsRegles = ((/document in \[([^\]]*)\]/.exec(bloc) || [])[1] || '').replace(/['\s]/g, '').split(',');
verifie('...et la liste des documents est celle de IAW_TEXTES',
  idsRegles.join(',') === IAW_TEXTES.map((t) => t.id).join(','), idsRegles.join(','));
verifie('...avec l\'auteur reel compare au jeton', /majPar == idAppelant\(\)/.test(bloc));
verifie('...et la taille plafonnee comme dans le code',
  new RegExp('size\\(\\) <= ' + sandbox.IAW_OCTETS_MAX).test(bloc));

const page = fs.readFileSync(path.join(DOSSIER, 'index.html'), 'utf8');
verifie('le body declare le projet et la racine', /data-projet="iawriter"/.test(page) && /data-racine="\.\.\/"/.test(page));
verifie('index.html charge hub-utils.js, puis le convertisseur, puis la page',
  page.indexOf('hub-utils.js') !== -1 && page.indexOf('hub-utils.js') < page.indexOf('iawriter-markdown.js')
  && page.indexOf('iawriter-markdown.js') < page.indexOf('iawriter.js"'));
// Le dépôt est public : la page ne doit embarquer aucun texte du projet.
verifie('la page ne contient aucun texte du projet (rien qu\'un squelette)',
  page.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').length < 400,
  page.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').length + ' caracteres de texte');

// ==================================================================
// 2. Rien du texte ne devient une balise
// ==================================================================
console.log('\n2. Echappement');
verifie('une balise <script> reste du texte',
  html('Avant <script>alert(1)</script> apres') === '<p>Avant &lt;script&gt;alert(1)&lt;/script&gt; apres</p>',
  html('Avant <script>alert(1)</script> apres'));
verifie('...dans un titre aussi', html('## <img src=x onerror=alert(1)>').indexOf('<img') === -1);
verifie('...dans un tableau aussi', html('| a |\n|---|\n| <b>x</b> |').indexOf('<b>') === -1);
verifie('...dans un bloc de code aussi', html('```\n<div>\n```') === '<pre class="iaw-code"><code>&lt;div&gt;</code></pre>',
  html('```\n<div>\n```'));
verifie('un lien javascript: perd son lien, garde son texte',
  iawEnLigne('[clic](javascript:alert(1))', 'ai103') === 'clic', iawEnLigne('[clic](javascript:alert(1))', 'ai103'));
verifie('...data: et vbscript: aussi',
  iawEnLigne('[a](data:text/html,x) [b](VBScript:x)', 'ai103') === 'a b');
verifie('un guillemet dans une adresse ne sort pas de l\'attribut',
  iawEnLigne('[a](https://x.fr/"onmouseover="alert(1))', 'ai103').indexOf('" onmouseover') === -1
  && iawEnLigne('[a](https://x.fr/"onmouseover="alert(1))', 'ai103').indexOf('&quot;') !== -1);
verifie('le libelle d\'un lien est echappe', iawEnLigne('[<i>x</i>](https://x.fr)', 'ai103').indexOf('<i>') === -1);
verifie('un caractere nul du texte ne fabrique pas de repere',
  iawEnLigne('a\u00000\u0000b `c`', 'ai103') === 'a0b <code>c</code>', iawEnLigne('a\u00000\u0000b `c`', 'ai103'));

// ==================================================================
// 3. Le Markdown des textes
// ==================================================================
console.log('\n3. Mise en forme');
verifie('gras, italique et code', iawEnLigne('**fort** et *doux* et `x < y`', 'ai103')
  === '<strong>fort</strong> et <em>doux</em> et <code>x &lt; y</code>', iawEnLigne('**fort** et *doux* et `x < y`', 'ai103'));
verifie('une etoile isolee reste une etoile', iawEnLigne('5 * 3 et StoryJson*', 'ai103') === '5 * 3 et StoryJson*',
  iawEnLigne('5 * 3 et StoryJson*', 'ai103'));
verifie('un paragraphe sur deux lignes se rejoint', html('un\ndeux') === '<p>un deux</p>', html('un\ndeux'));
verifie('deux espaces en fin de ligne forcent le retour', html('un  \ndeux') === '<p>un<br>deux</p>', html('un  \ndeux'));
verifie('un titre descend d\'un cran (le h1 de la page est le projet)', /^<h2 id=/.test(html('# Titre')));
verifie('un bloc de code garde ses espaces et sa langue',
  html('```powershell\n  cd src\n    dotnet run\n```') === '<pre class="iaw-code" data-langue="powershell"><code>  cd src\n    dotnet run</code></pre>',
  html('```powershell\n  cd src\n    dotnet run\n```'));
verifie('un separateur', html('avant\n\n---\n\napres') === '<p>avant</p><hr><p>apres</p>', html('avant\n\n---\n\napres'));
verifie('une citation', html('> *note*\n> suite') === '<blockquote><p><em>note</em> suite</p></blockquote>',
  html('> *note*\n> suite'));

const liste = html('- un\n- deux\n  - deux.a\n  - deux.b\n- trois');
verifie('une liste imbriquee', liste === '<ul><li>un</li><li>deux<ul><li>deux.a</li><li>deux.b</li></ul></li><li>trois</li></ul>', liste);
verifie('une liste numerotee garde son depart', /^<ol start="3">/.test(html('3. trois\n4. quatre')));
const sousListe = html('1. **Etape.**\n   - detail\n2. suite');
verifie('...et ses sous-listes', sousListe === '<ol><li><strong>Etape.</strong><ul><li>detail</li></ul></li><li>suite</li></ol>', sousListe);
const codeDansListe = html('5. Premiere fois :\n\n   ```powershell\n   dotnet run\n   ```\n\nApres.');
verifie('un bloc de code dans un element de liste',
  codeDansListe === '<ol start="5"><li>Premiere fois :<pre class="iaw-code" data-langue="powershell"><code>dotnet run</code></pre></li></ol><p>Apres.</p>',
  codeDansListe);
verifie('une liste suivie d\'un paragraphe sans ligne vide entre deux',
  html('- un\n- deux\n\nTexte.') === '<ul><li>un</li><li>deux</li></ul><p>Texte.</p>', html('- un\n- deux\n\nTexte.'));

const tableau = html('| Etape | Cout |\n|---|---:|\n| `a\\|b` | **2** |\n| seule |');
verifie('un tableau, ses alignements et ses barres echappees',
  tableau === '<div class="iaw-tableau"><table><thead><tr><th>Etape</th><th style="text-align:right">Cout</th></tr></thead>'
    + '<tbody><tr><td><code>a|b</code></td><td style="text-align:right"><strong>2</strong></td></tr>'
    + '<tr><td>seule</td><td style="text-align:right"></td></tr></tbody></table></div>', tableau);

// ==================================================================
// 4. Ancres et liens
// ==================================================================
console.log('\n4. Ancres et liens');
// Les ancres sont calculées comme sur GitHub : un lien écrit dans un
// texte marche aux deux endroits.
verifie('ancre a la GitHub',
  iawSlug('2.1 run : le départ (Core/Demo/Exemple.cs)') === '21-run--le-départ-coredemoexemplecs',
  iawSlug('2.1 run : le départ (Core/Demo/Exemple.cs)'));
const titres = iawRendre('## 2.1 `run` : le départ\n\n## Vue\n\n## Vue', 'cartographie');
verifie('le titre porte son ancre, prefixee par le texte',
  titres.html.indexOf('id="iaw-cartographie--21-run--le-départ"') !== -1, titres.html);
verifie('deux titres identiques ont deux ancres', titres.titres.map((t) => t.ancre).join(',') === '21-run--le-départ,vue,vue-1',
  titres.titres.map((t) => t.ancre).join(','));
verifie('chaque titre a son lien de partage', titres.html.indexOf('href="#cartographie/vue-1"') !== -1);

const lien = (url, doc) => iawResoudreLien(url, doc || 'ai103');
verifie('un lien vers la cartographie ouvre son onglet, a la bonne section',
  lien('cartographie_v1.md#12-exemple').href === '#cartographie/12-exemple' && !lien('cartographie_v1.md#12-exemple').externe);
verifie('...depuis docs/ ou depuis la racine du depot',
  lien('../docs/architecture_grand_public.md').href === '#grand-public' && lien('/docs/parcours_ai103.md').href === '#ai103');
verifie('une ancre seule reste dans le texte courant', lien('#vue', 'cartographie').href === '#cartographie/vue');
verifie('un autre document du projet s\'ouvre sur GitHub',
  lien('AUTRE.md').href === DEPOT + 'blob/main/docs/AUTRE.md', lien('AUTRE.md').href);
verifie('...un dossier aussi', lien('../src/Core/').href === DEPOT + 'tree/main/src/Core', lien('../src/Core/').href);
verifie('un lien externe s\'ouvre a part', /target="_blank" rel="noopener noreferrer"/.test(iawEnLigne('[MS](https://learn.microsoft.com)', 'ai103')));
verifie('une adresse nue devient un lien, sans sa ponctuation',
  iawEnLigne('Voir https://ai.azure.com.', 'ai103')
    === 'Voir <a href="https://ai.azure.com" target="_blank" rel="noopener noreferrer">https://ai.azure.com</a>.',
  iawEnLigne('Voir https://ai.azure.com.', 'ai103'));
verifie('un chemin de code mene au fichier sur GitHub',
  iawEnLigne('`src/Studio/Demo/Exemple.cs`', 'ai103').indexOf('href="' + DEPOT + 'blob/main/src/Studio/Demo/Exemple.cs"') !== -1);
verifie('...le raccourci Core/ de la cartographie aussi',
  iawEnLigne('`Core/Demo/Exemple.cs`', 'ai103').indexOf(DEPOT + 'blob/main/src/Core/Demo/Exemple.cs') !== -1);
verifie('...mais pas un simple nom de classe', iawEnLigne('`Exemple`', 'ai103') === '<code>Exemple</code>');
verifie('...ni un chemin qui remonte', iawEnLigne('`src/../secret`', 'ai103') === '<code>src/../secret</code>');
verifie('pas de lien dans un lien (code dans un libelle)',
  (iawEnLigne('[voir `src/Core/X.cs`](cartographie_v1.md)', 'ai103').match(/<a /g) || []).length === 1);

const sommaire = iawSommaire(iawRendre('# T\n## A\n### A.1\n#### fin\n## B', 'ai103').titres, 'ai103');
verifie('le sommaire prend les niveaux 2 et 3',
  (sommaire.match(/<li/g) || []).length === 3 && sommaire.indexOf('href="#ai103/a1"') !== -1, sommaire);
verifie('...et se tait sous trois titres', iawSommaire(iawRendre('## A\n## B', 'ai103').titres, 'ai103') === '');

verifie('adresse vide : premier onglet', iawLireHash('').id === 'grand-public');
verifie('onglet inconnu : premier onglet', iawLireHash('#rien/x').id === 'grand-public' && iawLireHash('#rien/x').ancre === '');
verifie('onglet et ancre encodee', iawLireHash('#cartographie/21-run--le-d%C3%A9part').ancre === '21-run--le-départ');
verifie('...une ancre mal encodee ne plante pas', iawLireHash('#ai103/%E0%A4%A').id === 'ai103');

// ==================================================================
// 5. Chargement des fichiers
// ==================================================================
console.log('\n5. Chargement des fichiers');
const pret = iawPreparerImport('C:\\IA-Writer-Lab\\docs\\cartographie_v1.md', '\uFEFF# Cartographie — `V1.1`\r\n\r\nété');
verifie('un fichier connu est pret, sans BOM ni CRLF',
  pret.id === 'cartographie' && pret.markdown === '# Cartographie — `V1.1`\n\nété', JSON.stringify(pret));
verifie('...son titre vient du premier titre', pret.titre === 'Cartographie — V1.1', pret.titre);
verifie('...sa taille est comptee en octets UTF-8', pret.octets === iawOctetsAttendus(pret.markdown), String(pret.octets));
verifie('un fichier inconnu est refuse, avec la liste attendue',
  /« notes\.md » n'est pas un texte du projet.*parcours_ai103\.md/.test(iawPreparerImport('notes.md', '# x').erreur || ''));
verifie('un fichier vide est refuse', !!iawPreparerImport('parcours_ai103.md', ' \n ').erreur);
verifie('un fichier trop gros pour Firestore est refuse',
  /Firestore/.test(iawPreparerImport('parcours_ai103.md', 'é'.repeat(sandbox.IAW_OCTETS_MAX)).erreur || ''));

function iawOctetsAttendus(texte) { return Buffer.byteLength(texte, 'utf8'); }

// ==================================================================
// 6. La page
// ==================================================================
const attendre = () => new Promise((r) => setTimeout(r, 0));

async function lesPages() {
  console.log('\n6. La page');
  textesEnBase = {
    'grand-public': { markdown: '# Simple\n\nUn texte.', octets: 20, majPar: 'proprio@x.fr', majLe: new Date(2026, 11, 6) },
    cartographie: { markdown: '# Carto\n\n## Un\n\n## Deux\n\n### Deux.a\n\n[retour](architecture_grand_public.md)', octets: 2048 },
  };

  sandbox.HUB.effectif = { role: 'membre' };
  sandbox.HUB.user = { email: 'Proprio@X.fr' };
  sandbox.window.location.hash = '#cartographie/deuxa';
  sandbox.onHubReady();
  verifie('un membre ne voit pas le bouton de mise a jour', elements['iaw-btn-import'].style.display === 'none');
  await attendre(); await attendre();
  const contenu = elements['iaw-contenu'].innerHTML;
  verifie('l\'onglet de l\'adresse est actif', /class="vue-btn active" href="#cartographie"/.test(elements['iaw-onglets'].innerHTML));
  verifie('le texte est mis en forme', contenu.indexOf('<h3 id="iaw-cartographie--un">') !== -1, contenu.slice(0, 200));
  verifie('...avec son sommaire', contenu.indexOf('class="iaw-sommaire"') !== -1);
  verifie('...et sa source sur GitHub', contenu.indexOf(DEPOT + 'blob/main/docs/cartographie_v1.md') !== -1);
  verifie('la page defile jusqu\'a la section de l\'adresse', defilements.indexOf('iaw-cartographie--deuxa') !== -1, defilements.join(','));

  sandbox.window.location.hash = '#ai103';
  ecouteurs.hashchange();
  verifie('un texte pas encore charge le dit', /pas encore été chargé/.test(elements['iaw-contenu'].innerHTML));
  verifie('...sans consigne pour un simple membre', elements['iaw-contenu'].innerHTML.indexOf('Mettre à jour') === -1);

  sandbox.HUB.effectif = { role: 'superadmin' };
  sandbox.onHubReady();
  await attendre(); await attendre();
  verifie('le superadmin voit le bouton', elements['iaw-btn-import'].style.display === '');
  verifie('...et la consigne pour charger le texte', /docs\/parcours_ai103\.md/.test(elements['iaw-contenu'].innerHTML));

  const lecturesAvant = lectures;
  const champ = document.getElementById('iaw-fichiers');
  champ.value = 'C:\\fakepath\\parcours_ai103.md';
  champ.files = [{ name: 'parcours_ai103.md', contenu: '# Parcours\n\nAI-103.' }, { name: 'autre.md', contenu: '# x' }];
  sandbox.importerFichiersIaw(champ);
  for (let i = 0; i < 6; i++) await attendre();
  verifie('un seul texte part en base', ecritures.length === 1 && ecritures[0].id === 'ai103', JSON.stringify(ecritures.map((e) => e.id)));
  verifie('...au nom de l\'auteur reel, en minuscules', ecritures[0] && ecritures[0].data.majPar === 'proprio@x.fr');
  verifie('...date par le serveur', ecritures[0] && ecritures[0].data.majLe && ecritures[0].data.majLe.__serveur);
  verifie('le fichier inconnu est signale', toasts.some((t) => t.type === 'error' && /autre\.md/.test(t.message)));
  verifie('la reussite est annoncee', toasts.some((t) => t.type === 'success' && /parcours_ai103\.md/.test(t.message)));
  verifie('les textes sont relus apres l\'ecriture', lectures > lecturesAvant);
  verifie('le champ est vide pour pouvoir rechoisir les memes fichiers', champ.value === '');
}

lesPages()
  .catch((e) => { console.log('  ECHEC exception : ' + (e && e.stack)); echecs++; })
  .then(() => {
    console.log('\n' + (echecs === 0 ? 'Tous les tests passent.' : echecs + ' test(s) en echec.'));
    process.exit(echecs === 0 ? 0 : 1);
  });
