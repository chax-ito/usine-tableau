/* Marblink, vidéos et statistiques : lit la branche « marblink » d'usine-regie, écrite par tableau.py de marblink-atelier. Lecture seule. */
const M_ETATS = {brouillon: 'Brouillon', programmee: 'Programmée', en_partie: 'En ligne en partie', en_ligne: 'En ligne', erreur: 'Envoi échoué', prete: 'Pas encore envoyée'};
const M_FILTRES = {toutes: ['Toutes', () => true], avenir: ['À venir', v => ['brouillon', 'programmee', 'prete'].includes(v.etat)], en_ligne: ['En ligne', v => ['en_ligne', 'en_partie'].includes(v.etat)], erreur: ['En erreur', v => Object.values(v.envois).some(x => x.statut === 'error')]};
const M_PAGES = ['marblink', 'marblink-statistiques'];
let M = null, mLu = 0, mEnCours = false, mSouci = '', mFiltre = 'toutes';
const mImages = {};
const mFichier = async (nom, type) => URL.createObjectURL(new Blob([await (await github(`/contents/${nom}?ref=marblink`, {brut: true})).arrayBuffer()], {type}));

async function chargerMarblink() {
  if (mEnCours) return;
  mEnCours = true;
  try { M = await (await github('/contents/marblink.json?ref=marblink', {brut: true})).json(); mSouci = ''; }
  catch (x) { mSouci = x.code === 404 ? 'Aucun relevé Marblink pour l’instant.' : x instanceof TypeError ? 'Pas de connexion à GitHub. Nouvel essai dans une minute.' : x.message; }
  mLu = Date.now(); mEnCours = false;
  if (M_PAGES.includes(ici())) PAGES[ici()]();
}
function mCompte(pf, x) {
  const passee = x?.statut === 'scheduled' && new Date(x.prevu_le) < Date.now();
  const droite = !x ? '–' : x.statut === 'sent' ? (x.url ? lien('Ouvrir', x.url) : 'en ligne') : x.statut === 'draft' ? 'brouillon' : x.statut === 'error' ? 'échec' : x.statut === 'sending' ? 'envoi en cours'
    : x.statut === 'scheduled' ? `${ech(date(x.prevu_le))}${passee ? ' <small>(à confirmer)</small>' : ''}` : ech(x.statut);
  const chiffres = x?.statut === 'sent' && x.vues != null ? `<small>${[pl(x.vues, 'vue', 'vues'), pl(x.likes ?? 0, 'j’aime', 'j’aime'), pl(x.commentaires ?? 0, 'commentaire', 'commentaires')].join(', ')}</small>` : '';
  return `<div><span>${RESEAU[pf]}</span><span class="droite">${droite}${chiffres}</span></div>${x?.erreur ? `<span class="souci">${ech(x.erreur.slice(0, 220))}</span>` : ''}`;
}
function dessinerMarblink() {
  if (Date.now() - mLu > 55000) chargerMarblink();
  if ([...document.querySelectorAll('#marblink video')].some(v => !v.ended)) return; // ne pas couper une lecture
  if (!M) return poser('marblink', `<h1>Marblink</h1><p class="aide">${ech(mSouci || 'Chargement…')}</p>`);
  const vs = M.videos, total = k => vs.reduce((s, v) => s + Object.values(v.envois).reduce((n, x) => n + (x[k] || 0), 0), 0);
  poser('marblink', `<div class="tete"><h1>Marblink</h1>${lien('Ouvrir Buffer', 'https://publish.buffer.com', 'lien-bouton')}</div>
    <p class="aide">Relevé du ${date(M.releve_le)}. ${pl(total('vues'), 'vue', 'vues')} au total, ${pl(total('commentaires'), 'commentaire', 'commentaires')}.</p>
    ${mSouci ? `<div class="bandeau rouge">${ech(mSouci)}</div>` : ''}
    <div class="filtres" role="group" aria-label="Filtrer">${Object.entries(M_FILTRES).map(([k, [n, f]]) => `<button data-action="filtrerMarblink" data-d='{"cle":"${k}"}' aria-pressed="${k === mFiltre}">${n} ${vs.filter(f).length}</button>`).join('')}</div>
    <div class="billes">${vs.filter(M_FILTRES[mFiltre][1]).map(v => `<div class="version" id="m-${+v.numero}">
      <div class="haut"><b>Épisode ${+v.numero}</b><span class="etat ${ech(v.etat)}">${M_ETATS[v.etat] || ech(v.etat)}</span></div>
      <div class="ecran">${v.couverture ? `<img data-bille="${ech(v.couverture)}" alt="">` : ''}${v.video ? bouton('Voir la vidéo', 'lireMarblink', {numero: v.numero}, 'principal') : '<span>Vidéo effacée après publication</span>'}</div>
      ${v.video ? `<div class="actions">${bouton('Télécharger', 'telechargerMarblink', {numero: v.numero})}</div>` : ''}
      <p class="titre">${ech(v.titre)}</p>
      <div class="comptes">${TOUS.map(pf => mCompte(pf, v.envois[pf])).join('')}</div>
      <details data-cle="mr-${+v.numero}"><summary>Réponses</summary><ol>${v.reponses.map(r => `<li>${ech(r)}</li>`).join('')}</ol></details>
      <details data-cle="md-${+v.numero}"><summary>Description</summary><p>${ech(v.description)}</p></details></div>`).join('') || '<p class="rien">Aucune vidéo dans cette catégorie.</p>'}</div>`);
  document.querySelectorAll('#marblink img[data-bille]').forEach(async i => {
    const k = i.dataset.bille;
    try { i.src = await (mImages[k] ||= mFichier(k, 'image/jpeg')); } catch { delete mImages[k]; i.remove(); }
  });
}
ACTIONS.filtrerMarblink = d => { mFiltre = d.cle; document.querySelectorAll('#marblink video').forEach(v => { URL.revokeObjectURL(v.src); v.remove(); }); delete vues.marblink; dessinerMarblink(); };
ACTIONS.lireMarblink = async d => {
  const v = M.videos.find(x => x.numero === d.numero), b = $(`#m-${+d.numero} .ecran button`);
  b.textContent = 'Chargement…';
  try {
    const url = await mFichier(v.video, 'video/mp4'), cadre = $(`#m-${+d.numero} .ecran`);
    if (!cadre) return URL.revokeObjectURL(url);
    const lecteur = Object.assign(document.createElement('video'), {src: url, controls: true, playsInline: true, autoplay: true});
    lecteur.addEventListener('ended', () => { delete vues.marblink; });
    cadre.replaceChildren(lecteur);
  } catch (x) { b.textContent = 'Voir la vidéo'; annoncer(x instanceof TypeError ? 'La vidéo n’a pas pu être chargée.' : x.message, true); }
};
ACTIONS.telechargerMarblink = async d => {
  const v = M.videos.find(x => x.numero === d.numero), b = $(`#m-${+d.numero} .actions button`);
  b.disabled = true; b.textContent = 'Téléchargement…';
  try {
    const a = Object.assign(document.createElement('a'), {href: await mFichier(v.video, 'video/mp4'), download: `marblink-${String(+v.numero).padStart(3, '0')}.mp4`});
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (x) { annoncer(x instanceof TypeError ? 'La vidéo n’a pas pu être téléchargée.' : x.message, true); }
  b.disabled = false; b.textContent = 'Télécharger';
};

const M_COLONNES = [['numero', 'Vidéo'], ['plateforme', 'Compte'], ['vues', 'Vues'], ['portee', 'Personnes touchées'], ['temps_moyen', 'Temps regardé'], ['engagement', 'Engagement'], ['likes', 'J’aime'], ['commentaires', 'Commentaires'], ['partages', 'Partages'], ['enregistrements', 'Enregistrements'], ['abonnes', 'Abonnés gagnés'], ['publie_le', 'En ligne']];
const M_JEUX = {compter: 'Combien de billes', cible: 'Une seule couleur', rouges: 'Une seule couleur', couleur: 'La couleur manquante', addition: 'Addition flash', boite: 'La boîte', disparue: 'La bille disparue', six: 'Les 6 et les 9', duel: 'Plus de l’une ou de l’autre'};
const M_DIRECT = {youtube: 'https://studio.youtube.com', instagram: 'https://www.instagram.com/marblink.9/', tiktok: 'https://www.tiktok.com/tiktokstudio/content'};
const mPct = x => x == null ? '–' : x.toLocaleString('fr-FR', {maximumFractionDigits: 1}) + ' %', mSec = x => x == null ? '–' : x.toLocaleString('fr-FR', {maximumFractionDigits: 1}) + ' s';
/* Moyenne de vues par groupe, du meilleur au moins bon ; une vidéo peut appartenir à plusieurs groupes. */
function mClasser(vs, groupes) {
  const g = {};
  for (const v of vs) if (v.vues != null) for (const k of new Set(groupes(v))) (g[k] ||= []).push(v.vues);
  const ls = Object.entries(g).map(([nom, x]) => ({nom, moyenne: Math.round(x.reduce((a, b) => a + b, 0) / x.length), n: x.length})).sort((a, b) => b.moyenne - a.moyenne), max = Math.max(1, ...ls.map(l => l.moyenne));
  return ls.length ? ls.map(l => `<div class="objectif"><span>${ech(l.nom)}</span><i style="--p:${l.moyenne / max * 100}%${l.moyenne ? '' : ';--mini:0px'}"></i><span>${pl(l.moyenne, 'vue', 'vues')} <small>(${pl(l.n, 'envoi', 'envois')})</small></span></div>`).join('') : '<p class="rien">Pas encore de chiffres.</p>';
}
/* Extrêmes contre classiques, à armes égales : même période (depuis l'épisode 12, veille du premier extrême), même réseau, au moins trois jours en ligne. Aucun écart annoncé avant cinq vidéos de chaque sorte. */
const M_MIN = 5, M_DEBUT = 12;
function mDifficulte(vs) {
  const moyenne = (ls, k) => { const x = ls.map(v => v[k]).filter(n => n != null); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };
  return TOUS.map(pf => {
    const mures = vs.filter(v => v.plateforme === pf && v.numero >= M_DEBUT && v.vues != null && Date.now() - new Date(v.publie_le) > 3 * 864e5), dur = mures.filter(v => v.extreme), doux = mures.filter(v => !v.extreme);
    const suite = Math.min(dur.length, doux.length) < M_MIN;
    if (suite) return `<div>${RESEAU[pf]}<strong>–</strong><small>${dur.length} sur ${M_MIN} extrêmes<br>${doux.length < M_MIN ? `${doux.length} sur ${M_MIN}` : doux.length} classiques</small></div>`;
    const a = moyenne(dur, 'vues'), b = moyenne(doux, 'vues'), e = b ? Math.round((a / b - 1) * 100) : null, ta = moyenne(dur, 'temps_moyen'), tb = moyenne(doux, 'temps_moyen');
    return `<div>${RESEAU[pf]}<strong>${e == null ? '–' : `${e > 0 ? '+' : ''}${e} %`}</strong><small>de vues pour les extrêmes<br>Extrêmes : ${pl(Math.round(a), 'vue', 'vues')} en moyenne (${dur.length})<br>Classiques : ${pl(Math.round(b), 'vue', 'vues')} en moyenne (${doux.length})${ta != null && tb != null ? `<br>Temps regardé : ${mSec(ta)} contre ${mSec(tb)}` : ''}</small></div>`;
  }).join('');
}
let mTri = {cle: 'publie_le', sens: -1};
function dessinerMarblinkStats() {
  if (Date.now() - mLu > 55000) chargerMarblink();
  const ou = 'marblink-statistiques';
  if (!M) return poser(ou, `<h1>Statistiques</h1><p class="aide">${ech(mSouci || 'Chargement…')}</p>`);
  const vs = M.stats || [], {cle, sens} = mTri;
  const lignes = [...vs].sort((a, b) => a[cle] == null ? 1 : b[cle] == null ? -1 : (a[cle] < b[cle] ? -1 : a[cle] > b[cle] ? 1 : 0) * sens).slice(0, 100);
  const carte = pf => {
    const de = vs.filter(v => v.plateforme === pf), lus = de.filter(v => v.vues != null), somme = k => lus.reduce((s, v) => s + (v[k] || 0), 0);
    return `<div>${RESEAU[pf]}<strong>${lus.length ? nb(somme('vues')) : '–'}</strong><small>${lus.length ? `${somme('vues') < 2 ? 'vue' : 'vues'}, ${pl(somme('likes'), 'j’aime', 'j’aime')}, ${pl(somme('commentaires'), 'commentaire', 'commentaires')}` : de.length ? 'Chiffres pas encore transmis' : 'Rien en ligne'}<br>${pl(de.length, 'vidéo en ligne', 'vidéos en ligne')}${lus.length ? `<br>${pl(Math.round(somme('vues') / lus.length), 'vue', 'vues')} par vidéo<br>Chiffres du ${date(lus.map(v => v.chiffres_du).filter(Boolean).sort().pop())}` : ''}<br>${lien('Voir en direct', M_DIRECT[pf])}</small></div>`;
  };
  const change = poser(ou, `<div class="tete"><h1>Statistiques</h1><span class="aide">Relevé du ${date(M.releve_le)}</span></div>
    ${mSouci ? `<div class="bandeau rouge">${ech(mSouci)}</div>` : ''}
    <div class="reseaux">${TOUS.map(carte).join('')}</div>
    <div><div class="tete"><h2>Vues cumulées</h2><div class="legende">${TOUS.map((pf, i) => `<span><i style="background:var(--serie${i + 1})"></i>${RESEAU[pf]}</span>`).join('')}</div></div><div class="graphe"></div></div>
    <div class="deux moitie"><div><h2>Vues moyennes par jeu</h2>${mClasser(vs, v => (v.jeux || []).map(j => M_JEUX[j] || j))}</div>
      <div><h2>Vues moyennes par heure</h2>${mClasser(vs, v => [`${+paris(v.publie_le).slice(11, 13)} h`])}</div></div>
    <div><h2>Selon la difficulté</h2><div class="reseaux">${mDifficulte(vs)}</div><p class="aide" style="margin-top:12px">Seules les vidéos en ligne depuis au moins trois jours comptent. L’écart s’affiche à partir de ${M_MIN} vidéos de chaque sorte, et devient fiable avec une vingtaine.</p></div>
    <div><h2>Par vidéo</h2>${lignes.length ? `<div class="defile" tabindex="0"><table><thead><tr>${M_COLONNES.map(([k, n]) => `<th aria-sort="${cle === k ? (sens > 0 ? 'ascending' : 'descending') : 'none'}"><button data-action="trierMarblink" data-d='{"cle":"${k}"}'>${n}${cle === k ? (sens > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead>
      <tbody>${lignes.map(v => `<tr><td>${lien(v.titre, v.url)}</td><td>${RESEAU[v.plateforme] || ech(v.plateforme)}</td><td>${nb(v.vues)}</td><td>${nb(v.portee)}</td><td>${mSec(v.temps_moyen)}</td><td>${mPct(v.engagement)}</td><td>${nb(v.likes)}</td><td>${nb(v.commentaires)}</td><td>${nb(v.partages)}</td><td>${nb(v.enregistrements)}</td><td>${nb(v.abonnes)}</td><td>${date(v.publie_le, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}</td></tr>`).join('')}</tbody></table></div>` : '<p class="rien">Les résultats s’afficheront ici après la première publication.</p>'}
      <p class="aide" style="margin-top:12px">Buffer relève les réseaux une fois par jour, et cette page relit Buffer chaque nuit. Un tiret : ce réseau ne donne pas ce chiffre, ou pas encore. Le nombre total d’abonnés n’est pas fourni.${vs.length > 100 ? ' Le tableau montre 100 lignes au plus.' : ''}</p></div>`);
  const g = $(`#${ou} .graphe`);
  if (change || !g.firstChild) courbe(g, {videos: [{plateforme: 'tiktok'}], courbes: M.courbes || []}, ['m']);
}
ACTIONS.trierMarblink = d => { mTri = {cle: d.cle, sens: mTri.cle === d.cle ? -mTri.sens : ['numero', 'plateforme'].includes(d.cle) ? 1 : -1}; dessinerMarblinkStats(); };

/* Le menu suit la chaîne choisie tout en haut. */
function mMenu() {
  const m = M_PAGES.includes(location.hash.slice(2));
  $('#menu-girafometre').hidden = $('#voyants').hidden = m; $('#menu-marblink').hidden = $('#marque-marblink').hidden = !m; $('nav .marque').hidden = m;
  document.querySelectorAll('.chaines button').forEach((b, i) => b.setAttribute('aria-pressed', !!i === m));
}
PAGES.marblink = dessinerMarblink; PAGES['marblink-statistiques'] = dessinerMarblinkStats;
addEventListener('hashchange', mMenu); mMenu();
let mLargeur; addEventListener('resize', () => { clearTimeout(mLargeur); mLargeur = setTimeout(() => { if (M && ici() === M_PAGES[1]) { delete vues[M_PAGES[1]]; dessinerMarblinkStats(); } }, 150); });
if (E) afficher();
