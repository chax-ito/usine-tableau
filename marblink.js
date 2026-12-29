/* Onglet Marblink : lit la branche « marblink » d'usine-regie, écrite par tableau.py de marblink-atelier. Lecture seule. */
const M_ETATS = {brouillon: 'Brouillon', programmee: 'Programmée', en_partie: 'En ligne en partie', en_ligne: 'En ligne', erreur: 'Envoi échoué', prete: 'Pas encore envoyée'};
const M_FILTRES = {toutes: ['Toutes', () => true], avenir: ['À venir', v => ['brouillon', 'programmee', 'prete'].includes(v.etat)], en_ligne: ['En ligne', v => ['en_ligne', 'en_partie'].includes(v.etat)], erreur: ['En erreur', v => v.etat === 'erreur']};
let M = null, mLu = 0, mEnCours = false, mSouci = '', mFiltre = 'toutes';
const mImages = {};
const mFichier = async (nom, type) => URL.createObjectURL(new Blob([await (await github(`/contents/${nom}?ref=marblink`, {brut: true})).arrayBuffer()], {type}));

async function chargerMarblink() {
  if (mEnCours) return;
  mEnCours = true;
  try { M = await (await github('/contents/marblink.json?ref=marblink', {brut: true})).json(); mSouci = ''; }
  catch (x) { mSouci = x.code === 404 ? 'Aucun relevé Marblink pour l’instant.' : x instanceof TypeError ? 'Pas de connexion à GitHub. Nouvel essai dans une minute.' : x.message; }
  mLu = Date.now(); mEnCours = false;
  if (!$('#marblink').hidden) dessinerMarblink();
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
PAGES.marblink = dessinerMarblink;
if (E) afficher();
