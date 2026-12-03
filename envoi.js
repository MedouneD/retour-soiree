// envoi.js — moteur d'envoi des fichiers, sans aucun affichage. Repris de la page de test de l'étape B, version 2,
// qui marche sur l'iPhone le 2026-12-03 : le téléphone envoie chaque fichier DIRECTEMENT à Google Drive, par morceaux,
// sur une session ouverte par n8n. n8n ne voit jamais le contenu des fichiers.
//  - en-tête X-GUploader-No-308 : Google répond 200 + « X-HTTP-Status-Code-Override: 308 » au lieu d'un vrai 308 ;
//  - chaque morceau est lu en mémoire avant l'envoi (une erreur de lecture est dite comme telle) ;
//  - reprise après une coupure (écran éteint, réseau) : on redemande à Google où il en est.
'use strict';
(function (racine) {
  const MORCEAU = 8 * 1024 * 1024;                  // 8 Mio, multiple de 256 Kio comme l'exige Drive
  const ESSAIS_MAX = 25;
  const NO308 = { 'X-GUploader-No-308': 'yes' };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  function prochainOctet(range, defaut) {           // « bytes=0-8388607 » -> 8388608
    const m = /bytes=0-(\d+)/.exec(range || '');
    return m ? Number(m[1]) + 1 : defaut;
  }

  async function lireMorceau(f, debut, fin) {
    try { return { octets: await f.slice(debut, fin + 1).arrayBuffer() }; }
    catch (e) { return { erreur: 'lecture du fichier impossible (' + ((e && e.name) || 'erreur') + ')' }; }
  }

  function requete(methode, url, entetes, corps, surProgres) {
    return new Promise((ok) => {
      const x = new XMLHttpRequest();
      try {
        x.open(methode, url);
        for (const k of Object.keys(entetes)) x.setRequestHeader(k, entetes[k]);
      } catch (e) { ok({ statut: -1, diagnostic: 'requête refusée par le navigateur' }); return; }
      if (surProgres) x.upload.onprogress = (e) => surProgres(e.loaded);
      x.onload = () => {
        const sur = x.getResponseHeader('X-HTTP-Status-Code-Override');
        const statut = sur ? Number(sur) : x.status;
        ok({ statut, range: x.getResponseHeader('Range'), texte: x.responseText,
          diagnostic: statut >= 400 ? 'Google a répondu ' + statut : '' });
      };
      x.onerror = () => ok({ statut: 0, diagnostic: 'réseau coupé' });
      x.ontimeout = () => ok({ statut: 0, diagnostic: 'délai dépassé' });
      x.onabort = () => ok({ statut: 0, diagnostic: 'envoi interrompu' });
      x.timeout = 120000;
      x.send(corps);
    });
  }

  async function etat(url, taille) {
    const r = await requete('PUT', url, Object.assign({}, NO308, { 'Content-Range': 'bytes */' + taille }), null);
    if (r.statut === 200 || r.statut === 201) return { fini: true, drive: lireJson(r.texte) };
    if (r.statut === 308) return { fini: false, decale: r.range ? prochainOctet(r.range, 0) : null };
    return { erreur: r.diagnostic || ('statut ' + r.statut), statut: r.statut };
  }
  function lireJson(t) { try { return JSON.parse(t || '{}'); } catch (e) { return {}; } }

  // Envoie UN fichier sur sa session. suivi : { progres(octetsEnvoyes), info(texte) }.
  // Rend { ok, drive, raison }. depart : octet de reprise connu (0 au départ).
  async function envoyerFichier(f, url, suivi, depart) {
    let decale = depart || 0, essais = 0;
    const attendre = async (diag) => { essais++; suivi.info(diag); await pause(Math.min(30000, 2000 * essais)); };
    while (essais <= ESSAIS_MAX) {
      if (essais > 0 || decale > 0) {
        const e = await etat(url, f.size);
        if (e.fini) { suivi.progres(f.size); return { ok: true, drive: e.drive }; }
        if (e.erreur) {
          if (e.statut === 404 || e.statut === 410) return { ok: false, raison: 'session expirée' };
          await attendre(e.erreur); continue;
        }
        if (e.decale !== null) decale = e.decale;
      }
      const fin = Math.min(decale + MORCEAU, f.size) - 1;
      const m = await lireMorceau(f, decale, fin);
      if (m.erreur) { await attendre(m.erreur); continue; }
      const r = await requete('PUT', url, Object.assign({}, NO308, { 'Content-Range': 'bytes ' + decale + '-' + fin + '/' + f.size }),
        m.octets, (n) => suivi.progres(decale + n));
      if (r.statut === 308) { decale = r.range ? prochainOctet(r.range, fin + 1) : fin + 1; suivi.progres(decale); continue; }
      if (r.statut === 200 || r.statut === 201) { suivi.progres(f.size); return { ok: true, drive: lireJson(r.texte) }; }
      if (r.statut === 404 || r.statut === 410) return { ok: false, raison: 'session expirée' };
      await attendre(r.diagnostic || ('statut ' + r.statut));
    }
    return { ok: false, raison: 'trop de coupures' };
  }

  // Garde l'écran allumé pendant l'envoi quand le navigateur le permet (sinon on continue sans).
  const ecran = {
    verrou: null, voulu: false,
    async garder() {
      this.voulu = true;
      try { if (navigator.wakeLock && !this.verrou) { this.verrou = await navigator.wakeLock.request('screen'); this.verrou.addEventListener('release', () => { this.verrou = null; }); } }
      catch (e) { this.verrou = null; }
    },
    lacher() { this.voulu = false; try { if (this.verrou) this.verrou.release(); } catch (e) { /* rien */ } this.verrou = null; },
  };
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ecran.voulu) ecran.garder(); });
  }

  racine.Envoi = { envoyerFichier, prochainOctet, ecran, MORCEAU };
})(typeof window !== 'undefined' ? window : globalThis);
