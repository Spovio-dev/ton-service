/* ============================================================
   SPOVIO — Composants UI/UX (français, dark theme)
   Basés sur le prompt v0.app et les patterns existants
   ============================================================ */

/* ---------- Composant Accueil ---------- */
const Accueil = () => {
  const [ecran, setEcran] = useState('accueil')
  const [taille, setTaille] = useState('')
  const [erreur, setErreur] = useState(null)

  const choisir = (fichier) => {
    setLignes(prev => [...prev, { fichier, label: 'auto', crop: 'auto' }])
  }

  return (
    <section>
      <header className="hero">
        <img src="/spovio-logo.png" alt="Spovio" />
        <div>
          <h1>Spovio — analyse du service de tennis</h1>
          <p>
            Envoie une ou deux vues de ton service. Spovio suit la posture image
            par image, découpe les huit étapes et compare chaque angle aux repères
            de l'entraîneur.
          </p>
        </div>
      </header>

      {erreur && <p className="note alerte-txt">{erreur}</p>}

      <div className="bloc">
        <h2>Nouvelle analyse</h2>
        <p>
          La taille du joueur calibre les mesures en mètres : indique-la entre
          120 et 230 cm pour lancer l'analyse.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!tailleOk) return
            envoyer(false)
          }}
        >
          <div className="champs">
            <div className="champ">
              <label>
                Taille du joueur (cm)
                <input
                  type="number"
                  value={taille}
                  onChange={(e) => setTaille(e.target.value)}
                  min="120"
                  max="230"
                  required
                />
              </label>
              {!tailleOk && (
                <p className="note">
                  La taille du joueur calibre les mesures en mètres :
                  indique-la entre 120 et 230 cm pour lancer l'analyse.
                </p>
              )}
            </div>

            <div className="champ">
              <label>
                Couper automatiquement avant/après service
                <input
                  type="checkbox"
                  checked={garder}
                  onChange={(e) => setGarder(e.target.checked)}
                />
              </label>
            </div>
          </div>

          <button className="sec" type="submit" disabled={envoi}>
            {envoi ? 'Envoi…' : 'Analyser le service'}
          </button>
        </form>
      </div>

      <div className="bloc">
        <h2>Séances précédentes</h2>
        <p>Rien pour le moment</p>
        {/* Liste des séances charger via SSE ou API */}
      </div>
    </section>
  )
}

/* ---------- Composant Video avec fallback codec ---------- */
const Video = ({ src, onPlay, innerRef, ...reste }) => {
  const [ko, setKo] = useState(false)
  if (ko) {
    return (
      <p className="note alerte-txt">
        Ce navigateur ne peut pas lire cette vidéo
        (codec non pris en charge). <a href={src}>Télécharge-la</a> pou
          r utilisation externe.
      </p>
    )
  }

  return (
    <video
      src={src}
      ref={innerRef}
      playsInline
      autoPlay={!!onPlay}
      style={{ maxWidth: '340px', width: '100%', borderRadius: var(--r), background: '#000' }}
      onError={(e) => setKo(true)}
      {...reste}
    />
  )
}

/* ---------- Composant Progression SSE ---------- */
useEffect(() => {
  if (ecran !== 'analyse' || !sid) return
  let source = null
  let vivant = true
  let minuteur = null

  const fermer = () => { if (source) { source.close(); source = null } }

  const complet = async () => {
    try {
      const r = await fetch(`/api/sessions/${sid}`)
      const s = await r.json()
      if (!vivant) return null
      if (!r.ok) { setErreur(s.erreur || 'Séance introuvable'); return null }
      setSeance(s)
      if (s.etat !== 'en cours') {
        if (s.etat === 'terminé') setEcran('resultat')
        else setErreur('Aucune vue n\'a pu être analysée. Ouvre la séance pour voir le motif.')
        chargerHistorique()
      }
      return s
    } catch {
      if (vivant) setErreur('Le serveur ne répond pas.')
      return null
    }
  }

  const suivre = () => {
    if (!vivant) return
    source = new EventSource(`/api/sessions/${sid}/flux`)
    source.onmessage = (ev) => {
      if (!vivant) return
      try {
        const maj = JSON.parse(ev.data)
        if (maj.etat && maj.etat !== 'en cours') {
          fermer()
          complet().then((s) => { if (vivant && s && s.etat === 'en cours') suivre() })
        } else {
          setSeance((prec) => (prec ? { ...prec, ...maj } : maj))
        }
      } catch { /* message incomplet : le suivant le remplacera */ }
    }
    source.onerror = () => {
      fermer()
      if (!vivant) return
      minuteur = setTimeout(() => {
        if (!vivant) return
        complet().then((s) => { if (vivant && s && s.etat === 'en cours') suivre() })
      }, 1500)
    }
  }

  complet().then((s) => { if (vivant && s && s.etat === 'en cours') suivre() })

  return () => {
    vivant = false
    if (minuteur) clearTimeout(minuteur)
    fermer()
  }
}, [ecran, sid])

/* ---------- Composant Resultat ---------- */
const Resultat = ({ seance, onRafraichir }) => {
  const resultats = seance.videos
    .filter(v => v.etat === 'terminé')
    .map(v => v.resultat)

  return (
    <section>
      {resultats.length === 0 && (
        <p className="note">Aucune vue n'a pu être analysée.</p>
      )}

      <div className="bloc">
        <h2>Métriques clés</h2>
        <div className="vues">
          {resultats[0] && resultats[0].mesures && (
            <div>
              <p>Taille joueur : {resultats[0].mesures.taille_cm} cm</p>
              <p>Échelle cm/px : {resultats[0].mesures.echelle_cm_par_px}</p>
              <p>Saut cm : {resultats[0].mesures.saut_cm}</p>
              <p>Arabesque cm : {resultats[0].mesures.arabesque_cm}</p>
              <p>Vitesse poignet max ms : {resultats[0].mesures.vitesse_poignet_max_ms}</p>
            </div>
          )}
        </div>
      </div>

      <div className="bloc">
        <h2>Les 8 étapes</h2>
        <div className="filet">
          {resultats[0] && resultats[0].etapes.map((e, i) => (
            <div key={i} className="vue-ligne">
              <div className="vue-haut">
                <span>Étape {e.numero}: {e.nom}</span>
                <span>{e.temps}s → {e.fin}s ({e.duree}s)</span>
              </div>
              <div>
                <p>Angle coude: {e.angles.coude}°</p>
                <p>Angle tronc: {e.angles.tronc}°</p>
                <p>Hauteur poignet: {e.mesures.hauteur_poignet_m} m</p>
              </div>
              <div>
                <a href={`/api/sessions/${seance.id}/${e.image ? 'v1' : ''}/bilan.pdf`} className="sec">
                  PDF bilan
                </a>
                <a href={`/files/${seance.id}/v1/service_etapes.mp4`} className="nu">
                  Vidéo étapes
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>

      <button className="sec" onClick={() => setEcran('accueil')}>
        Nouvelle analyse
      </button>
    </section>
  )
}

/* ---------- Composant Comparaison ---------- */
const Comparaison = ({ seances, entrees }) => {
  const cols = entrees.map((v) => ({ ...v, label: v.titre, cle: `${v.sid}-${v.id}` }))

  return (
    <section>
      <h1>Comparaison</h1>

      {seance.mode === 'services' && (
        <p>
          Chaque vignette montre l'instant repéré : si le joueur n'y a pas
          le bras tendu vers la balle, décoche ce service.
        </p>
      )}

      {seance.mode === 'comparaison' && (
        <p>
          Le nom de fichier est le signal fiable d'identité : deux vues envoyées
          ensemble ne diffèrent que par « vue1 / vue2 ». La chronologie ne fait
          que corroborer — sur un seul service elle ne peut rien prouver, mais ça
          n'infirme pas les noms.
        </p>
      )}

      {/* Affichage deux colonnes */}
      <div className="verif">
        {/* ... logique de vérification existante ... */}
      </div>

      <div className="actions">
        <button
          disabled={!prets.length || !tailleOk || !coupeOk || envoi || scan?.etat === 'cours'
            || verif?.verdict === 'noms_differents'
            || (prets.length === 1 && sansService(scan, lignes[0]))
          onClick={() => envoyer(false)}
        >
          {envoi ? 'Envoi…'
            : prets.length === 1 && sansService(scan, lignes[0]) ? 'Aucun service à analyser'
              : scan?.etat === 'cours' ? 'Repérage des services…'
                : servicesChoisis.length > 1 && prets.length === 1 ? `Analyser les ${servicesChoisis.length} services`
                  : prets.length > 1 ? `Analyser les ${prets.length} vues` : 'Analyser le service'}
        </button>

        <button className="sec" onClick={() => setLignes([...lignes, { fichier: null, label: 'auto', crop: 'auto' }])}>
          Ajouter une vue
        </button>

        <label>
          <input
            type="checkbox"
            checked={garder}
            onChange={(e) => setGarder(e.target.checked)}
          />
          Couper automatiquement avant et après le service
        </label>
      </div>

      {!tailleOk && <p className="note">
        La taille du joueur calibre les mesures en mètres : indique-la entre 120 et 230 cm pour lancer l'analyse.
      </p>}
    </section>
  )
}