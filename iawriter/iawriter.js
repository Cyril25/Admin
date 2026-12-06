// ============================================================
// iawriter.js — Projet « IA Writer Lab »
// ============================================================
// Trois textes en onglets, dans l'ordre où les lire :
//   1. l'explication simple (architecture grand public) ;
//   2. la cartographie technique ;
//   3. le parcours AI-103, qui relie le programme de la certification
//      aux parties du projet et à leur code.
//
// ⚠ LES TEXTES NE SONT PAS DANS CE DÉPÔT. IA-Writer-Lab est un dépôt
// privé, celui-ci est public : les copier ici les publierait. Ils sont
// dans la collection Firestore « iawriter », lisible par les seuls
// membres qui ont ce projet. Le superadmin les met à jour avec le
// bouton « Mettre à jour les textes », en choisissant les fichiers .md
// du dossier docs/ d'IA-Writer-Lab : la source reste le dépôt privé,
// le hub n'en garde qu'une copie datée.
//
// L'adresse suit l'onglet et la section (#cartographie/ancre) : un
// lien vers une section précise s'envoie tel quel à un collègue.
// ============================================================

var iawTextes = {};       // id → document Firestore
var iawCharge = false;
var iawErreur = null;
var iawAffiche = '';      // onglet dont le texte est à l'écran

function onHubReady() {
    // Le bouton suit le rôle VU : sous impersonation, on montre ce que
    // l'autre voit, donc pas de bouton. Ce sont les règles Firestore qui
    // vérifient le rôle réel au moment d'écrire.
    var bouton = document.getElementById('iaw-btn-import');
    if (bouton) bouton.style.display = estSuperadmin() ? '' : 'none';

    window.addEventListener('hashchange', afficherDepuisHash);
    afficherDepuisHash();
    chargerTextes();
}

function chargerTextes() {
    firebase.firestore().collection('iawriter').get()
        .then(function(snapshot) {
            iawTextes = {};
            snapshot.forEach(function(doc) { iawTextes[doc.id] = doc.data(); });
            iawErreur = null;
        })
        .catch(function(erreur) {
            console.error('Lecture des textes impossible :', erreur);
            iawErreur = erreur;
        })
        .then(function() {
            iawCharge = true;
            iawAffiche = '';
            afficherDepuisHash();
        });
}

// ------------------------------------------------------------
// Affichage
// ------------------------------------------------------------
function afficherDepuisHash() {
    var cible = iawLireHash(window.location.hash);
    rendreOngletsIaw(cible.id);
    if (iawAffiche !== cible.id) {
        rendreTexte(cible.id);
        if (!cible.ancre) window.scrollTo(0, 0);
    }
    if (cible.ancre) {
        var element = document.getElementById(iawIdHtml(cible.id, cible.ancre));
        if (element) element.scrollIntoView();
    }
}

function rendreOngletsIaw(actif) {
    var conteneur = document.getElementById('iaw-onglets');
    if (!conteneur) return;
    conteneur.innerHTML = IAW_TEXTES.map(function(t) {
        return '<a class="vue-btn' + (t.id === actif ? ' active' : '') + '" href="#' + escapeAttr(t.id) + '">'
            + '<i class="' + escapeAttr(t.icone) + '"></i> ' + escapeHtml(t.libelle) + '</a>';
    }).join('');
}

function rendreTexte(id) {
    var zone = document.getElementById('iaw-contenu');
    if (!zone) return;
    var texte = iawTexteParId(id);

    if (!iawCharge) {
        zone.innerHTML = '<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Chargement…</p></div>';
        return;
    }
    iawAffiche = id;

    if (iawErreur) {
        zone.innerHTML = '<div class="error-block"><i class="fa-solid fa-circle-exclamation"></i>'
            + '<strong>Les textes ne se chargent pas.</strong><br>'
            + '<span style="color:var(--color-text-muted)">' + escapeHtml(iawErreur.message) + '</span></div>';
        return;
    }

    var donnees = iawTextes[id];
    if (!donnees || typeof donnees.markdown !== 'string') {
        zone.innerHTML = '<div class="empty-state"><i class="' + escapeAttr(texte.icone) + '"></i>'
            + '<p>Ce texte n\'a pas encore été chargé.</p>'
            + (estSuperadmin()
                ? '<p>« Mettre à jour les textes », puis choisir <code>docs/' + escapeHtml(texte.fichier)
                  + '</code> dans le dossier d\'IA-Writer-Lab.</p>'
                : '')
            + '</div>';
        return;
    }

    var rendu = iawRendre(donnees.markdown, id);
    zone.innerHTML = '<p class="iaw-intro">' + escapeHtml(texte.aide) + '</p>'
        + '<div class="iaw-doc">'
        +   iawSommaire(rendu.titres, id)
        +   '<article class="iaw-texte">' + rendu.html + '</article>'
        + '</div>'
        + '<p class="iaw-source">' + sourceDuTexte(donnees, texte) + '</p>';
}

function sourceDuTexte(donnees, texte) {
    var ko = donnees.octets ? ' (' + Math.max(1, Math.round(donnees.octets / 1024)) + ' Ko)' : '';
    return '<i class="fa-solid fa-code-branch"></i> Copie de '
        + '<a href="' + escapeAttr(iawUrlDepot('docs/' + texte.fichier)) + '" target="_blank" rel="noopener noreferrer">docs/'
        + escapeHtml(texte.fichier) + '</a>' + ko
        + ', chargée le ' + escapeHtml(formatDateFr(donnees.majLe))
        + (donnees.majPar ? ' par ' + escapeHtml(donnees.majPar) : '')
        + '. Le dépôt IA-Writer-Lab reste la source : un texte modifié là-bas se recharge ici.';
}

// ------------------------------------------------------------
// Mise à jour des textes (superadmin)
// ------------------------------------------------------------
function choisirFichiersIaw() {
    var champ = document.getElementById('iaw-fichiers');
    if (champ) champ.click();
}

function lireFichierIaw(fichier) {
    return new Promise(function(resolve, reject) {
        var lecteur = new FileReader();
        lecteur.onload = function() { resolve({ nom: fichier.name, contenu: String(lecteur.result) }); };
        lecteur.onerror = function() { reject(lecteur.error); };
        lecteur.readAsText(fichier, 'utf-8');
    });
}

function importerFichiersIaw(champ) {
    var fichiers = Array.prototype.slice.call((champ && champ.files) || []);
    if (!fichiers.length) return;

    Promise.all(fichiers.map(lireFichierIaw))
        .then(function(lus) {
            var prets = [];
            var refus = [];
            lus.forEach(function(lu) {
                var resultat = iawPreparerImport(lu.nom, lu.contenu);
                if (resultat.erreur) refus.push(resultat.erreur); else prets.push(resultat);
            });
            if (refus.length) showToast(refus.join(' '), 'error');
            if (!prets.length) return null;

            var db = firebase.firestore();
            var lot = db.batch();
            // L'auteur RÉEL, comparé au jeton par les règles.
            var moi = normaliserEmail(HUB.user && HUB.user.email);
            prets.forEach(function(p) {
                lot.set(db.collection('iawriter').doc(p.id), {
                    fichier: p.fichier,
                    titre: p.titre,
                    markdown: p.markdown,
                    octets: p.octets,
                    majPar: moi,
                    majLe: firebase.firestore.FieldValue.serverTimestamp()
                });
            });
            return lot.commit().then(function() {
                showToast(prets.length + ' texte(s) mis à jour : '
                    + prets.map(function(p) { return p.fichier; }).join(', ') + '.', 'success');
                chargerTextes();
            });
        })
        .catch(function(erreur) {
            console.error(erreur);
            showToast('Mise à jour impossible : ' + erreur.message, 'error');
        })
        .then(function() {
            // Rechoisir les mêmes fichiers doit relancer la mise à jour.
            if (champ) champ.value = '';
        });
}
