// ============================================================
// iawriter-markdown.js — Les textes d'IA Writer Lab, du Markdown au HTML
// ============================================================
// Le projet IA Writer Lab vit dans un dépôt PRIVÉ. Ses textes ne sont
// donc pas ici : ce dépôt-ci est public, et tout ce qu'on y écrit se
// lit sur GitHub. Ils sont dans la collection Firestore « iawriter »,
// chargés par le superadmin depuis les fichiers .md du projet, et ce
// fichier les met en forme.
//
// ⚠ AUCUNE BIBLIOTHÈQUE, ET C'EST VOULU. Un convertisseur complet
// (marked, markdown-it) laisserait passer le HTML brut écrit dans le
// texte, et demanderait un nettoyeur de plus. Ici, TOUT est échappé
// d'abord ; seules les balises fabriquées par ce code existent. Le
// prix : seul le Markdown dont les textes se servent est compris —
// titres, paragraphes, gras, italique, code, blocs de code, listes
// imbriquées, tableaux, citations, liens, séparateurs.
//
// Les liens sont réécrits, parce que les textes se citent entre eux :
//   - vers un des trois textes du hub     → son onglet  (#cartographie/ancre)
//   - vers un autre fichier du projet     → GitHub, dépôt privé
//   - une ancre « #… »                    → dans le texte courant
//   - javascript:, data:, file:…          → le texte seul, sans lien
// Un chemin de code écrit entre accents graves (`src/Core/...cs`)
// devient un lien vers le fichier sur GitHub : c'est ce qui permet de
// passer de la cartographie au code.
// ============================================================

var IAW_DEPOT = 'https://github.com/Cyril25/IA-Writer-Lab/';
var IAW_BRANCHE = 'main';

// Firestore refuse un document de plus de 1 Mio. Marge pour les autres
// champs et l'encodage.
var IAW_OCTETS_MAX = 900000;

// Les textes du projet, dans l'ordre des onglets. `id` est l'identifiant
// du document Firestore (repris tel quel dans firestore.rules) ;
// `fichier`, son nom dans docs/ du dépôt IA-Writer-Lab.
var IAW_TEXTES = [
    {
        id: 'grand-public',
        fichier: 'architecture_grand_public.md',
        libelle: '1. Comprendre',
        icone: 'fa-solid fa-book-open',
        aide: "L'explication simple, sans jargon : à lire en premier, et à faire lire."
    },
    {
        id: 'cartographie',
        fichier: 'cartographie_v1.md',
        libelle: '2. Cartographie technique',
        icone: 'fa-solid fa-diagram-project',
        aide: 'Le détail technique, partie par partie. Les chemins de fichiers mènent au code sur GitHub.'
    },
    {
        id: 'ai103',
        fichier: 'parcours_ai103.md',
        libelle: '3. Parcours AI-103',
        icone: 'fa-solid fa-graduation-cap',
        aide: 'Chaque compétence de la certification Microsoft AI-103, reliée à la partie du projet qui la met en œuvre.'
    }
];

function iawTexteParId(id) {
    for (var i = 0; i < IAW_TEXTES.length; i++) {
        if (IAW_TEXTES[i].id === id) return IAW_TEXTES[i];
    }
    return null;
}

function iawTexteParFichier(nom) {
    var court = String(nom || '').split('/').pop();
    for (var i = 0; i < IAW_TEXTES.length; i++) {
        if (IAW_TEXTES[i].fichier === court) return IAW_TEXTES[i];
    }
    return null;
}

// ------------------------------------------------------------
// Petits outils
// ------------------------------------------------------------
// Pas l'escapeHtml d'auth.js : celui-ci passe par le DOM, et ce fichier
// doit tourner tel quel dans les tests, hors navigateur.
function iawEchapper(texte) {
    return String(texte == null ? '' : texte)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// L'ancre d'un titre, calculée comme GitHub : minuscules, ponctuation
// retirée, chaque espace devient un tiret. Les liens écrits dans les
// textes marchent ainsi sur GitHub ET dans le hub.
function iawSlug(texte) {
    return String(texte == null ? '' : texte).toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-');
}

// Le texte d'un titre sans sa syntaxe : c'est lui qui donne l'ancre.
function iawTexteBrut(md) {
    return String(md == null ? '' : md)
        .replace(/!?\[((?:[^\[\]]|\[[^\]]*\])*)\]\([^)]*\)/g, '$1')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/\*/g, '')
        .trim();
}

// L'identifiant HTML d'une ancre : préfixé par le texte, car les trois
// textes ont des titres en commun (« Vue d'ensemble »…).
function iawIdHtml(doc, ancre) {
    return 'iaw-' + doc + '--' + ancre;
}

function iawRetrait(ligne) {
    var m = /^ */.exec(ligne);
    return m ? m[0].length : 0;
}

function iawOctets(texte) {
    var n = 0;
    var s = String(texte || '');
    for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        if (c < 0x80) n += 1;
        else if (c < 0x800) n += 2;
        else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; }
        else n += 3;
    }
    return n;
}

// ------------------------------------------------------------
// Liens
// ------------------------------------------------------------
// Un chemin relatif part de docs/, où vivent les trois textes.
function iawCheminDepot(relatif) {
    var absolu = relatif.charAt(0) === '/';
    var parties = ((absolu ? '' : 'docs/') + relatif).split('/');
    var pile = [];
    parties.forEach(function(p) {
        if (p === '' || p === '.') return;
        if (p === '..') { pile.pop(); return; }
        pile.push(p);
    });
    return pile.join('/') + (/\/$/.test(relatif) && pile.length ? '/' : '');
}

function iawUrlDepot(chemin, ancre) {
    var propre = String(chemin).replace(/\/$/, '');
    var dossier = /\/$/.test(chemin) || !/\.[A-Za-z0-9]+$/.test(propre);
    return IAW_DEPOT + (dossier ? 'tree/' : 'blob/') + IAW_BRANCHE + '/' + encodeURI(propre)
        + (ancre ? '#' + encodeURI(ancre) : '');
}

// Rend { href, externe } ou null si le lien ne doit pas en être un.
function iawResoudreLien(url, doc) {
    var brut = String(url == null ? '' : url).trim();
    if (!brut) return null;
    if (brut.charAt(0) === '#') return { href: '#' + doc + '/' + brut.slice(1), externe: false };
    if (/^https?:\/\//i.test(brut) || /^mailto:/i.test(brut)) return { href: brut, externe: true };
    // Tout autre protocole — javascript:, data:, file:, vbscript: — est
    // refusé : le libellé reste, le lien disparaît.
    if (/^[a-z][a-z0-9+.-]*:/i.test(brut)) return null;

    var diese = brut.indexOf('#');
    var chemin = diese === -1 ? brut : brut.slice(0, diese);
    var ancre = diese === -1 ? '' : brut.slice(diese + 1);
    if (!chemin) return { href: '#' + doc + '/' + ancre, externe: false };

    var complet = iawCheminDepot(chemin);
    var texte = /^docs\/[^/]+$/.test(complet) ? iawTexteParFichier(complet) : null;
    if (texte) return { href: '#' + texte.id + (ancre ? '/' + ancre : ''), externe: false };
    return { href: iawUrlDepot(complet, ancre), externe: true };
}

// Un chemin de code entre accents graves → le fichier sur GitHub.
// `Core/…`, `Studio/…` et `DataPrep/…` sont les raccourcis de la
// cartographie pour src/Core/…, src/Studio/…, src/DataPrep/….
function iawCheminDeCode(code) {
    if (/\.\./.test(code)) return null;
    if (/^(src|tests|docs)\/[\w.\/-]*$/.test(code)) return code;
    if (/^(Core|Studio|DataPrep)\/[\w.\/-]+\.\w+$/.test(code)) return 'src/' + code;
    return null;
}

function iawBaliseLien(cible, interieur) {
    return '<a href="' + iawEchapper(cible.href) + '"'
        + (cible.externe ? ' target="_blank" rel="noopener noreferrer"' : '')
        + '>' + interieur + '</a>';
}

// ------------------------------------------------------------
// En ligne : code, liens, gras, italique
// ------------------------------------------------------------
// Ce qui ne doit plus être touché (code, liens déjà fabriqués) est mis
// de côté derrière un repère \u0000n\u0000, puis tout le reste est
// échappé, puis les repères sont remis. Rien du texte d'origine ne
// peut donc devenir une balise.
function iawEnLigne(md, doc, sansLiens) {
    var reserves = [];
    function reserver(html) {
        reserves.push(html);
        return '\u0000' + (reserves.length - 1) + '\u0000';
    }

    var texte = String(md == null ? '' : md).replace(/\u0000/g, '');

    texte = texte.replace(/`([^`\n]+)`/g, function(_, code) {
        var html = '<code>' + iawEchapper(code) + '</code>';
        var chemin = sansLiens ? null : iawCheminDeCode(code);
        return reserver(chemin ? iawBaliseLien({ href: iawUrlDepot(chemin), externe: true }, html) : html);
    });

    if (!sansLiens) {
        // L'adresse peut contenir des parenthèses équilibrées, comme en
        // Markdown : « javascript:alert(1) » doit être lu en entier pour
        // être refusé en entier.
        texte = texte.replace(/!?\[((?:[^\[\]]|\[[^\]]*\])*)\]\(\s*<?((?:[^()\s<>]|\([^()\s]*\))*)>?(?:\s+"[^"]*")?\s*\)/g, function(_, libelle, url) {
            var interieur = iawEnLigne(libelle, doc, true);
            var cible = iawResoudreLien(url, doc);
            return reserver(cible ? iawBaliseLien(cible, interieur) : interieur);
        });

        texte = texte.replace(/https?:\/\/[^\s<>"'`\u0000]+/g, function(url) {
            var fin = /[.,;:!?)\]]+$/.exec(url);
            var reste = fin ? fin[0] : '';
            if (reste) url = url.slice(0, url.length - reste.length);
            return reserver(iawBaliseLien({ href: url, externe: true }, iawEchapper(url))) + reste;
        });
    }

    texte = iawEchapper(texte)
        .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*\w])\*(?=[^\s*])([^*]*?[^\s*])\*(?![*\w])/g, '$1<em>$2</em>')
        .replace(/(^|[^*\w])\*(?=[^\s*])([^\s*])\*(?![*\w])/g, '$1<em>$2</em>');

    return texte.replace(/\u0000(\d+)\u0000/g, function(_, n) { return reserves[+n]; });
}

// ------------------------------------------------------------
// Blocs
// ------------------------------------------------------------
var IAW_RE_CLOTURE = /^( *)(`{3,}|~{3,})\s*([^`\s]*)\s*$/;
var IAW_RE_TITRE = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
var IAW_RE_FILET = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
var IAW_RE_CITATION = /^ {0,3}>\s?/;
var IAW_RE_PUCE = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
var IAW_RE_SEPARATEUR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

function iawVide(ligne) {
    return /^\s*$/.test(ligne);
}

function iawEstTableau(ligne, suivante) {
    return /^\s*\|/.test(ligne) && suivante != null && /-/.test(suivante) && IAW_RE_SEPARATEUR.test(suivante);
}

function iawDebutDeBloc(ligne, suivante) {
    return IAW_RE_TITRE.test(ligne) || IAW_RE_CLOTURE.test(ligne) || IAW_RE_FILET.test(ligne)
        || IAW_RE_CITATION.test(ligne) || IAW_RE_PUCE.test(ligne) || iawEstTableau(ligne, suivante);
}

function iawIdUnique(ctx, slug) {
    var base = slug || 'section';
    var n = ctx.ids[base] || 0;
    ctx.ids[base] = n + 1;
    return n ? base + '-' + n : base;
}

function iawCellules(ligne) {
    var l = ligne.trim().replace(/\\\|/g, '\u0001');
    if (l.charAt(0) === '|') l = l.slice(1);
    if (l.charAt(l.length - 1) === '|') l = l.slice(0, -1);
    return l.split('|').map(function(c) { return c.trim().replace(/\u0001/g, '|'); });
}

function iawAlignements(separateur) {
    return iawCellules(separateur).map(function(c) {
        if (/^:-+:$/.test(c)) return 'center';
        if (/^-+:$/.test(c)) return 'right';
        return '';
    });
}

function iawTableau(lignes, ctx) {
    var entetes = iawCellules(lignes[0]);
    var alignements = iawAlignements(lignes[1]);
    function cellule(balise, contenu, i) {
        var style = alignements[i] ? ' style="text-align:' + alignements[i] + '"' : '';
        return '<' + balise + style + '>' + iawEnLigne(contenu, ctx.doc) + '</' + balise + '>';
    }
    var html = '<div class="iaw-tableau"><table><thead><tr>'
        + entetes.map(function(c, i) { return cellule('th', c, i); }).join('')
        + '</tr></thead><tbody>';
    lignes.slice(2).forEach(function(ligne) {
        var cellules = iawCellules(ligne);
        var rangee = [];
        for (var i = 0; i < entetes.length; i++) rangee.push(cellule('td', cellules[i] || '', i));
        html += '<tr>' + rangee.join('') + '</tr>';
    });
    return html + '</tbody></table></div>';
}

function iawListe(lignes, debut, ctx) {
    var premiere = IAW_RE_PUCE.exec(lignes[debut]);
    var retrait = premiere[1].length;
    var ordonnee = /\d/.test(premiere[2]);
    var depart = ordonnee ? parseInt(premiere[2], 10) : 1;
    var items = [];
    var serree = true;
    var courant = null;
    var contenu = 0;
    var i = debut;

    while (i < lignes.length) {
        var ligne = lignes[i];

        if (iawVide(ligne)) {
            var j = i + 1;
            while (j < lignes.length && iawVide(lignes[j])) j++;
            if (j >= lignes.length) break;
            var apres = IAW_RE_PUCE.exec(lignes[j]);
            var soeur = apres && apres[1].length === retrait && /\d/.test(apres[2]) === ordonnee;
            if (soeur) {
                serree = false;
            } else if (iawRetrait(lignes[j]) < contenu && !(apres && apres[1].length > retrait)) {
                break;
            }
            courant.lignes.push('');
            i++;
            continue;
        }

        var m = IAW_RE_PUCE.exec(ligne);
        var marqueur = m && !IAW_RE_FILET.test(ligne);
        if (marqueur && m[1].length === retrait) {
            if (/\d/.test(m[2]) !== ordonnee) break;
            courant = { lignes: [m[4]] };
            contenu = retrait + m[2].length + Math.max(1, m[3].length);
            items.push(courant);
            i++;
            continue;
        }

        var retraitLigne = iawRetrait(ligne);
        if (retraitLigne >= contenu || (marqueur && m[1].length > retrait)) {
            courant.lignes.push(ligne.slice(Math.min(retraitLigne, contenu)));
            i++;
            continue;
        }
        if (marqueur) break;

        // Suite paresseuse d'un paragraphe, sans retrait.
        var derniere = courant.lignes[courant.lignes.length - 1];
        if (!iawVide(derniere) && !iawDebutDeBloc(ligne, lignes[i + 1])) {
            courant.lignes.push(ligne.trim());
            i++;
            continue;
        }
        break;
    }

    var balise = ordonnee ? 'ol' : 'ul';
    var html = '<' + balise + (ordonnee && depart !== 1 ? ' start="' + depart + '"' : '') + '>';
    items.forEach(function(item) {
        while (item.lignes.length && iawVide(item.lignes[item.lignes.length - 1])) item.lignes.pop();
        var interieur = iawBlocs(item.lignes, ctx);
        if (serree && interieur.indexOf('<p>') === 0) {
            var fin = interieur.indexOf('</p>');
            interieur = interieur.slice(3, fin) + interieur.slice(fin + 4);
        }
        html += '<li>' + interieur + '</li>';
    });
    return { html: html + '</' + balise + '>', suite: i };
}

function iawBlocs(lignes, ctx) {
    var html = '';
    var i = 0;

    while (i < lignes.length) {
        var ligne = lignes[i];

        if (iawVide(ligne)) { i++; continue; }

        var cloture = IAW_RE_CLOTURE.exec(ligne);
        if (cloture) {
            var retrait = cloture[1].length;
            var marque = cloture[2];
            var code = [];
            i++;
            while (i < lignes.length) {
                var fin = IAW_RE_CLOTURE.exec(lignes[i]);
                if (fin && !fin[3] && fin[2].charAt(0) === marque.charAt(0) && fin[2].length >= marque.length) { i++; break; }
                code.push(lignes[i].slice(Math.min(retrait, iawRetrait(lignes[i]))));
                i++;
            }
            var langue = cloture[3] ? ' data-langue="' + iawEchapper(cloture[3]) + '"' : '';
            html += '<pre class="iaw-code"' + langue + '><code>' + iawEchapper(code.join('\n')) + '</code></pre>';
            continue;
        }

        var titre = IAW_RE_TITRE.exec(ligne);
        if (titre) {
            var niveau = titre[1].length;
            var ancre = iawIdUnique(ctx, iawSlug(iawTexteBrut(titre[2])));
            // Un cran plus bas : le h1 de la page est le nom du projet.
            var balise = 'h' + Math.min(6, niveau + 1);
            ctx.titres.push({ niveau: niveau, texte: iawTexteBrut(titre[2]), ancre: ancre });
            html += '<' + balise + ' id="' + iawEchapper(iawIdHtml(ctx.doc, ancre)) + '">'
                + iawEnLigne(titre[2], ctx.doc)
                + ' <a class="iaw-ancre" href="' + iawEchapper('#' + ctx.doc + '/' + ancre) + '" title="Lien vers cette section">#</a>'
                + '</' + balise + '>';
            i++;
            continue;
        }

        if (IAW_RE_FILET.test(ligne)) { html += '<hr>'; i++; continue; }

        if (iawEstTableau(ligne, lignes[i + 1])) {
            var rangees = [ligne, lignes[i + 1]];
            i += 2;
            while (i < lignes.length && /^\s*\|/.test(lignes[i])) { rangees.push(lignes[i]); i++; }
            html += iawTableau(rangees, ctx);
            continue;
        }

        if (IAW_RE_CITATION.test(ligne)) {
            var cites = [];
            while (i < lignes.length && !iawVide(lignes[i])
                   && (IAW_RE_CITATION.test(lignes[i]) || !iawDebutDeBloc(lignes[i], lignes[i + 1]))) {
                cites.push(lignes[i].replace(IAW_RE_CITATION, ''));
                i++;
            }
            html += '<blockquote>' + iawBlocs(cites, ctx) + '</blockquote>';
            continue;
        }

        if (IAW_RE_PUCE.test(ligne)) {
            var liste = iawListe(lignes, i, ctx);
            html += liste.html;
            i = liste.suite;
            continue;
        }

        // Paragraphe : jusqu'à une ligne vide ou un autre bloc. Deux
        // espaces en fin de ligne forcent un retour à la ligne.
        var morceaux = [];
        while (i < lignes.length && !iawVide(lignes[i])
               && (!morceaux.length || !iawDebutDeBloc(lignes[i], lignes[i + 1]))) {
            morceaux.push(lignes[i]);
            i++;
        }
        html += '<p>' + morceaux.map(function(m, k) {
            var rendu = iawEnLigne(m.trim(), ctx.doc);
            return rendu + (k < morceaux.length - 1 ? (/ {2,}$/.test(m) ? '<br>' : ' ') : '');
        }).join('') + '</p>';
    }

    return html;
}

// ------------------------------------------------------------
// Entrée principale
// ------------------------------------------------------------
// Rend { html, titres } : titres = [{ niveau, texte, ancre }] dans
// l'ordre du texte, pour le sommaire.
function iawRendre(markdown, doc) {
    var ctx = { doc: doc || 'texte', ids: {}, titres: [] };
    var lignes = String(markdown == null ? '' : markdown)
        .replace(/^﻿/, '')
        .replace(/\r\n?/g, '\n')
        .replace(/\t/g, '    ')
        .split('\n');
    return { html: iawBlocs(lignes, ctx), titres: ctx.titres };
}

// Le sommaire : les titres de niveau 2 et 3 du texte (le niveau 1 est
// le titre du texte lui-même). Moins de trois entrées : pas de sommaire.
function iawSommaire(titres, doc) {
    var entrees = (titres || []).filter(function(t) { return t.niveau === 2 || t.niveau === 3; });
    if (entrees.length < 3) return '';
    return '<nav class="iaw-sommaire" aria-label="Sommaire"><details open><summary>Sommaire</summary><ul>'
        + entrees.map(function(t) {
            return '<li class="iaw-sommaire-n' + t.niveau + '"><a href="' + iawEchapper('#' + doc + '/' + t.ancre) + '">'
                + iawEchapper(t.texte) + '</a></li>';
        }).join('')
        + '</ul></details></nav>';
}

// ------------------------------------------------------------
// Chargement d'un fichier par le superadmin
// ------------------------------------------------------------
// Rend { id, fichier, titre, markdown, octets } ou { erreur }.
function iawPreparerImport(nom, contenu) {
    var court = String(nom || '').split(/[\\/]/).pop();
    var texte = iawTexteParFichier(court);
    if (!texte) {
        return { erreur: '« ' + court + ' » n\'est pas un texte du projet (attendus : '
            + IAW_TEXTES.map(function(t) { return t.fichier; }).join(', ') + ').' };
    }
    var markdown = String(contenu == null ? '' : contenu).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    if (!markdown.trim()) return { erreur: '« ' + court + ' » est vide.' };
    var octets = iawOctets(markdown);
    if (octets > IAW_OCTETS_MAX) {
        return { erreur: '« ' + court + ' » fait ' + Math.round(octets / 1024) + ' Ko : Firestore n\'en accepte pas plus de '
            + Math.round(IAW_OCTETS_MAX / 1024) + ' par texte.' };
    }
    var h1 = /^#\s+(.+?)\s*$/m.exec(markdown);
    return {
        id: texte.id,
        fichier: texte.fichier,
        titre: h1 ? iawTexteBrut(h1[1]) : texte.fichier,
        markdown: markdown,
        octets: octets
    };
}

// L'onglet et l'ancre d'une adresse « #cartographie/ancre ». Un onglet
// inconnu ramène au premier.
function iawLireHash(hash) {
    var brut = String(hash || '').replace(/^#/, '');
    var barre = brut.indexOf('/');
    var id = barre === -1 ? brut : brut.slice(0, barre);
    var ancre = barre === -1 ? '' : brut.slice(barre + 1);
    try { ancre = decodeURIComponent(ancre); } catch (e) { /* ancre laissée telle quelle */ }
    if (!iawTexteParId(id)) return { id: IAW_TEXTES[0].id, ancre: '' };
    return { id: id, ancre: ancre };
}
