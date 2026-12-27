/* Tableau de bord sans serveur. Lit l'état écrit par la régie dans un dépôt privé, et lui envoie des commandes en commentaire d'un ticket.
   Le jeton GitHub reste dans ce navigateur et ne part que vers api.github.com. Rien d'autre n'est chargé. */
const $ = s => document.querySelector(s);
const ech = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const PROPRIO = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : 'moi', DEPOT = `${PROPRIO}/usine-regie`;
const API = `https://api.github.com/repos/${DEPOT}`, WEB = `https://github.com/${DEPOT}`, CLAUDE = 'https://claude.ai/code/routines', CLE = 'usine.jeton';
const NOUVEAU = `https://github.com/settings/personal-access-tokens/new?name=${encodeURIComponent('Tableau de bord ' + (/Mobi|Android/i.test(navigator.userAgent) ? 'téléphone' : 'PC'))}&target_name=${PROPRIO}&expires_in=90&contents=read&issues=write`;
const LANGUE = {fr: 'français', en: 'anglais'}, RESEAU = {youtube: 'YouTube', instagram: 'Instagram', tiktok: 'TikTok'}, PF = ['youtube', 'instagram'], TOUS = [...PF, 'tiktok'];
const ETAT = {fabrication: 'En fabrication', retouche: 'En fabrication', refusee: 'Refusée par le contrôle', prete: 'À approuver', accordee: 'Programmée', en_partie: 'En ligne en partie', en_ligne: 'En ligne', ecartee: 'Écartée'};
const nb = x => x == null ? '–' : x.toLocaleString('fr-FR'), pct = x => x == null ? '–' : Math.round(x * 100) + ' %';
const pl = (n, un, des) => `${nb(n)} ${n < 2 ? un : des}`;
const maj1 = s => s.charAt(0).toUpperCase() + s.slice(1);
const date = (iso, o = {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) => iso ? new Date(iso).toLocaleString('fr-FR', o) : '';
const duree = s => s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min` : s >= 172800 ? `${Math.floor(s / 86400)} j` : `${Math.floor(s / 3600)} h ${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}`;
const bouton = (texte, action, d = {}, classe = '', extra = '') => `<button class="${classe}" data-action="${action}" data-d="${ech(JSON.stringify(d))}" ${extra}>${ech(texte)}</button>`;
const lien = (texte, url, classe = '') => /^https:\/\//.test(url || '') ? `<a class="${classe}" href="${ech(url)}" target="_blank" rel="noopener noreferrer">${ech(texte)}</a>` : ech(texte);

let E = null, S = null, filtre = 'toutes', langueCourbe = 'toutes', tri = {cle: 'publie_le', sens: -1};
let attente = []; // commandes envoyées, pas encore visibles dans l'état
const vues = {}, images = {};
const garde = {lire: k => { try { return localStorage.getItem(k); } catch { return null; } }, poser: (k, v) => localStorage.setItem(k, v), oter: k => { try { localStorage.removeItem(k); } catch { /* stockage fermé */ } }};
let jeton = garde.lire(CLE);

/* ---------- Échanges avec GitHub ---------- */
class Souci extends Error { constructor(texte, code) { super(texte); this.code = code; } }
async function github(chemin, {brut = false, envoi = null, cle = jeton} = {}) {
  const r = await fetch(API + chemin, {method: envoi ? 'POST' : 'GET', cache: 'no-store', credentials: 'omit', body: envoi && JSON.stringify(envoi),
    headers: {Authorization: `Bearer ${cle}`, Accept: `application/vnd.github${brut ? '.raw' : ''}+json`, 'X-GitHub-Api-Version': '2022-11-28'}});
  if (r.ok) return r;
  if (r.status === 401) throw new Souci('GitHub ne reconnaît plus ce jeton : il a expiré ou il a été supprimé.', 401);
  if (r.status === 403 || r.status === 429) throw new Souci(envoi ? 'Ce jeton ne peut pas écrire. Il lui faut Issues en « Read and write ».' : 'GitHub refuse la lecture pour l’instant. Nouvel essai dans une minute.', r.status);
  throw new Souci(`GitHub a répondu ${r.status}.`, r.status);
}
async function lireEtat(cle = jeton) {
  try { return await (await github('/contents/regie.tableau.json?ref=etat', {brut: true, cle})).json(); } catch (x) {
    if (x.code !== 404) throw x;
    await github('', {cle}).catch(y => { throw y.code === 404 ? new Souci('Ce jeton n’ouvre pas usine-regie. Vérifiez « Only select repositories ».', 404) : y; });
    throw new Souci('La régie n’a pas encore envoyé son état, ou le jeton n’a pas Contents en lecture. Lancez un passage : Actions, Régie, Run workflow.', 0);
  }
}
/* Un commentaire peut porter plusieurs commandes, une par ligne. La régie répond dans le même ticket. */
async function commander(nom, lignes, production = null) {
  try {
    const r = await (await github(`/issues/${E.ticket}/comments`, {envoi: {body: lignes.join('\n')}})).json();
    attente.push({id: r.id, le: r.created_at, nom, production, reponse: null});
    dessiner(); suivre(4000);
    return true;
  } catch (x) { annoncer(x.message, true); return false; }
}
async function reponses() {
  const ouvertes = attente.filter(a => !a.reponse);
  if (!ouvertes.length) return;
  const cs = await (await github(`/issues/${E.ticket}/comments?per_page=100&since=${encodeURIComponent(ouvertes[0].le)}`)).json();
  const rs = cs.filter(c => c.id > ouvertes[0].id && c.user.login === 'github-actions[bot]' && !c.body.startsWith('@'));
  ouvertes.forEach((a, i) => { if (rs[i]) { a.reponse = rs[i].body.replace(/`/g, ''); a.repondu = rs[i].created_at; } });
}
const propre = s => String(s).replace(/\s+/g, ' ').trim();
const occupee = p => attente.some(a => a.production === p && !a.vu);

let minuterie;
function annoncer(texte, erreur = false) {
  const a = $('#annonce');
  ($('dialog[open]') || document.body).append(a);
  a.textContent = texte; a.className = 'vu' + (erreur ? ' erreur' : '');
  clearTimeout(minuterie); minuterie = setTimeout(() => a.className = '', erreur ? 9000 : 4500);
}
/* Rend false si la personne annule, sinon le texte saisi ou true. */
function demander(titre, texte, oui, {danger = false, champ = null, requis = false, type = 'text'} = {}) {
  const q = $('#question'), v = $('#q-valeur');
  $('#q-titre').textContent = titre; $('#q-texte').textContent = texte;
  $('#q-champ').hidden = !champ; $('#q-champ span').textContent = champ || ''; v.value = ''; v.type = type; v.required = !!champ && requis; v.maxLength = 500;
  const b = $('#q-oui'); b.textContent = oui; b.className = danger ? 'danger' : 'principal';
  q.returnValue = ''; q.showModal();
  return new Promise(ok => q.addEventListener('close', () => ok(q.returnValue !== 'oui' ? false : champ ? {texte: propre(v.value)} : true), {once: true}));
}
function poser(id, html) {
  if (vues[id] === html) return false;
  const el = $('#' + id), ouverts = [...el.querySelectorAll('details[open]')].map(x => x.dataset.cle);
  el.innerHTML = html; vues[id] = html;
  el.querySelectorAll('details').forEach(x => { if (ouverts.includes(x.dataset.cle)) x.open = true; });
  return true;
}

/* ---------- Connexion ---------- */
function dessinerConnexion(message = '') {
  E = S = null;
  document.body.classList.add('ferme');
  document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== 'connexion');
  $('#panne').hidden = !message; $('#panne').textContent = message; $('#taches').textContent = ''; delete vues.taches;
  poser('connexion', `<h1>Relier cet appareil</h1>
    <p class="aide">Cette page est vide tant que vous ne lui donnez pas un jeton GitHub. Il reste dans ce navigateur. Faites-en un par appareil : si vous perdez le téléphone, vous supprimez le sien seulement.</p>
    <ol class="etapes">
      <li><p>Ouvrez la page de création. Le nom, la durée de 90 jours et les droits devraient être déjà remplis.</p>${lien('Créer le jeton sur GitHub', NOUVEAU, 'lien-bouton')}</li>
      <li><p>Dans <b>Repository access</b>, choisissez <b>Only select repositories</b>, puis <code>usine-regie</code> seul.</p></li>
      <li><p>Dans <b>Permissions</b>, vérifiez : <b>Contents</b> en « Read-only », <b>Issues</b> en « Read and write ». Rien d’autre, à part Metadata que GitHub ajoute.</p></li>
      <li><p>Créez le jeton, copiez-le et collez-le ici.</p><form id="f-jeton"><input id="jeton" type="password" autocomplete="off" spellcheck="false" aria-label="Jeton GitHub" placeholder="github_pat_…" required><button class="principal">Relier cet appareil</button></form></li>
    </ol>`);
}
async function relier() {
  const v = $('#jeton').value.trim(), b = $('#f-jeton button');
  if (!v.startsWith('github_pat_')) return annoncer(/^gh[a-z]_/.test(v) ? 'Ce type de jeton ouvre tous vos dépôts. Créez un « fine-grained token » avec le bouton ci-dessus.' : 'Un jeton de ce type commence par github_pat_.', true);
  b.disabled = true;
  try {
    recevoir(await lireEtat(v));
    jeton = v; garde.poser(CLE, v); $('#jeton').value = '';
    $('#panne').hidden = true; $('#annonce').className = ''; document.body.classList.remove('ferme');
    afficher(); suivre();
  } catch (x) { E = null; annoncer(x instanceof TypeError ? 'GitHub ne répond pas. Vérifiez la connexion.' : x.message, true); } finally { b.disabled = false; }
}

/* ---------- Accueil ---------- */
const jouable = p => !['ecartee', 'en_ligne', 'fabrication', 'retouche', 'refusee'].includes(p.cle);
const reste = l => E.reseaux.some(pf => !['publie', 'annule'].includes(l.envois[pf]?.statut));
const aApprouver = p => E.reglages.mode === 'auto' || !jouable(p) ? [] : p.langues.filter(l => l.etat === 'acceptee' && l.legendes_pretes && l.video && !l.approuvee && reste(l));
const cleDe = p => p.cle === 'prete' && !aApprouver(p).length ? 'accordee' : p.cle;
const enLangues = ls => ls.map(l => LANGUE[l.langue]).join(' et en ');
const voir = p => bouton('Voir', 'aller', {ou: 'videos', production: p.id});
function dessinerAccueil() {
  const attendent = E.productions.filter(p => aApprouver(p).length), f = E.productions.find(p => p.cle === 'fabrication' || p.cle === 'refusee'), soucis = [];
  const retard = (Date.now() - new Date(E.passage)) / 1000;
  if (retard > 36000) soucis.push(['La régie ne passe plus', `Dernier passage il y a ${duree(retard)}.`, lien('Voir sur GitHub', WEB + '/actions', 'lien-bouton')]);
  for (const a of E.alertes) soucis.push(['Dernier passage', a, '']);
  for (const p of E.productions) if (p.cle !== 'ecartee') for (const l of p.langues) for (const pf of E.reseaux) {
    const x = l.envois[pf], ou = `${RESEAU[pf]} en ${LANGUE[l.langue]}`;
    if (x?.statut === 'erreur') soucis.push([p.titre, `L’envoi sur ${ou} a échoué.`, voir(p)]);
    if (x?.statut === 'a_verifier') soucis.push([p.titre, `${ou} : envoi incertain. Regardez le compte avant de renvoyer.`, voir(p)]);
  }
  for (const p of E.productions.filter(jouable)) for (const pf of E.reseaux) { // un réseau ajouté après la planification n'a pas de créneau
    const ls = p.langues.filter(l => l.etat === 'acceptee' && l.legendes_pretes && !l.envois[pf]);
    if (ls.length) soucis.push([p.titre, `${RESEAU[pf]} en ${enLangues(ls)} : pas programmé. Programmez l’envoi, ou notez-le s’il est déjà en ligne.`, voir(p)]);
  }
  for (const p of E.productions.filter(p => p.cle === 'refusee')) soucis.push([p.titre, 'Refusée par le contrôle. Claude la corrigera à sa prochaine session.', voir(p)]);
  if (!E.reglages.publication_active) soucis.push(['Publication automatique fermée', 'Même approuvées, les vidéos ne partiront pas.', bouton('Réglages', 'aller', {ou: 'reglages'})]);
  const afaire = [...attendent.map(p => [p.titre, `Attend votre accord en ${enLangues(aApprouver(p))}.`, bouton('Regarder', 'aller', {ou: 'videos', production: p.id}, 'principal')]), ...soucis];
  const accord = x => E.reglages.mode === 'auto' || E.productions.find(p => p.id === x.production)?.langues.find(l => l.langue === x.langue)?.approuvee;
  const n = attendent.length;
  poser('accueil', `
    <div class="tete"><h1>${E.pause ? 'La chaîne est en pause' : n > 1 ? `${n} vidéos attendent votre accord` : n ? 'Une vidéo attend votre accord' : soucis.length ? 'Un point à regarder' : 'Tout roule'}</h1></div>
    <p class="aide">Dernier passage de la régie : ${date(E.passage)}. Dernière livraison de Claude : ${date(E.derniere_livraison) || 'aucune'}.</p>
    ${f ? `<div><h2>${ech(f.titre)}</h2><ol class="chaine">${E.etapes.map((x, i) => `<li class="${i < f.etape ? 'fait' : i === f.etape ? 'encours' : ''}">${ech(x)}</li>`).join('')}</ol></div>` : ''}
    <div class="deux">
      <div><h2>À faire</h2><div class="lignes">${afaire.map(([t, d, b]) => `<div class="item"><div><strong>${ech(t)}</strong><p>${ech(d)}</p></div>${b}</div>`).join('') || '<p class="rien">Rien n’attend votre décision.</p>'}</div></div>
      <div><h2>Prochains envois</h2><div class="lignes">${E.prevus.slice(0, 10).map(x => `<div class="item"><div><strong>${maj1(date(x.quand))}</strong><p>${RESEAU[x.plateforme]} en ${LANGUE[x.langue]} : ${ech(x.titre)}${accord(x) ? '' : ' <b>(attend votre accord)</b>'}</p></div></div>`).join('') || '<p class="rien">Aucun envoi programmé.</p>'}</div>${bouton('Voir et changer le programme', 'aller', {ou: 'programme'}, 'discret')}</div>
    </div>
    <div><h2>Journal</h2><div class="lignes journal">${E.journal.slice(0, 20).map(j => `<div class="item"><time>${date(j.quand, {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'})}</time><span class="${j.niveau === 'erreur' || j.niveau === 'alerte' ? j.niveau : ''}">${ech(maj1(j.etape))} : ${ech(j.message.length > 170 ? j.message.slice(0, 170) + '…' : j.message)}</span></div>`).join('') || '<p class="rien">Vide pour l’instant.</p>'}</div></div>`);
}

/* ---------- Vidéos ---------- */
const FILTRES = {toutes: ['Toutes', p => p.cle !== 'ecartee'], accord: ['À approuver', p => aApprouver(p).length], programmees: ['Programmées', p => E.prevus.some(x => x.production === p.id) && !aApprouver(p).length], en_ligne: ['En ligne', p => p.cle === 'en_ligne' || p.cle === 'en_partie'], ecartee: ['Écartées', p => p.cle === 'ecartee']};
function compteDe(p, l, pf, off) {
  const x = l.envois[pf], s = x?.statut, d = {production: p.id, langue: l.langue, plateforme: pf};
  const enLigne = bouton('Déjà en ligne', 'publie', d, '', off);
  const droite = s === 'publie' ? (x.url ? lien('Ouvrir', x.url) : 'en ligne') : s === 'prevu' ? bouton(date(x.prevu_le), 'deplacer', {...d, comptes: [pf], jour: paris(x.prevu_le).split(' ')[0], heure: paris(x.prevu_le).split(' ')[1]}, 'discret', `${off} aria-label="Déplacer l’envoi sur ${RESEAU[pf]}, prévu ${date(x.prevu_le)}"`) : s === 'annule' ? 'annulé' : s === 'en_envoi' ? 'envoi en cours'
    : ['erreur', 'a_verifier'].includes(s) ? `<span class="choixdeux">${bouton('Renvoyer', 'renvoyer', d, '', off)}${enLigne}</span>`
    : s === 'perime' ? '<small>nouveau créneau au prochain passage</small>'
    : jouable(p) && l.etat === 'acceptee' && l.legendes_pretes ? `<span class="choixdeux">${bouton('Programmer', 'programmer', d, '', off)}${enLigne}</span>` : '–';
  return `<div><span>${RESEAU[pf]}</span>${droite}</div>${x?.erreur ? `<span class="souci">${ech(x.erreur.slice(0, 220))}</span>` : ''}`;
}
function version(p, l) {
  const dit = {acceptee: l.approuvee ? 'approuvée' : 'contrôlée', refusee: 'refusée', ecartee: 'écartée', a_controler: 'à contrôler', absente: ''}[l.etat], off = occupee(p.id) ? 'disabled' : '', d = {production: p.id, langue: l.langue};
  const remarques = [...l.defauts, ...l.remarques], attend = aApprouver(p).includes(l), autre = p.langues.length > 1;
  return `<div class="version"><div class="haut"><b>${maj1(LANGUE[l.langue])}</b><span>${dit}</span></div>
    ${l.video ? `<a class="couv" href="${ech(`${WEB}/releases/download/${l.video}`)}" target="_blank" rel="noopener noreferrer" aria-label="Voir la vidéo en ${LANGUE[l.langue]} : ${ech(p.titre)}">${l.couverture ? `<img data-couv="${ech(l.couverture)}" alt="">` : ''}<span>Voir la vidéo</span></a>` : `<div class="vide">${p.cle === 'en_ligne' || l.etat === 'acceptee' ? 'Vidéo non gardée sur GitHub' : 'Pas encore de vidéo'}</div>`}
    ${l.titre ? `<p class="titre">${ech(l.titre)}</p>` : ''}
    ${l.note != null ? `<p class="aide">${l.duree ? Math.round(l.duree) + ' s, ' : ''}note ${ech(l.note)} sur 100</p>` : ''}
    ${l.raison ? `<p class="aide">${ech(l.raison)}</p>` : ''}
    ${l.video && (p.cle === 'ecartee' || l.etat === 'ecartee') ? `<div class="accord">${bouton('Remettre en jeu', 'restaurer', d, '', off)}</div>` : ''}
    ${attend ? `<div class="accord">${bouton('Approuver', 'approuver', d, 'principal', off)}${autre ? bouton('Refuser', 'refuser', d, 'discret', off) : ''}</div>` : l.approuvee && jouable(p) && reste(l) && E.reglages.mode !== 'auto' ? `<div class="accord">${bouton('Retirer mon accord', 'retirer', d, 'discret', off)}</div>` : ''}
    ${l.etat !== 'acceptee' && !Object.keys(l.envois).length ? '' : `<div class="comptes">${E.reseaux.map(pf => compteDe(p, l, pf, off)).join('')}</div>`}
    ${remarques.length ? `<details data-cle="r-${ech(p.id)}-${l.langue}"><summary>Remarques (${remarques.length})</summary><ul>${remarques.map(r => `<li>${ech(r)}</li>`).join('')}</ul></details>` : ''}
    ${Object.keys(l.legendes).length ? `<details data-cle="l-${ech(p.id)}-${l.langue}"><summary>Légendes</summary>${Object.entries(l.legendes).map(([pf, t]) => `<p><b>${RESEAU[pf] || ech(pf)}</b>\n${ech(t)}</p>`).join('')}</details>` : ''}</div>`;
}
function dessinerVideos() {
  const liste = E.productions.filter(FILTRES[filtre][1]);
  poser('videos', `<div class="tete"><h1>Vidéos</h1><div class="filtres" role="group" aria-label="Filtrer">${Object.entries(FILTRES).map(([k, [n, f]]) => `<button data-action="filtrer" data-d='{"cle":"${k}"}' aria-pressed="${k === filtre}">${n} ${E.productions.filter(f).length}</button>`).join('')}</div></div>
    <p class="aide">Les vidéos s’ouvrent sur GitHub : il faut y être connecté dans ce navigateur.</p>
    <div>${liste.map(p => {
      const a = aApprouver(p), off = occupee(p.id) ? 'disabled' : '', cle = cleDe(p), partie = p.langues.some(l => Object.values(l.envois).some(x => ['publie', 'en_envoi', 'a_verifier'].includes(x.statut)));
      return `<article id="v-${ech(p.id)}"><div><span class="etat ${cle}">${ETAT[cle]}</span><h3>${ech(p.titre)}</h3><p class="aide">${maj1(date(p.cree_le, {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'}))}</p>
        ${p.angle ? `<p class="aide" style="margin-top:8px">${ech(p.angle)}</p>` : ''}
        <div class="boutons">${a.length > 1 ? bouton('Approuver les deux', 'approuver', {production: p.id}, 'principal', off) : ''}${jouable(p) && !partie ? bouton('Écarter cette vidéo', 'refuser', {production: p.id}, 'discret', off) : ''}</div></div>
        ${p.langues.map(l => version(p, l)).join('')}</article>`;
    }).join('') || '<p class="rien">Aucune vidéo dans cette catégorie.</p>'}</div>`);
  document.querySelectorAll('#videos img[data-couv]').forEach(i => images[i.dataset.couv] ? i.src = images[i.dataset.couv] : guet.observe(i));
}
const guet = new IntersectionObserver(xs => xs.filter(x => x.isIntersecting).forEach(async ({target: i}) => { // une couverture ne se télécharge que si on arrive dessus
  guet.unobserve(i);
  const k = i.dataset.couv;
  try { images[k] ||= URL.createObjectURL(new Blob([await (await github(`/contents/${k.split('/').map(encodeURIComponent).join('/')}?ref=etat`, {brut: true})).arrayBuffer()], {type: 'image/jpeg'})); i.src = images[k]; } catch { i.remove(); }
}), {rootMargin: '300px'});

/* ---------- Programme ---------- */
const PASSAGES = ['07:20', '09:20', '12:10', '14:30', '17:10', '18:40', '20:30', '23:10']; // la régie n'envoie qu'à ses passages (regie.yml)
const paris = x => new Date(x).toLocaleString('sv-SE', {timeZone: 'Europe/Paris'}).slice(0, 16); // « 2027-01-15 18:40 »
const jourPlus = (j, n) => { const d = new Date(j + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nomJour = j => maj1(new Date(j + 'T12:00:00Z').toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC'}).replace(/ 1 /, ' 1er '));
const heureFr = h => h.replace(':', ' h ');
function envois() { // un envoi par vidéo, langue et heure, avec tous ses comptes
  const g = {};
  for (const p of E.productions) if (p.cle !== 'ecartee') for (const l of p.langues) for (const pf of E.reseaux) {
    const x = l.envois[pf], iso = x?.statut === 'prevu' ? x.prevu_le : x?.statut === 'publie' ? x.publie_le : null;
    if (!iso) continue;
    const [jour, heure] = paris(iso).split(' '), k = [jour, heure, p.id, l.langue, x.statut].join('|');
    (g[k] ||= {jour, heure, p, l, statut: x.statut, comptes: []}).comptes.push(pf);
  }
  return Object.values(g).sort((a, b) => (a.jour + a.heure).localeCompare(b.jour + b.heure));
}
function dessinerProgramme() {
  const tous = envois(), [auj, maintenant] = paris(Date.now()).split(' '), aVenir = tous.filter(x => x.statut === 'prevu');
  const fin = [jourPlus(auj, 6), ...aVenir.map(x => x.jour)].sort().pop(), jours = [];
  for (let j = auj; j <= fin && jours.length < 92; j = jourPlus(j, 1)) jours.push(j);
  const carte = x => {
    const accord = E.reglages.mode === 'auto' || x.l.approuvee, passe = x.statut === 'publie';
    return {h: x.heure, html: `<li class="${passe ? 'passe' : accord ? 'accorde' : 'attend'}"><time>${heureFr(x.heure)}</time><div><strong>${ech(x.p.titre)}</strong><p>${maj1(LANGUE[x.l.langue])} : ${x.comptes.map(c => RESEAU[c]).join(', ')}</p>
      <p><b>${passe ? 'En ligne' : accord ? 'Partira seule' : 'Attend votre accord'}</b></p>
      ${passe ? '' : `<div class="boutons">${bouton('Déplacer', 'deplacer', {production: x.p.id, langue: x.l.langue, jour: x.jour, heure: x.heure, comptes: x.comptes}, '', occupee(x.p.id) ? 'disabled' : '')}${accord ? '' : bouton('Regarder', 'aller', {ou: 'videos', production: x.p.id}, 'discret')}</div>`}</div></li>`};
  };
  poser('programme', `<div class="tete"><h1>Programme</h1><span class="aide">${pl(aVenir.reduce((n, x) => n + x.comptes.length, 0), 'envoi à venir', 'envois à venir')}</span></div>
    ${E.pause || !E.reglages.publication_active ? `<div class="bandeau rouge">${E.pause ? 'La chaîne est en pause' : 'La publication est fermée'} : rien ne partira avant que vous la rouvriez dans Réglages.</div>` : ''}
    <div class="jours">${jours.map(j => {
      const du = tous.filter(x => x.jour === j), libres = Object.entries(E.reglages.creneaux).flatMap(([l, hs]) => hs.filter(h => (j > auj || h > maintenant) && !du.some(x => x.heure === h && x.l.langue === l)).map(h => ({h, html: `<li class="libre"><time>${heureFr(ech(h))}</time><div>${maj1(LANGUE[l])} : libre</div></li>`})));
      const ls = [...du.filter(x => x.statut === 'prevu').map(carte), ...libres].sort((a, b) => a.h.localeCompare(b.h)), faits = du.filter(x => x.statut === 'publie');
      return `<div class="jour"><h2>${j === auj ? 'Aujourd’hui' : nomJour(j)}</h2>${faits.length ? `<details data-cle="faits-${j}"><summary>${pl(faits.reduce((n, x) => n + x.comptes.length, 0), 'envoi déjà en ligne', 'envois déjà en ligne')}</summary><ul>${faits.map(x => carte(x).html).join('')}</ul></details>` : ''}<ul>${ls.map(x => x.html).join('') || '<li class="libre"><div>Plus rien aujourd’hui.</div></li>'}</ul></div>`;
    }).join('')}</div>
    <p class="aide">Heures de Paris. Une vidéo part au passage de la régie qui suit son heure, parfois quelques minutes après. Sans votre accord, elle ne part pas et son créneau est repoussé.</p>`);
}
function choisirDate(d) {
  const p = prod(d), q = $('#deplacement'), auj = paris(Date.now()).split(' ')[0], tous = d.comptes;
  $('#d-texte').textContent = `${p.titre}, en ${LANGUE[d.langue]}. Prévu ${nomJour(d.jour).toLowerCase()} à ${heureFr(d.heure)}.`;
  $('#d-comptes').innerHTML = (tous.length > 1 ? `<option value="">Tous : ${tous.map(c => RESEAU[c]).join(', ')}</option>` : '') + tous.map(c => `<option value="${c}">${RESEAU[c]}${tous.length > 1 ? ' seulement' : ''}</option>`).join('');
  $('#d-date').min = auj; $('#d-date').max = jourPlus(auj, 89); $('#d-date').value = d.jour < auj ? auj : d.jour;
  const heures = () => {
    const [j, h] = paris(Date.now() + 12e4).split(' '), garde = $('#d-heure').value || d.heure, jour = $('#d-date').value, usuels = E.reglages.creneaux[d.langue] || [];
    const dispo = [...new Set([...PASSAGES, ...usuels, ...(jour === d.jour ? [d.heure] : [])])].sort().filter(x => jour > j || x > h);
    $('#d-heure').innerHTML = [['Vos créneaux', dispo.filter(x => usuels.includes(x))], ['Autres passages', dispo.filter(x => !usuels.includes(x))]].filter(([, xs]) => xs.length).map(([n, xs]) => `<optgroup label="${n}">${xs.map(x => `<option value="${ech(x)}">${ech(heureFr(x))}</option>`).join('')}</optgroup>`).join('');
    if (dispo.includes(garde)) $('#d-heure').value = garde;
    verifier();
  };
  const verifier = () => {
    const jour = $('#d-date').value, heure = $('#d-heure').value, vises = $('#d-comptes').value ? [$('#d-comptes').value] : tous;
    const autres = envois().filter(x => x.jour === jour && x.l.langue === d.langue && x.p.id !== d.production), occupe = autres.filter(x => x.heure === heure && x.statut === 'prevu' && x.comptes.some(c => vises.includes(c)));
    const plein = vises.filter(c => !occupe.some(x => x.comptes.includes(c)) && autres.filter(x => x.comptes.includes(c)).length >= E.reglages.max_par_jour);
    const pareil = jour === d.jour && heure === d.heure;
    $('#d-info').textContent = !heure ? 'Plus aucun passage ce jour-là.' : plein.length ? `Ce jour est complet sur ${plein.map(c => RESEAU[c]).join(' et ')} : ${pl(E.reglages.max_par_jour, 'envoi', 'envois')} au plus.` : occupe.length ? `« ${occupe[0].p.titre} » est prévue à cette heure : les deux vidéos échangeront leur place.` : '';
    $('#d-oui').disabled = !jour || !heure || pareil || plein.length > 0;
  };
  $('#d-heure').innerHTML = ''; heures();
  $('#d-date').oninput = heures; $('#d-heure').oninput = verifier; $('#d-comptes').oninput = verifier;
  q.returnValue = ''; q.showModal();
  return new Promise(ok => q.addEventListener('close', () => ok(q.returnValue === 'oui' && {jour: $('#d-date').value, heure: $('#d-heure').value, compte: $('#d-comptes').value}), {once: true}));
}

/* ---------- Statistiques ---------- */
const PALIERS = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 1000000];
const COLONNES = [['titre', 'Vidéo'], ['compte', 'Compte'], ['vues', 'Vues'], ['retention', 'Regardé'], ['likes', 'J’aime'], ['commentaires', 'Commentaires'], ['partages', 'Partages'], ['abonnes', 'Abonnés'], ['publie_le', 'En ligne']];
function dessinerStatistiques() {
  if (!S) return poser('statistiques', '<h1>Statistiques</h1><p class="aide">Chargement…</p>');
  const occupe = occupee('statistiques'), releve = S.comptes.map(c => c.releve_le).filter(Boolean).sort().pop();
  const avecTikTok = S.videos.some(v => v.plateforme === 'tiktok'), yt = S.comptes.filter(c => c.plateforme === 'youtube'), t90 = Date.now() - 90 * 864e5;
  const vues90 = l => S.videos.filter(v => v.plateforme === 'youtube' && v.langue === l && new Date(v.publie_le) > t90).reduce((s, v) => s + (v.vues || 0), 0);
  const barre = (nom, x, but) => `<div class="objectif"><span>${nom}</span><i style="--p:${Math.min(100, x / but * 100)}%${x ? '' : ';--mini:0px'}"></i><span>${nb(x)} sur ${nb(but)}</span></div>`;
  const lignes = [...S.videos].sort((a, b) => { const v = x => tri.cle === 'compte' ? x.plateforme + x.langue : x[tri.cle]; const [p, q] = [v(a), v(b)]; return p == null ? 1 : q == null ? -1 : (p < q ? -1 : p > q ? 1 : 0) * tri.sens; });
  const change = poser('statistiques', `<div class="tete"><h1>Statistiques</h1><div class="boutons"><span class="aide">${releve ? 'Relevé ' + date(releve) : ''}</span>${bouton('Actualiser', 'actualiser', {}, 'principal', occupe ? 'disabled' : '')}</div></div>
    ${releve ? `<div class="girafes">${S.comptes.map((c, i) => { const a = c.abonnes ?? 0, but = PALIERS.find(p => p > a) || a; return `<figure><canvas width="208" height="336" data-cou="${a / but}" aria-hidden="true"></canvas><figcaption><strong>${nb(c.abonnes)}</strong>${a < 2 ? 'abonné' : 'abonnés'}<br>${RESEAU[c.plateforme]} en ${LANGUE[c.langue]}<small>${c.gagnes_7j > 0 ? `+${nb(c.gagnes_7j)} en 7 jours<br>` : ''}Prochain palier : ${nb(but)}</small></figcaption></figure>`; }).join('')}</div>`
      : `<p class="aide">Aucun relevé pour l’instant. Cliquez sur Actualiser : la régie interroge les comptes${S.videos.length ? '' : ', même avant la première publication'}.</p>`}
    <div><div class="tete"><h2>Vues cumulées</h2><div class="boutons"><div class="legende"><span><i style="background:var(--serie1)"></i>YouTube</span><span><i style="background:var(--serie2)"></i>Instagram</span>${avecTikTok ? '<span><i style="background:var(--serie3)"></i>TikTok</span>' : ''}</div>
      <div class="filtres" role="group" aria-label="Langue">${[['toutes', 'Toutes'], ['fr', 'Français'], ['en', 'Anglais']].map(([k, n]) => `<button data-action="courbe" data-d='{"cle":"${k}"}' aria-pressed="${k === langueCourbe}">${n}</button>`).join('')}</div></div></div><div class="graphe" id="graphe"></div></div>
    <div><h2>Par vidéo</h2>${lignes.length ? `<div class="defile" tabindex="0"><table><thead><tr>${COLONNES.map(([k, n]) => `<th aria-sort="${tri.cle === k ? (tri.sens > 0 ? 'ascending' : 'descending') : 'none'}"><button data-action="trier" data-d='{"cle":"${k}"}'>${n}${tri.cle === k ? (tri.sens > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead>
      <tbody>${lignes.map(v => `<tr><td>${lien(v.titre, v.url)}</td><td>${RESEAU[v.plateforme]} ${LANGUE[v.langue]}</td><td>${nb(v.vues)}</td><td>${pct(v.retention)}</td><td>${nb(v.likes)}</td><td>${nb(v.commentaires)}</td><td>${nb(v.partages)}</td><td>${nb(v.abonnes)}</td><td>${duree(v.age_h * 3600)}</td></tr>`).join('')}</tbody></table></div>
      <p class="aide" style="margin-top:12px">« Regardé » est la part moyenne de la vidéo vue par chaque personne. YouTube la donne, avec les partages et les abonnés gagnés, avec un à deux jours de retard. Comparez surtout des vidéos en ligne depuis la même durée.</p>` : '<p class="rien">Les résultats s’afficheront ici après la première publication.</p>'}</div>
    <div class="deux"><div><h2>Vers les revenus publicitaires de YouTube</h2>${yt.map(c => `<h3 style="margin-top:16px">${maj1(LANGUE[c.langue])}</h3>${barre('Abonnés', c.abonnes ?? 0, 1000)}${barre('Vues en 90 jours', vues90(c.langue), 1e7)}`).join('')}
      <p class="aide" style="margin-top:10px">Seuils relevés en décembre 2026. Les vues comptent les Shorts mis en ligne par la chaîne depuis 90 jours.</p></div>
      <div><h2>Ce que la chaîne a appris</h2>${S.lecons ? `<div class="rapport" tabindex="0" style="margin-top:12px">${ech(S.lecons)}</div>` : '<p class="rien">Les défauts repérés au contrôle seront notés ici, pour ne pas les refaire.</p>'}</div></div>`);
  if (change || !$('#graphe svg')) { girafes(); courbe(); }
}
function girafes() {
  document.querySelectorAll('.girafes canvas').forEach((k, i) => {
    const c = k.getContext('2d'), cou = Math.max(0, Math.min(1, +k.dataset.cou));
    c.clearRect(0, 0, k.width, k.height);
    Girafe.girafe(c, 96, 332, 316, {cou, allume: 1}); // le cou se déplie à mesure que le palier approche
  });
}
function courbe() {
  const g = $('#graphe'); if (!g) return;
  const ls = langueCourbe === 'toutes' ? ['fr', 'en'] : [langueCourbe];
  const RS = S.videos.some(v => v.plateforme === 'tiktok') ? TOUS : PF, serie = pf => `var(--serie${TOUS.indexOf(pf) + 1})`;
  const pts = S.courbes.map(j => ({jour: j.jour, ...Object.fromEntries(RS.map(pf => [pf, ls.reduce((s, l) => s + (j[pf + '_' + l] || 0), 0)]))}));
  if (pts.length < 2) { g.innerHTML = '<p class="rien">La courbe apparaîtra dès le deuxième jour de publication.</p>'; return; }
  const L = Math.max(300, g.clientWidth), H = 250, m = {g: 52, d: 92, h: 12, b: 28}, max = Math.max(4, ...pts.flatMap(p => RS.map(pf => p[pf])));
  const pas = [1, 2, 5].flatMap(k => [...Array(9)].map((_, e) => k * 10 ** e)).sort((a, b) => a - b).find(p => max / p <= 4), haut = Math.ceil(max / pas) * pas;
  const X = i => m.g + (L - m.g - m.d) * i / (pts.length - 1), Y = v => m.h + (H - m.h - m.b) * (1 - v / haut);
  const jour = (iso, o = {day: 'numeric', month: 'short'}) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', o), n = Math.min(pts.length, Math.max(2, Math.floor((L - 140) / 90)));
  const marques = [...new Set([...Array(n)].map((_, i) => Math.round(i * (pts.length - 1) / (n - 1))))], fin = pts.at(-1), yBout = {};
  let sous = -99; // du haut vers le bas, au moins 17 px entre deux étiquettes
  for (const pf of [...RS].sort((a, b) => fin[b] - fin[a])) sous = yBout[pf] = Math.max(Y(fin[pf]) + 4, sous + 17);
  const trop = Math.max(0, sous - (H - m.b + 4)); for (const pf of RS) yBout[pf] -= trop;
  g.innerHTML = `<svg viewBox="0 0 ${L} ${H}" role="img" aria-label="Vues cumulées par jour. Dernier jour : ${RS.map(pf => `${RESEAU[pf]} ${nb(fin[pf])}`).join(', ')}.">
    ${[...Array(haut / pas + 1)].map((_, i) => `<line x1="${m.g}" x2="${L - m.d}" y1="${Y(i * pas)}" y2="${Y(i * pas)}" stroke="#d8d1c0"/><text x="${m.g - 10}" y="${Y(i * pas) + 4}" text-anchor="end">${nb(i * pas)}</text>`).join('')}
    ${marques.map(i => `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${jour(pts[i].jour)}</text>`).join('')}
    ${RS.map(pf => `<polyline points="${pts.map((p, i) => X(i) + ',' + Y(p[pf])).join(' ')}" fill="none" stroke="${serie(pf)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${X(pts.length - 1)}" cy="${Y(fin[pf])}" r="4" fill="${serie(pf)}" stroke="#f3efe4" stroke-width="2"/><text class="bout" x="${L - m.d + 10}" y="${yBout[pf]}">${nb(fin[pf])}</text>`).join('')}
    <g id="viseur" visibility="hidden"><line y1="${m.h}" y2="${H - m.b}" stroke="#4b5a55"/>${RS.map(pf => `<circle r="4" fill="${serie(pf)}" stroke="#f3efe4" stroke-width="2"/>`).join('')}</g>
    <rect x="${m.g}" y="0" width="${L - m.g - m.d}" height="${H}" fill="transparent" tabindex="0" aria-label="Parcourir les jours avec les flèches"/></svg><div class="bulle" hidden></div>`;
  const v = g.querySelector('#viseur'), b = g.querySelector('.bulle'), z = g.querySelector('rect'); let i0 = pts.length - 1;
  const viser = i => {
    i0 = Math.max(0, Math.min(pts.length - 1, i)); const p = pts[i0], x = X(i0);
    v.setAttribute('visibility', 'visible'); v.querySelector('line').setAttribute('x1', x); v.querySelector('line').setAttribute('x2', x);
    v.querySelectorAll('circle').forEach((c, k) => { c.setAttribute('cx', x); c.setAttribute('cy', Y(p[RS[k]])); });
    b.hidden = false; b.innerHTML = `<b>${jour(p.jour, {weekday: 'long', day: 'numeric', month: 'long'})}</b>${RS.map(pf => `<br>${RESEAU[pf]} ${nb(p[pf])}`).join('')}`;
    b.style.top = '8px'; b.style.left = (x + 14 + b.offsetWidth > L ? x - 14 - b.offsetWidth : x + 14) + 'px';
  };
  const cacher = () => { v.setAttribute('visibility', 'hidden'); b.hidden = true; };
  z.onpointermove = ev => viser(Math.round((ev.clientX - g.getBoundingClientRect().left - m.g) / (L - m.g - m.d) * (pts.length - 1)));
  z.onpointerleave = cacher; z.onblur = cacher; z.onfocus = () => viser(i0);
  z.onkeydown = ev => { if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); viser(i0 + (ev.key === 'ArrowLeft' ? -1 : 1)); } };
}

/* ---------- Réglages ---------- */
function dessinerReglages() {
  const r = E.reglages, off = occupee('reglages') ? 'disabled' : '';
  const choix = (action, nom, valeur, options) => `<div class="choix" role="group">${options.map(([v, t]) => `<button data-action="${action}" data-d="${ech(JSON.stringify({nom, valeur: v}))}" aria-pressed="${String(v) === String(valeur)}" ${off || (String(v) === String(valeur) ? 'disabled style="opacity:1"' : '')}>${t}</button>`).join('')}</div>`;
  const ligne = (t, d, c) => `<div class="reglage"><div><h3>${t}</h3><p>${d}</p></div>${c}</div>`;
  const heures = Object.entries(r.creneaux).map(([l, h]) => `${LANGUE[l]} à ${h.map(x => ech(x.replace(':', ' h '))).join(' ou ')}`).join(', ');
  poser('reglages', `<h1>Réglages</h1>
    <div><h2>Automatique</h2><div class="lignes">
      ${ligne('Votre accord', 'Avec : seules les vidéos que vous approuvez sont publiées. Sans : toute vidéo acceptée par le contrôle part seule.', choix('regler', 'mode', r.mode, [['validation', 'Avec'], ['auto', 'Sans']]))}
      ${ligne('Publication automatique', 'Fermée : rien ne part, même approuvé.', choix('regler', 'publication_active', r.publication_active, [[false, 'Fermée'], [true, 'Ouverte']]))}
      ${ligne('Pause générale', 'Arrête tout, fabrication et publication, jusqu’à ce que vous la leviez.', choix('pause', 'pause', E.pause, [[false, 'Non'], [true, 'En pause']]))}
    </div></div>
    <div><h2>Rythme</h2><div class="lignes">
      ${ligne('Publications par jour et par compte', `Heures de publication : ${heures}.`, choix('regler', 'max_par_jour', r.max_par_jour, [[1, '1'], [2, '2']]))}
      ${ligne('Sujets fabriqués par jour', 'Chaque sujet donne une vidéo en français et une en anglais. Claude s’arrête avant si le quota de voix est épuisé.', choix('regler', 'sujets_par_jour', r.sujets_par_jour, [[1, '1'], [2, '2']]))}
    </div></div>
    <div><h2>Ailleurs</h2><div class="lignes">
      ${ligne('Claude', 'Lancer une production tout de suite (Run now), ou lire le compte rendu de la nuit.', lien('Ouvrir les tâches', CLAUDE, 'lien-bouton'))}
      ${ligne('La régie', 'Les passages, avec leur détail quand l’un d’eux échoue.', lien('Ouvrir GitHub', WEB + '/actions', 'lien-bouton'))}
    </div></div>
    <div><h2>Cet appareil</h2><div class="lignes">
      ${ligne('Jeton GitHub', `Gardé dans ce navigateur. Appareil perdu : supprimez son jeton sur ${lien('GitHub', 'https://github.com/settings/personal-access-tokens')}.`, bouton('Oublier le jeton', 'oublier', {}, 'danger'))}
    </div></div>`);
}

/* ---------- Voyants et commandes en cours ---------- */
function dessinerCadre() {
  const n = E.productions.filter(p => aApprouver(p).length).length, v = (c, t) => `<div class="${c}"><i></i><span>${t}</span></div>`;
  $('#n-videos').hidden = !n; $('#n-videos').textContent = n;
  $('.marque span').textContent = E.nom;
  poser('voyants', (E.pause ? v('mal', 'Chaîne en pause') : '') + v(E.reglages.publication_active ? 'oui' : 'non', E.reglages.publication_active ? 'Publication ouverte' : 'Publication fermée')
    + v(E.reglages.mode === 'auto' ? 'mal' : 'oui', E.reglages.mode === 'auto' ? 'Publie sans votre accord' : 'Publie avec votre accord') + v('oui', `Passage ${date(E.passage, {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'})}`));
  poser('taches', attente.filter(a => !a.ferme).map(a => {
    const long = !a.reponse && Date.now() - new Date(a.le) > 6e5;
    return `<div class="bandeau ${long ? 'rouge' : a.vu ? '' : 'jaune'}"><div class="tete"><strong>${ech(a.nom)} : ${a.vu ? 'fait' : a.reponse ? 'reçu' : long ? 'pas de réponse' : 'envoyé'}</strong>${a.vu || long ? bouton('Fermer', 'fermer', {id: a.id}, 'discret') : ''}</div>
      <p>${a.reponse ? ech(a.reponse) + (a.vu ? '' : ' L’affichage suit dans un instant.') : long ? `La commande reste enregistrée : elle sera lue au prochain passage. ${lien('Voir la régie', WEB + '/actions')}` : 'La régie répond en général en une minute ou deux. Vous pouvez fermer la page.'}</p></div>`;
  }).join(''));
}

/* ---------- Actions ---------- */
const prod = d => E.productions.find(p => p.id === d.production), ou = d => d.langue ? ` en ${LANGUE[d.langue]}` : '';
const ACTIONS = {
  aller: d => { filtre = 'toutes'; location.hash = '#/' + d.ou; afficher(); if (d.production) document.getElementById('v-' + d.production)?.scrollIntoView({block: 'start'}); },
  filtrer: d => { filtre = d.cle; dessinerVideos(); },
  courbe: d => { langueCourbe = d.cle; dessinerStatistiques(); courbe(); },
  trier: d => { tri = {cle: d.cle, sens: tri.cle === d.cle ? -tri.sens : ['titre', 'compte'].includes(d.cle) ? 1 : -1}; dessinerStatistiques(); },
  fermer: d => { attente.find(a => a.id === d.id).ferme = true; dessinerCadre(); },
  approuver: async d => {
    const p = prod(d), ls = d.langue ? p.langues.filter(l => l.langue === d.langue) : aApprouver(p);
    const quand = E.prevus.filter(x => x.production === p.id && ls.some(l => l.langue === x.langue)).map(x => `${RESEAU[x.plateforme]} en ${LANGUE[x.langue]} : ${date(x.quand)}`);
    if (await demander('Approuver cette vidéo ?', `${ls.map(l => l.titre || p.titre).join('\n')}\n\n${quand.length ? 'Elle partira seule :\n' + quand.join('\n') : 'Elle partira seule au prochain créneau libre.'}`, 'Approuver')) await commander('Accord' + ou(d), ls.map(l => `/approuver ${p.id} ${l.langue}`), p.id);
  },
  retirer: async d => { if (await demander('Retirer votre accord ?', 'Rien ne partira plus pour cette version sans un nouvel accord.', 'Retirer', {danger: true})) await commander('Accord retiré' + ou(d), [`/retirer ${d.production} ${d.langue}`], d.production); },
  refuser: async d => {
    const r = await demander(`Écarter cette vidéo${ou(d)} ?`, 'Elle ne sera pas publiée. Vous pourrez la remettre en jeu depuis « Écartées ». Votre raison sert de leçon à Claude pour les suivantes.', 'Écarter', {danger: true, champ: 'Pourquoi ?', requis: true});
    if (r) await commander('Refus' + ou(d), [`/refuser ${d.production} ${d.langue || 'tout'} ${r.texte}`], d.production);
  },
  restaurer: async d => { if (await demander('Remettre en jeu ?', 'La vidéo attendra de nouveau votre accord, avec un nouveau créneau.', 'Remettre en jeu')) await commander('Remise en jeu' + ou(d), [`/restaurer ${d.production} ${d.langue}`], d.production); },
  programmer: async d => { if (await demander('Programmer les envois manquants ?', `Un créneau est réservé sur chaque compte${ou(d)} où cette vidéo manque. Vérifiez d’abord qu’elle n’y est pas déjà.`, 'Programmer')) await commander('Programmation' + ou(d), [`/programmer ${d.production} ${d.langue}`], d.production); },
  deplacer: async d => {
    const r = await choisirDate(d);
    if (r) await commander('Déplacement' + ou(d), [`/deplacer ${d.production} ${d.langue}${r.compte || d.comptes.length === 1 ? ' ' + (r.compte || d.comptes[0]) : ''} ${r.jour} ${r.heure}`], d.production);
  },
  renvoyer: async d => { if (await demander('Renvoyer cette vidéo ?', `Sur ${RESEAU[d.plateforme]}${ou(d)}. Vérifiez d’abord qu’elle n’y est pas déjà : elle serait en double.`, 'Renvoyer')) await commander('Nouvel envoi', [`/renvoyer ${d.production} ${d.langue} ${d.plateforme}`], d.production); },
  publie: async d => {
    const r = await demander('Noter comme déjà en ligne ?', `Sur ${RESEAU[d.plateforme]}${ou(d)}. La chaîne ne l’enverra pas une seconde fois.`, 'Noter', {champ: 'Lien, si vous l’avez', type: 'url'});
    if (r) await commander('Déjà en ligne', [`/publie ${d.production} ${d.langue} ${d.plateforme}${r.texte.startsWith('https://') ? ' ' + r.texte : ''}`], d.production);
  },
  regler: async d => {
    const q = d.nom === 'mode' && d.valeur === 'auto' ? ['Publier sans votre accord ?', 'Toute vidéo acceptée par le contrôle partira sans que vous l’ayez regardée, y compris celles qui attendent.', 'Publier sans mon accord', {danger: true}]
      : d.nom === 'publication_active' && d.valeur ? ['Ouvrir la publication ?', E.reglages.mode === 'auto' ? 'Toute vidéo acceptée par le contrôle sera publiée sans vous demander.' : 'Les vidéos approuvées partiront seules à leur heure.', 'Ouvrir'] : null;
    if (!q || await demander(...q)) await commander('Réglage', [`/regler ${d.nom} ${d.valeur}`], 'reglages');
  },
  pause: async d => { await commander(d.valeur ? 'Pause' : 'Reprise', [d.valeur ? '/pause' : '/reprendre'], 'reglages'); },
  actualiser: async () => { await commander('Statistiques', ['/actualiser'], 'statistiques'); },
  oublier: async () => { if (await demander('Oublier le jeton ?', 'Cet appareil n’aura plus accès. Pour que le jeton ne serve plus nulle part, supprimez-le aussi sur GitHub.', 'Oublier', {danger: true})) deconnecter(); },
};
function deconnecter(message = '') { jeton = null; attente = []; garde.oter(CLE); clearTimeout(suivant); dessinerConnexion(message); }
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-action]'); if (!b || b.disabled) return;
  b.disabled = true;
  try { await ACTIONS[b.dataset.action](JSON.parse(b.dataset.d || '{}')); } finally { if (b.isConnected) b.disabled = false; }
});
document.addEventListener('submit', ev => { if (ev.target.id === 'f-jeton') { ev.preventDefault(); relier(); } });

/* ---------- Rythme de la page ---------- */
const PAGES = {accueil: dessinerAccueil, videos: dessinerVideos, programme: dessinerProgramme, statistiques: dessinerStatistiques, reglages: dessinerReglages};
const ici = () => PAGES[location.hash.slice(2)] ? location.hash.slice(2) : 'accueil';
function recevoir(t) {
  E = t.etat; S = t.statistiques;
  for (const a of attente) if (a.reponse && E.passage > a.repondu.replace('Z', '+00:00')) a.vu = true; // le passage qui a répondu est terminé
}
function dessiner() { if (E && !$('dialog[open]')) { dessinerCadre(); PAGES[ici()](); } }
function afficher() {
  if (!E) return;
  document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== ici());
  document.querySelectorAll('nav a:not(.marque)').forEach(a => a.getAttribute('href') === '#/' + ici() ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  dessiner();
}
let suivant;
function suivre(dans = attente.some(a => !a.vu) ? 6000 : 60000) { clearTimeout(suivant); suivant = setTimeout(rafraichir, dans); }
async function rafraichir() {
  if (!jeton) return;
  if (document.hidden && E) return suivre(60000); // un onglet oublié n'interroge pas GitHub
  try {
    if (E) await reponses();
    const premier = !E, t = await lireEtat();
    if (!jeton) return;
    recevoir(t); $('#panne').hidden = true;
    if (premier) { document.body.classList.remove('ferme'); afficher(); } else dessiner();
  } catch (x) {
    if (x.code === 401) return deconnecter(x.message);
    $('#panne').hidden = false;
    $('#panne').textContent = x instanceof TypeError ? 'Pas de connexion à GitHub. Nouvel essai dans une minute.' : x.message;
  }
  suivre();
}
let largeur; addEventListener('resize', () => { clearTimeout(largeur); largeur = setTimeout(() => S && !$('#statistiques').hidden && courbe(), 150); });
addEventListener('hashchange', () => { afficher(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && E) rafraichir(); });
if (top !== self) document.body.textContent = ''; // jamais dans la page d'un autre
else if (jeton) rafraichir(); else dessinerConnexion();
