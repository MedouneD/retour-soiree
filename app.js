// app.js — logique des écrans de l'app « Retour d'événement » (dans le code, « soirée » = événement : les noms internes
// sont restés pour ne pas changer ce que le serveur attend).
// L'apparence est dans style.css, la structure dans index.html, l'adresse du serveur dans config.js, le moteur
// d'envoi des fichiers dans envoi.js. Règle de Médoune : l'app ne dit jamais ce qu'on fait des fichiers ni qui
// s'en occupe ; l'écran de fin dit seulement combien de fichiers sont partis.
'use strict';
(function (racine) {
  const CONFIG = racine.APP_CONFIG || {};
  const SEL = 'alliance-depose|';                   // ajouté au code avant l'empreinte (le code ne quitte jamais le téléphone en clair)

  // ---------------------------------------------------------------- outils sans affichage (testés hors navigateur)
  const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const dateLocale = (iso) => { const [a, m, j] = iso.split('-').map(Number); return new Date(a, m - 1, j); };
  const isoDu = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const maj = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  function libelleJour(iso, aujourdhui) {
    const d = dateLocale(iso), base = JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS_LONG[d.getMonth()];
    const ecart = Math.round((dateLocale(aujourdhui) - d) / 86400000);
    if (ecart === 0) return 'Aujourd\'hui, ' + base;
    if (ecart === 1) return 'Hier, ' + base;
    return maj(base);
  }
  const jourCourt = (iso) => { const d = dateLocale(iso); return { j: String(d.getDate()), m: MOIS[d.getMonth()] }; };

  function grouperParJour(soirees, aujourdhui) {
    const groupes = [];
    for (const s of soirees) {
      const l = libelleJour(s.date, aujourdhui);
      let g = groupes.find((x) => x.libelle === l);
      if (!g) { g = { libelle: l, soirees: [] }; groupes.push(g); }
      g.soirees.push(s);
    }
    return groupes;
  }

  function taille(o) {
    if (o >= 1e9) return (o / 1e9).toFixed(1).replace('.', ',') + ' Go';
    if (o >= 1e6) return Math.round(o / 1e6) + ' Mo';
    return Math.max(1, Math.round(o / 1e3)) + ' Ko';
  }
  const estVideo = (f) => /^video\//.test(f.type || '') || /\.(mov|mp4|m4v|hevc|avi)$/i.test(f.name || '');
  const estImage = (f) => /^image\//.test(f.type || '') || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name || '');
  const cle = (f) => f.name + '|' + f.size + '|' + (f.lastModified || 0);
  const extension = (f) => { const m = /\.([a-z0-9]{2,5})$/i.exec(f.name || ''); return m ? m[1].toLowerCase() : (estImage(f) ? 'jpg' : 'bin'); };
  const normal = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function filtrerSalles(salles, recherche) {
    const q = normal(recherche).trim();
    if (!q) return salles.slice(0, 40);
    return salles.filter((s) => normal(s.nom).includes(q) || normal(s.alias).includes(q)).slice(0, 40);
  }

  function resumeMedias(liste) {
    const nv = liste.filter(estVideo).length, np = liste.length - nv;
    const p = np + ' photo' + (np > 1 ? 's' : ''), v = nv + ' vidéo' + (nv > 1 ? 's' : '');
    return liste.length ? (nv ? (np ? p + ', ' + v : v) : p) : '';
  }
  const pluriel = (n, un, plusieurs) => n + ' ' + (n > 1 ? plusieurs : un);
  const phraseMedias = (n) => (n > 1 ? n + ' photos et vidéos envoyées' : n + ' photo ou vidéo envoyée');

  // ---------------------------------------------------------------- mémoire du téléphone
  const memoire = {
    lire(k, d) { try { const v = JSON.parse(localStorage.getItem('rs.' + k)); return v === null ? d : v; } catch (e) { return d; } },
    ecrire(k, v) { try { localStorage.setItem('rs.' + k, JSON.stringify(v)); } catch (e) { /* stockage plein ou privé */ } },
    oublier(k) { try { localStorage.removeItem('rs.' + k); } catch (e) { /* rien */ } },
  };

  // ---------------------------------------------------------------- appels au serveur (n8n)
  async function appeler(action, donnees) {
    const corps = Object.assign({ action, empreinte: memoire.lire('empreinte', '') }, donnees || {});
    let r;
    try {
      r = await fetch(CONFIG.serveur, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    } catch (e) { return { ok: false, raison: 'reseau' }; }
    let j = {};
    try { j = await r.json(); } catch (e) { j = {}; }
    if (r.status === 401) return { ok: false, raison: 'code' };
    if (!r.ok || !j.ok) return { ok: false, raison: j.raison || ('statut ' + r.status) };
    return j;
  }

  async function empreinteDe(code) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(SEL + code));
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Ordinateur = grand écran avec souris. Sert au texte des boutons « Photographier », au message pendant l'envoi
  // et au choix de fichiers (pas d'appareil photo imposé).
  const estOrdinateur = (m) => !!(m && m('(hover: hover) and (pointer: fine)').matches && !m('(max-width: 899px)').matches);

  racine.AppOutils = { estOrdinateur, phraseMedias, libelleJour, jourCourt, grouperParJour, taille, estVideo, filtrerSalles, resumeMedias, pluriel, extension, isoDu, empreinteDe, SEL };
  if (typeof document === 'undefined' || !document.getElementById) return;   // tests hors navigateur : on s'arrête là

  // ---------------------------------------------------------------- écrans
  const $ = (id) => document.getElementById(id);
  const ECRANS = Array.from(document.querySelectorAll('[data-ecran]'));
  const ordinateur = estOrdinateur(racine.matchMedia && racine.matchMedia.bind(racine));
  const etat = { prenom: memoire.lire('prenom', ''), soirees: null, aujourdhui: isoDu(new Date()), filtre: 'miennes', soiree: null,
    docs: [], medias: [], visite: [], salles: memoire.lire('salles', null), lieuChoisi: null, envoi: null,
    derniersCharges: false, finEnCours: null, demandeDerniers: 0 };

  function aller(nom) {
    ECRANS.forEach((e) => { e.hidden = e.dataset.ecran !== nom; });
    $('qui').textContent = (nom === 'connexion' || nom === 'chargement') ? '' : etat.prenom;
    if (nom === 'accueil') rendreAccueil();
    if (nom === 'soirees') chargerSoirees();
    if (nom === 'depot') rendreDepot();
    if (nom === 'visite') ouvrirVisite();
    window.scrollTo(0, 0);
  }
  document.addEventListener('click', (ev) => { const t = ev.target.closest('[data-aller]'); if (t && !t.disabled) aller(t.dataset.aller); });

  // ---- connexion
  function rendreCases() {
    const v = $('saisieCode').value.replace(/\D/g, '').slice(0, 6);
    $('saisieCode').value = v;
    Array.from($('cases').querySelectorAll('span')).forEach((s, i) => {
      s.textContent = v[i] || ''; s.className = v[i] ? 'plein' : (i === v.length ? 'curseur' : '');
    });
    $('btnConnexion').disabled = v.length !== 6;
  }
  $('saisieCode').addEventListener('input', rendreCases);
  $('btnConnexion').onclick = async () => {
    const code = $('saisieCode').value;
    $('btnConnexion').disabled = true; $('msgConnexion').hidden = true;
    memoire.ecrire('empreinte', await empreinteDe(code));
    const r = await appeler('connexion');
    if (r.ok) { etat.prenom = r.prenom; memoire.ecrire('prenom', r.prenom); $('saisieCode').value = ''; aller('accueil'); return; }
    memoire.oublier('empreinte');
    $('msgConnexion').textContent = r.raison === 'code' ? 'Ce code ne marche pas. Vérifie-le et réessaie.' : 'Pas de connexion pour l\'instant. Réessaie dans un moment.';
    $('msgConnexion').hidden = false; rendreCases();
  };

  // ---- accueil
  // « Mes derniers envois » vient du serveur (action « derniers » : les 10 derniers envois de cette personne, notés
  // par n8n). La copie gardée par le téléphone ne sert qu'à afficher quelque chose tout de suite, en attendant la
  // réponse : une icône réinstallée ou un autre téléphone retrouvent donc la liste. Un appel à l'ouverture de l'app,
  // un autre après chaque envoi ; pas d'appel à chaque retour sur l'accueil.
  function rendreAccueil() {
    $('bonjour').textContent = 'Bonjour ' + etat.prenom;
    afficherDerniers(memoire.lire('derniers', []));
    if (!etat.derniersCharges) chargerDerniers();
  }
  async function chargerDerniers() {
    const n = ++etat.demandeDerniers;
    if (etat.finEnCours) { try { await etat.finEnCours; } catch (e) { /* l'envoi est noté ou non : on relit quand même */ } }
    const r = await appeler('derniers');
    if (n !== etat.demandeDerniers || !r.ok || !Array.isArray(r.derniers)) return;   // réponse dépassée ou en échec : on garde l'affichage du téléphone
    etat.derniersCharges = true;
    memoire.ecrire('derniers', r.derniers);
    afficherDerniers(r.derniers);
  }
  function afficherDerniers(derniers) {
    derniers = Array.isArray(derniers) ? derniers : [];
    const box = $('derniers'), liste = $('listeDerniers');
    liste.innerHTML = '';
    box.hidden = !derniers.length;
    $('nbDerniers').textContent = derniers.length ? '(' + derniers.length + ')' : '';
    // le plus récent en haut
    const ordre = derniers.slice().sort((x, y) => String(y.quand || '').localeCompare(String(x.quand || '')));
    for (const d of ordre) {
      const l = document.createElement('div'); l.className = 'ligne-envoi';
      const a = document.createElement('span'); a.textContent = d.libelle;
      const q = d.quand ? new Date(d.quand) : null;
      if (q && !isNaN(q)) { const s = document.createElement('small'); s.className = 'quand'; s.textContent = q.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' à ' + q.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); a.appendChild(document.createElement('br')); a.appendChild(s); }
      const b = document.createElement('span'); b.className = 'puce ok'; b.textContent = 'Envoyé';
      l.append(a, b); liste.appendChild(l);
    }
  }
  function noterEnvoi(libelle, cleSoiree, quoi) {   // affichage immédiat ; la liste du serveur la remplace dès qu'elle arrive
    const derniers = memoire.lire('derniers', []);
    derniers.unshift({ libelle, quand: new Date().toISOString() });
    memoire.ecrire('derniers', derniers.slice(0, 10));
    etat.derniersCharges = false;
    // Étiquettes gardées par le téléphone en attendant la relecture du planning (règle de Jérôme, 2026-12-03) :
    // « Retour envoyé » seulement si une feuille de route est partie, « Médias envoyés » si une photo ou une vidéo est partie.
    if (cleSoiree && quoi && (quoi.retour || quoi.medias)) {
      const e = memoire.lire('etiquettes', {}), x = e[cleSoiree] || {};
      e[cleSoiree] = { retour: !!(x.retour || quoi.retour), medias: !!(x.medias || quoi.medias) };
      const cles = Object.keys(e); if (cles.length > 80) cles.slice(0, cles.length - 80).forEach((k) => delete e[k]);
      memoire.ecrire('etiquettes', e);
    }
  }

  // ---- soirées
  async function chargerSoirees() {
    const box = $('listeSoirees');
    if (!etat.soirees) {
      box.innerHTML = '<div class="attente">Lecture du planning…</div>';
      const r = await appeler('soirees');
      if (!r.ok) {
        if (r.raison === 'code') { deconnecter(); return; }
        box.innerHTML = ''; const v = document.createElement('div'); v.className = 'vide';
        v.textContent = 'Impossible de lire le planning pour l\'instant. Vérifie ta connexion et réessaie.'; box.appendChild(v); return;
      }
      etat.soirees = r.soirees; etat.aujourdhui = r.aujourdhui || etat.aujourdhui;
    }
    rendreSoirees();
  }
  function rendreSoirees() {
    const box = $('listeSoirees'); box.innerHTML = '';
    document.querySelectorAll('[data-filtre]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.filtre === etat.filtre)));
    const locales = memoire.lire('etiquettes', {});
    const liste = etat.soirees.filter((s) => etat.filtre === 'toutes' || s.mienne);
    if (!liste.length) {
      const v = document.createElement('div'); v.className = 'vide';
      const t = document.createElement('span');
      t.textContent = etat.filtre === 'miennes' ? 'Aucun événement à ton nom dans le planning ces 7 derniers jours.' : 'Aucun événement dans le planning ces 7 derniers jours.';
      v.appendChild(t);
      if (etat.filtre === 'miennes' && etat.soirees.length) {
        const b = document.createElement('button'); b.className = 'bouton'; b.textContent = 'Voir tous les événements';
        b.onclick = () => { etat.filtre = 'toutes'; rendreSoirees(); }; v.appendChild(b);
      }
      box.appendChild(v); return;
    }
    for (const g of grouperParJour(liste, etat.aujourdhui)) {
      const bloc = document.createElement('div'); bloc.className = 'jour';
      const e = document.createElement('span'); e.className = 'etiquette'; e.textContent = g.libelle; bloc.appendChild(e);
      for (const s of g.soirees) {
        const b = document.createElement('button'); b.className = 'soiree';
        const jc = jourCourt(s.date);
        b.innerHTML = '<span class="date"><b></b><small></small></span><span style="min-width:0"><span class="lieu"></span><br><span class="client"></span></span>';
        b.querySelector('.date b').textContent = jc.j; b.querySelector('.date small').textContent = jc.m;
        b.querySelector('.lieu').textContent = s.lieu; b.querySelector('.client').textContent = s.client;
        const loc = locales[s.cle] || {};
        const retour = s.retourEnvoye === undefined ? false : s.retourEnvoye;   // ancienne réponse du serveur : on n'affiche rien plutôt qu'une étiquette fausse
        const puces = [];
        if (retour || loc.retour) puces.push(['ok', 'Retour envoyé']);
        if (s.mediasEnvoyes || loc.medias) puces.push(['att', 'Médias envoyés']);
        if (puces.length) {
          const pc = document.createElement('span'); pc.className = 'puces';
          for (const [c, t] of puces) { const p = document.createElement('span'); p.className = 'puce ' + c; p.textContent = t; pc.appendChild(p); }
          b.appendChild(pc);
        }
        b.onclick = () => { if (!etat.soiree || etat.soiree.cle !== s.cle) { etat.docs = []; etat.medias = []; } etat.soiree = s; aller('depot'); };
        bloc.appendChild(b);
      }
      box.appendChild(bloc);
    }
  }
  document.querySelectorAll('[data-filtre]').forEach((b) => { b.onclick = () => { etat.filtre = b.dataset.filtre; if (etat.soirees) rendreSoirees(); }; });

  // ---- choix des fichiers (chaque choix s'ajoute)
  function ajouter(liste, fichiers, renommer, categorie) {
    for (const f of fichiers) {
      if (liste.some((g) => cle(g.fichier) === cle(f))) continue;
      liste.push({ fichier: f, nom: renommer ? renommer(f) : f.name, categorie: categorie || '', apercu: estImage(f) && racine.URL ? URL.createObjectURL(f) : '' });
    }
  }
  // Le nom affiché ici est provisoire : le serveur donne le nom définitif (« Feuille de route - AAAA-MM-JJ - Lieu - N »)
  // en continuant la numérotation de ce qui est déjà dans le dossier.
  const numeroter = (titre, categorie) => (f) => titre + ' ' + (etat.docs.filter((d) => d.categorie === categorie).length + 1) + '.' + extension(f);
  const AJOUTS = {
    feuille: (fs) => { ajouter(etat.docs, fs, numeroter('Feuille de route', 'feuille'), 'feuille'); rendreDepot(); },
    prepa: (fs) => { ajouter(etat.docs, fs, numeroter('Prépa-commande', 'prepa'), 'prepa'); rendreDepot(); },
    doc: (fs) => { ajouter(etat.docs, fs, null, 'autre'); rendreDepot(); },
    media: (fs) => { ajouter(etat.medias, fs); rendreDepot(); },
    mediaVisite: (fs) => { ajouter(etat.visite, fs.filter((f) => estImage(f) || estVideo(f))); rendreVisite(); },
  };
  const champs = { feuille: 'inFeuille', prepa: 'inPrepa', doc: 'inDoc', media: 'inMedia', mediaVisite: 'inMediaVisite' };
  document.querySelectorAll('[data-ajout]').forEach((b) => { b.onclick = () => $(champs[b.dataset.ajout]).click(); });
  Object.keys(champs).forEach((k) => { $(champs[k]).onchange = (e) => { AJOUTS[k](Array.from(e.target.files)); e.target.value = ''; }; });

  // Ordinateur : les boutons « Photographier » ouvrent le choix de fichiers (photo, scan ou PDF, plusieurs à la fois),
  // les textes s'adaptent, et on peut glisser-déposer des fichiers sur chaque zone.
  if (ordinateur) {
    document.documentElement.classList.add('ordinateur');
    document.querySelectorAll('[data-ordi]').forEach((el) => { el.textContent = el.dataset.ordi; });
    ['inFeuille', 'inPrepa'].forEach((id) => { const c = $(id); c.removeAttribute('capture'); c.setAttribute('accept', 'image/*,application/pdf'); c.multiple = true; });
    $('inDoc').removeAttribute('accept');        // factures et autres documents : tous les formats sur ordinateur
  }
  // Un fichier lâché à côté d'une zone ne doit jamais ouvrir le fichier à la place de l'app (ça couperait un envoi).
  ['dragover', 'drop'].forEach((t) => window.addEventListener(t, (ev) => { if (!ev.target.closest || !ev.target.closest('[data-depot]')) ev.preventDefault(); }));
  document.querySelectorAll('[data-depot]').forEach((z) => {
    z.addEventListener('dragover', (ev) => {
      if (z !== ev.target.closest('[data-depot]')) return;
      ev.preventDefault(); z.classList.add('survol');
    });
    z.addEventListener('dragleave', () => z.classList.remove('survol'));
    z.addEventListener('drop', (ev) => {
      if (z !== ev.target.closest('[data-depot]')) return;
      ev.preventDefault(); z.classList.remove('survol');
      const fs = Array.from((ev.dataTransfer && ev.dataTransfer.files) || []);
      if (fs.length) AJOUTS[z.dataset.depot](fs);
    });
  });

  function rendreGrille(id, liste, apres) {
    const g = $(id); g.innerHTML = '';
    const max = 11;
    liste.slice(0, max).forEach((m, i) => {
      const d = document.createElement('div'); d.className = 'ph';
      if (m.apercu) d.style.backgroundImage = 'url("' + m.apercu + '")';
      if (estVideo(m.fichier)) { const v = document.createElement('span'); v.className = 'video'; v.textContent = '▶'; d.appendChild(v); const t = document.createElement('span'); t.className = 'duree'; t.textContent = taille(m.fichier.size); d.appendChild(t); }
      const x = document.createElement('button'); x.className = 'x'; x.setAttribute('aria-label', 'Retirer ' + m.nom); x.textContent = '×';
      x.onclick = () => { liste.splice(i, 1); apres(); }; d.appendChild(x);
      g.appendChild(d);
    });
    if (liste.length > max) { const p = document.createElement('div'); p.className = 'ph plus'; p.textContent = '+' + (liste.length - max); g.appendChild(p); }
  }

  function rendreDepot() {
    const s = etat.soiree; if (!s) return;
    const r = $('recap'); r.innerHTML = '<span class="etiquette"></span><span class="lieu"></span><span class="info"></span>';
    r.children[0].textContent = libelleJour(s.date, etat.aujourdhui); r.children[1].textContent = s.lieu;
    r.children[2].textContent = s.client + (s.format ? ' · ' + s.format : '');
    const ld = $('listeDocs'); ld.innerHTML = '';
    etat.docs.forEach((d, i) => {
      const el = document.createElement('div'); el.className = 'fichier';
      const photo = estImage(d.fichier);
      el.innerHTML = '<span class="vign"></span><span style="min-width:0"><span class="nom" style="display:block"></span><span class="taille"></span></span><button class="retirer">Retirer</button>';
      el.querySelector('.vign').style.background = photo ? '#8C7B6E' : '#3E4A5C';
      el.querySelector('.vign').textContent = photo ? 'PHOTO' : (/pdf/i.test(d.fichier.type || d.nom) ? 'PDF' : 'DOC');
      el.querySelector('.nom').textContent = d.nom; el.querySelector('.taille').textContent = taille(d.fichier.size);
      el.querySelector('.retirer').setAttribute('aria-label', 'Retirer ' + d.nom);
      el.querySelector('.retirer').onclick = () => { etat.docs.splice(i, 1); rendreDepot(); };
      ld.appendChild(el);
    });
    $('cptDocs').textContent = etat.docs.length ? etat.docs.length + ' prêt' + (etat.docs.length > 1 ? 's' : '') : '';
    rendreGrille('grille', etat.medias, rendreDepot);
    $('cptMedias').textContent = resumeMedias(etat.medias.map((m) => m.fichier));
    const n = etat.docs.length + etat.medias.length;
    const poids = etat.docs.concat(etat.medias).reduce((t, x) => t + x.fichier.size, 0);
    $('total').textContent = n ? pluriel(n, 'fichier', 'fichiers') + ' · ' + taille(poids) : 'Ajoute au moins un fichier';
    $('btnEnvoyer').disabled = !n; $('btnEnvoyer').textContent = n ? (n > 1 ? 'Envoyer les ' + n + ' fichiers' : 'Envoyer le fichier') : 'Envoyer';
  }
  $('btnEnvoyer').onclick = () => {
    const s = etat.soiree;
    demarrerEnvoi({ type: 'soiree', soiree: { cle: s.cle, date: s.date, lieu: s.lieu, client: s.client, idLie: s.idLie || '' } },
      etat.docs.map((d) => Object.assign({ zone: 'docs' }, d)).concat(etat.medias.map((m) => Object.assign({ zone: 'medias' }, m))),
      { cle: s.cle, libelle: s.lieu + ' · ' + s.client, fin: 'termine' });
  };

  // ---- photos de visite
  async function ouvrirVisite() {
    if (!$('dateVisite').value) $('dateVisite').value = isoDu(new Date());
    const cache = etat.salles;
    if (!cache || cache.jour !== isoDu(new Date())) {
      $('lieux').innerHTML = '<div class="attente">Chargement des salles…</div>';
      const r = await appeler('salles');
      if (r.ok) { etat.salles = { jour: isoDu(new Date()), liste: r.salles }; memoire.ecrire('salles', etat.salles); }
      else if (r.raison === 'code') { deconnecter(); return; }
    }
    rendreVisite();
  }
  function nomSalle() {
    return etat.lieuChoisi === '__autre' ? $('autreLieu').value.trim() : (etat.lieuChoisi || '');
  }
  function rendreVisite() {
    const box = $('lieux'); box.innerHTML = '';
    const salles = (etat.salles && etat.salles.liste) || [];
    const saisie = $('chercheLieu').value;
    // si le champ affiche la salle déjà choisie, on montre toute la liste pour pouvoir en changer
    const filtre = etat.lieuChoisi && etat.lieuChoisi !== '__autre' && saisie === etat.lieuChoisi ? '' : saisie;
    for (const s of filtrerSalles(salles, filtre)) {
      const b = document.createElement('button'); b.className = 'choix-lieu'; b.setAttribute('aria-pressed', String(s.nom === etat.lieuChoisi));
      const t = document.createElement('span'); t.textContent = s.nom; b.appendChild(t);
      if (s.nom === etat.lieuChoisi) { const c = document.createElement('small'); c.textContent = 'Choisie'; b.appendChild(c); }
      b.onclick = () => { etat.lieuChoisi = s.nom; $('chercheLieu').value = s.nom; etat.listeOuverte = false; $('chercheLieu').blur(); rendreVisite(); };
      box.appendChild(b);
    }
    const autre = etat.lieuChoisi === '__autre';
    const a = document.createElement('button'); a.className = 'choix-lieu'; a.setAttribute('aria-pressed', String(autre));
    a.innerHTML = '<span>La salle n\'est pas dans la liste</span><small></small>'; a.querySelector('small').textContent = autre ? 'Choisie' : 'L\'ajouter';
    a.onclick = () => { etat.lieuChoisi = '__autre'; $('chercheLieu').value = ''; $('chercheLieu').placeholder = 'Autre salle (nom ci-dessous)'; etat.listeOuverte = false; rendreVisite(); $('autreLieu').focus(); };
    box.appendChild(a);
    box.hidden = etat.listeOuverte === false;
    $('champAutre').hidden = !autre;
    rendreGrille('grilleVisite', etat.visite, rendreVisite);
    $('cptVisite').textContent = etat.visite.length ? pluriel(etat.visite.length, 'prête', 'prêtes') : '';
    const n = etat.visite.length, poids = etat.visite.reduce((t, x) => t + x.fichier.size, 0);
    $('totalVisite').textContent = n ? pluriel(n, 'fichier', 'fichiers') + ' · ' + taille(poids) : 'Ajoute au moins une photo';
    const pret = n && nomSalle() && $('dateVisite').value;
    $('btnEnvoyerVisite').disabled = !pret;
    $('btnEnvoyerVisite').textContent = n ? (n > 1 ? 'Envoyer les ' + n + ' fichiers' : 'Envoyer le fichier') : 'Envoyer';
  }
  $('chercheLieu').addEventListener('input', () => {
    // on retape : la salle choisie est oubliée et la liste se rouvre
    if (etat.lieuChoisi && $('chercheLieu').value !== etat.lieuChoisi) etat.lieuChoisi = null;
    $('chercheLieu').placeholder = 'Chercher une salle…';
    etat.listeOuverte = true; rendreVisite();
  });
  $('chercheLieu').addEventListener('focus', () => { if (etat.listeOuverte === false) { etat.listeOuverte = true; rendreVisite(); } });
  $('autreLieu').addEventListener('input', rendreVisite);
  $('dateVisite').addEventListener('change', rendreVisite);
  $('btnEnvoyerVisite').onclick = () => {
    const lieu = nomSalle(), com = $('comVisite').value.trim();
    const fichiers = etat.visite.map((m) => Object.assign({ zone: 'medias' }, m));
    if (com) {   // le commentaire part comme un petit fichier texte, avec les photos
      fichiers.push({ zone: 'medias', nom: 'Commentaire.txt', fichier: new File([com + '\n'], 'Commentaire.txt', { type: 'text/plain' }), commentaire: true });
    }
    demarrerEnvoi({ type: 'visite', visite: { lieu, date: $('dateVisite').value, nouvelle: etat.lieuChoisi === '__autre' } },
      fichiers, { libelle: 'Visite · ' + lieu, fin: 'termineVisite' });
  };

  // ---- envoi
  async function demarrerEnvoi(demande, fichiers, apres) {
    aller('envoi');
    $('msgEnvoi').hidden = true; $('piedEnvoi').hidden = true; $('lignesEnvoi').innerHTML = '';
    $('pct').textContent = '0 %'; $('barreGlobale').style.width = '0%'; $('mo').textContent = ''; $('reste').textContent = 'Préparation…';
    const r = await appeler('ouvrir', Object.assign({}, demande, {
      fichiers: fichiers.map((f, i) => ({ i, nom: f.nom, taille: f.fichier.size, mime: f.fichier.type || '', zone: f.zone, categorie: f.categorie || '' })),
    }));
    if (!r.ok) {
      if (r.raison === 'code') { deconnecter(); return; }
      $('msgEnvoi').textContent = 'L\'envoi n\'a pas pu démarrer. Vérifie ta connexion et réessaie.'; $('msgEnvoi').hidden = false;
      $('piedEnvoi').hidden = false; $('btnReessayer').onclick = () => demarrerEnvoi(demande, fichiers, apres); return;
    }
    const urls = {}; for (const s of r.sessions) urls[s.i] = s.url;
    etat.envoi = { demande, fichiers, apres, urls, faits: {}, decales: {} };
    await envoyerTout();
  }

  function lignesAffichees(fichiers) {   // documents un par un, photos regroupées, vidéos une par une
    const lignes = [], photos = [];
    let k = 0;
    fichiers.forEach((f, i) => {
      if (f.zone === 'docs' || f.commentaire) lignes.push({ nom: f.nom, ids: [i] });
      else if (estVideo(f.fichier)) lignes.push({ nom: 'Vidéo ' + (++k) + ' (' + taille(f.fichier.size) + ')', ids: [i] });
      else photos.push(i);
    });
    if (photos.length) lignes.splice(lignes.filter((l) => fichiers[l.ids[0]].zone === 'docs').length, 0, { nom: pluriel(photos.length, 'photo', 'photos'), ids: photos });
    return lignes;
  }

  async function envoyerTout() {
    const E = etat.envoi, total = E.fichiers.reduce((t, f) => t + f.fichier.size, 0);
    const envoye = {}; E.fichiers.forEach((f, i) => { envoye[i] = E.faits[i] ? f.fichier.size : 0; });
    const lignes = lignesAffichees(E.fichiers);
    const debut = Date.now(); let base = Object.values(envoye).reduce((a, b) => a + b, 0);
    const rendre = () => {
      const fait = Object.values(envoye).reduce((a, b) => a + b, 0);
      const pct = total ? Math.min(100, Math.floor((100 * fait) / total)) : 100;
      $('pct').textContent = pct + ' %'; $('barreGlobale').style.width = pct + '%';
      $('mo').textContent = taille(fait) + ' sur ' + taille(total);
      const debit = (fait - base) / Math.max(1, (Date.now() - debut) / 1000);
      $('reste').textContent = pct >= 100 ? 'Terminé' : (debit > 0 && fait - base > 2e6 ? 'Encore environ ' + Math.max(1, Math.round((total - fait) / debit / 60)) + ' min' : 'Calcul du temps restant…');
      const box = $('lignesEnvoi'); box.innerHTML = '';
      for (const l of lignes) {
        const tot = l.ids.reduce((t, i) => t + E.fichiers[i].fichier.size, 0), f = l.ids.reduce((t, i) => t + envoye[i], 0);
        const p = tot ? Math.floor((100 * f) / tot) : 100, fini = l.ids.every((i) => E.faits[i]);
        const d = document.createElement('div'); d.className = 'lp';
        d.innerHTML = '<span></span><span class="etat"></span><div class="barre"><i></i></div>';
        d.children[0].textContent = l.nom; d.children[1].textContent = fini ? '✓ envoyé' : p + ' %';
        if (fini) d.children[1].classList.add('fini'); d.querySelector('i').style.width = (fini ? 100 : p) + '%';
        box.appendChild(d);
      }
    };
    rendre();
    await racine.Envoi.ecran.garder();          // écran allumé (téléphone) ou ordinateur éveillé (Wake Lock), si le navigateur le permet
    etat.envoiEnCours = true;
    const echecs = [];
    for (let i = 0; i < E.fichiers.length; i++) {
      if (E.faits[i]) continue;
      const f = E.fichiers[i];
      const res = await racine.Envoi.envoyerFichier(f.fichier, E.urls[i], {
        progres: (n) => { envoye[i] = n; E.decales[i] = n; rendre(); },
        info: () => { $('reste').textContent = 'Connexion coupée : l\'envoi reprend tout seul…'; },
      }, E.decales[i] || 0);
      if (res.ok) { E.faits[i] = true; envoye[i] = f.fichier.size; } else echecs.push(i);
      rendre();
    }
    racine.Envoi.ecran.lacher();
    etat.envoiEnCours = false;
    if (echecs.length) {
      $('msgEnvoi').textContent = pluriel(echecs.length, 'fichier n\'est pas parti', 'fichiers ne sont pas partis') + '. Garde l\'app ouverte et touche « Réessayer ».';
      $('msgEnvoi').hidden = false; $('piedEnvoi').hidden = false; $('btnReessayer').onclick = () => { $('msgEnvoi').hidden = true; $('piedEnvoi').hidden = true; envoyerTout(); };
      return;
    }
    terminer();
  }

  async function terminer() {
    const E = etat.envoi;
    const nbDocs = E.fichiers.filter((f) => f.zone === 'docs').length;
    const nbMedias = E.fichiers.filter((f) => f.zone === 'medias' && !f.commentaire).length;
    const nbFeuilles = E.fichiers.filter((f) => f.zone === 'docs' && f.categorie === 'feuille').length;
    etat.finEnCours = appeler('fin', Object.assign({}, E.demande, { nbDocs, nbMedias, nbFeuilles }));   // trace côté serveur : l'écran n'attend pas, mais la relecture de « derniers » attend qu'elle soit notée
    noterEnvoi(E.apres.libelle, E.apres.cle, { retour: nbFeuilles > 0, medias: nbMedias > 0 });
    if (E.apres.fin === 'termine') {
      const box = $('rangement'); box.innerHTML = '';
      const ligne = (titre, sous) => { const d = document.createElement('div'); d.className = 'rg'; d.innerHTML = '<b></b><span></span>'; d.children[0].textContent = titre; d.children[1].textContent = sous; box.appendChild(d); };
      const sous = etat.soiree.lieu + ' · ' + etat.soiree.client;
      if (nbDocs) ligne(pluriel(nbDocs, 'document envoyé', 'documents envoyés'), sous);
      if (nbMedias) ligne(phraseMedias(nbMedias), sous);
      etat.docs = []; etat.medias = [];
      if (etat.soirees) { const s = etat.soirees.find((x) => x.cle === etat.soiree.cle); if (s) s.envoye = true; }
    } else {
      const box = $('rangementVisite'); box.innerHTML = '<div class="rg"><b></b><span></span></div>';
      box.querySelector('b').textContent = phraseMedias(nbMedias);
      box.querySelector('span').textContent = E.apres.libelle;
      etat.visite = []; $('comVisite').value = '';
    }
    etat.envoi = null;
    aller(E.apres.fin);
  }

  // Ordinateur : prévenir avant de fermer l'onglet pendant un envoi.
  window.addEventListener('beforeunload', (ev) => { if (etat.envoiEnCours) { ev.preventDefault(); ev.returnValue = ''; } });

  function deconnecter() { memoire.oublier('empreinte'); etat.prenom = ''; aller('connexion'); rendreCases(); }

  // ---- démarrage : le téléphone retrouve tout seul ce qu'il lui faut (aucun lien à « # » nécessaire)
  (async () => {
    if (!memoire.lire('empreinte', '')) { aller('connexion'); rendreCases(); return; }
    aller('chargement');
    const r = await appeler('connexion');
    if (r.ok) { etat.prenom = r.prenom; memoire.ecrire('prenom', r.prenom); aller('accueil'); return; }
    if (r.raison === 'code') { deconnecter(); return; }
    aller('accueil');   // pas de réseau : on garde le prénom connu, les écrans diront s'il manque la connexion
  })();

  // ---- mise à jour automatique : l'iPhone garde la page en mémoire. À l'ouverture et à chaque retour sur l'app,
  // on relit la page en ligne sans cache ; si son numéro de version a changé, on recharge (jamais pendant un envoi).
  if (typeof document !== 'undefined' && typeof fetch === 'function') {
    const versionActuelle = () => { const sc = document.querySelector('script[src*="app.js"]'); const m = sc && sc.getAttribute('src').match(/v=(\d+)/); return m ? m[1] : null; };
    const verifierVersion = async () => {
      try {
        if (typeof etat !== 'undefined' && etat.envoiEnCours) return;
        const r = await fetch('./?verif=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) return;
        const m = (await r.text()).match(/app\.js\?v=(\d+)/);
        const actuelle = versionActuelle();
        if (m && actuelle && m[1] !== actuelle) racine.location.replace('./?maj=' + m[1]);
      } catch (e) { /* hors connexion : on garde la version en place */ }
    };
    verifierVersion();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') verifierVersion(); });
  }
})(typeof window !== 'undefined' ? window : globalThis);
