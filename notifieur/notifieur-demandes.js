// ============================================================
// notifieur-demandes.js — Les demandes envoyees depuis le site du gite
// ============================================================
// Les formulaires d'ofildudoubs.fr sont enregistres par le Worker
// `menage-state` dans la base D1 `menage`, table `demandes`. Le notifieur
// lit celles dont `telegram_le` est vide et les annonce sur le canal du
// gite. Fonctions pures ici ; la lecture et l'envoi sont dans worker.js.
//
// ⚠ TOUT VIENT D'INCONNUS. Chaque champ passe par `echapper`, sinon un
// simple « < » dans un message ferait refuser l'envoi par Telegram.
// ============================================================
const { libelleLangue } = require('./notifieur-sejours.js');

// Telegram refuse au-dela de 4096 caracteres, balises comprises.
const MESSAGE_MAX = 1500;

function echapper(texte) {
    return String(texte == null ? '' : texte)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function jourLong(iso) {
    return new Intl.DateTimeFormat('fr-FR', {
        weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
    }).format(new Date(iso + 'T00:00:00Z'));
}

function cleDemande(demande) {
    return 'demande:' + demande.id;
}

function texteDemande(demande) {
    const sejour = !!(demande.arrivee && demande.depart);
    const lignes = ['📩 <b>' + (sejour ? 'Demande de séjour' : 'Message depuis le site') + '</b>'];

    if (sejour) {
        const nuits = Math.round((Date.parse(demande.depart) - Date.parse(demande.arrivee)) / 86400000);
        lignes.push('<b>' + jourLong(demande.arrivee) + ' → ' + jourLong(demande.depart) + '</b>');
        lignes.push(nuits + (nuits > 1 ? ' nuits' : ' nuit')
            + (demande.personnes ? ' · ' + demande.personnes + ' pers.' : ''));
    }

    lignes.push('');
    const langue = libelleLangue(demande.langue);
    lignes.push('👤 ' + echapper(demande.nom) + (langue ? ' · ' + langue : ''));
    lignes.push('✉️ ' + echapper(demande.email));
    if (demande.telephone) lignes.push('📞 ' + echapper(demande.telephone));

    if (demande.message) {
        const long = demande.message.length > MESSAGE_MAX;
        lignes.push('');
        lignes.push('<i>' + echapper(demande.message.slice(0, MESSAGE_MAX)) + (long ? '…' : '') + '</i>');
    }
    return lignes.join('\n');
}

module.exports = { texteDemande, cleDemande, MESSAGE_MAX };
