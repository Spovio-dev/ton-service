import { useEffect, useRef, useState } from 'react'
import { api, ApiError, messageErreur } from './api'
import './App.css'

const COULEURS = ['#b4b4b4', '#3ca0ff', '#ffc83c', '#78dc50', '#ff783c', '#dc50c8', '#ffc800', '#ffffff']
const LABELS = ['Latérale', 'Arrière', 'Face', 'Autre']
const dateFr = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const CLASSE_ETAT = { 'terminé': 'fini', 'en cours': 'cours', 'erreur': 'rate', 'interrompu': 'rate' }

const Filet = () => (
  <div className="filet" aria-hidden="true">{COULEURS.map((c) => <span key={c} style={{ background: c }} />)}</div>
)

/* Lecteur vidéo avec repli : si le navigateur ne décode pas le fichier (codec exotique),
   on propose le téléchargement au lieu de laisser un cadre noir sans explication. */
const Video = ({ src, innerRef, ...reste }) => {
  const [ko, setKo] = useState(false)
  if (ko) {
    return <p className="note alerte-txt">Ce navigateur ne peut pas lire cette vidéo (codec non pris en
      charge). <a href={src}>Télécharge-la</a> pour la lire hors du navigateur.</p>
  }
  return <video ref={innerRef} src={src} onError={() => setKo(true)} {...reste} />
}

export default function App() {
  const [ecran, setEcran] = useState('accueil') // accueil | analyse | resultat
  const [sid, setSid] = useState(null)
  const [seance, setSeance] = useState(null)
  const [historique, setHistorique] = useState([])
  const [erreur, setErreur] = useState(null)
  const [utilisateur, setUtilisateur] = useState(null)
  const [authPret, setAuthPret] = useState(false)
  const [abonnement, setAbonnement] = useState(null)
  const [notifications, setNotifications] = useState([])
  const [features, setFeatures] = useState(null)
  const [tailleProfil, setTailleProfil] = useState(null)

  const chargerHistorique = async () => {
    try { setHistorique(await api.get('/api/sessions')) }
    catch (e) { setErreur(messageErreur(e)) }
  }
  const chargerDonneesUtiles = async () => {
    try {
      const [ab, notif, feat, profil] = await Promise.all([
        api.get('/api/abonnement').catch(() => null),
        api.get('/api/notifications').catch(() => null),
        api.get('/api/features').catch(() => null),
        api.get('/api/profil/moi').catch(() => null),
      ])
      if (ab) setAbonnement(ab.abonnement)
      if (notif) setNotifications(notif.notifications || [])
      if (feat) setFeatures(feat)
      if (profil?.taille_cm) setTailleProfil(profil.taille_cm)
    } catch { /* ces données sont optionnelles */ }
  }
  // vérifier la session avant d'afficher l'interface : sans compte, on montre le formulaire
  useEffect(() => {
    let vivant = true
    const verifier = async () => {
      try {
        const u = await api.get('/api/utilisateur')
        if (vivant) {
          setUtilisateur(u)
          setEcran(ecranInitial(u.role))
        }
      } catch { /* serveur indisponible : l'écran de connexion permettra de réessayer */ }
      if (vivant) setAuthPret(true)
    }
    verifier()
    return () => { vivant = false }
  }, [])

  // l'historique se charge après le rendu (appel réseau) : ce n'est pas un setState synchrone
  useEffect(() => {
    if (utilisateur) { chargerHistorique(); chargerDonneesUtiles() } // eslint-disable-line react/set-state-in-effect
  }, [utilisateur])

  // suivi de l'analyse : flux SSE (Server-Sent Events) au lieu d'une interrogation
  // toutes les 1,5 s. Le serveur n'envoie que ce qui change, et seulement la progression.
  useEffect(() => {
    if (ecran !== 'analyse' || !sid) return
    let source = null
    let vivant = true
    let minuteur = null

    const fermer = () => { if (source) { source.close(); source = null } }

    const complet = async () => {
      try {
        const s = await api.get(`/api/sessions/${sid}`)
        if (!vivant) return null
        setSeance(s)
        if (s.etat !== 'en cours') {
          if (s.etat === 'terminé') setEcran('resultat')
          else setErreur('Aucune vue n’a pu être analysée. Ouvre la séance pour voir le motif.')
          chargerHistorique()
        }
        return s
      } catch (e) {
        if (vivant) setErreur(messageErreur(e))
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
          if (maj.etat && maj.etat !== 'en cours') {   // fini : recharger le détail complet
            fermer(); complet()
          } else {
            setSeance((prec) => (prec ? { ...prec, ...maj } : maj))
          }
        } catch { /* message incomplet : le suivant le remplacera */ }
      }
      // coupure réseau : on referme et on retente une fois l'état connu (jamais de
      // reconnexion en boucle sur une séance supprimée)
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
    return () => { vivant = false; if (minuteur) clearTimeout(minuteur); fermer() }
  }, [ecran, sid])

  const ouvrir = async (id) => {
    setErreur(null)
    try {
      const s = await api.get(`/api/sessions/${id}`)
      setSid(id); setSeance(s); setEcran(s.etat === 'en cours' ? 'analyse' : 'resultat')
      window.scrollTo(0, 0)
    } catch (e) { setErreur(messageErreur(e)) }
  }
  const accueil = () => { setEcran('accueil'); setSeance(null); setSid(null); setErreur(null); chargerHistorique() }
  const supprimer = async (id) => {
    if (!window.confirm('Supprimer cette séance, ses vidéos et ses mesures ?')) return
    try { await api.delete(`/api/sessions/${id}`) }
    catch (e) { setErreur(messageErreur(e)) }
    chargerHistorique()
  }
  const lancee = (id) => { setSid(id); setSeance(null); setEcran('analyse') }

  // comparer deux séances déjà analysées : on rassemble leurs entrées terminées en
  // une seule liste, chacune sachant de quelle séance elle vient (pour ses images)
  const [comparees, setComparees] = useState(null)
  const comparer = async (ids) => {
    setErreur(null)
    try {
      const seances = await Promise.all(ids.map((id) => api.get(`/api/sessions/${id}`)))
      const entrees = seances.flatMap((s) => s.videos
        .filter((v) => v.etat === 'terminé')
        .map((v) => ({ ...v, sid: s.id, seance: s, titre: `${s.nom} — ${v.label}` })))
      if (entrees.length < 2) { setErreur('Il faut au moins deux analyses terminées pour comparer.'); return }
      setComparees({ seances, entrees }); setEcran('comparaison'); window.scrollTo(0, 0)
    } catch { setErreur('Le serveur ne répond pas.') }
  }

  const deconnecter = async () => {
    try { await api.post('/api/deconnexion') } catch { /* déconnexion locale quand même */ }
    setUtilisateur(null); setHistorique([]); setSeance(null); setSid(null)
    setAbonnement(null); setNotifications([])
    setEcran('accueil'); setComparees(null); setErreur(null)
  }

  const connecte = (u) => { setUtilisateur(u); setEcran(ecranInitial(u.role)); chargerDonneesUtiles() }

  const marquerNotificationsLues = async () => {
    await Promise.all(notifications.filter((n) => !n.lu).map((n) =>
      api.post(`/api/notifications/${n.id}/lu`).catch(() => null)))
    setNotifications((liste) => liste.map((n) => ({ ...n, lu: true })))
  }

  if (!authPret) return <main className="corps"><p className="bloc note">Vérification de la session…</p></main>
  if (!utilisateur) return <Connexion onConnecte={connecte} features={features} />

  return (
    <>
      <header className="barre">
        <div className="barre-in">
          <div className="marque">
            <img src="/spovio-mark.png" alt="Spovio" />
            <span className="mot">SPOVIO</span>
          </div>
          <div className="barre-sep" />
          <p className="barre-titre">Analyse du service de tennis</p>
          <span className="espace" />
          {['super_admin', 'coach', 'club_admin'].includes(utilisateur.role) ? <>
            <button className={ecran === ecranInitial(utilisateur.role) ? 'petit' : 'sec petit'}
                    onClick={() => { setEcran(ecranInitial(utilisateur.role)); setErreur(null) }}>
              {utilisateur.role === 'super_admin' ? 'Tableau de bord' : 'Espace entraîneur'}
            </button>
            <button className={ecran !== ecranInitial(utilisateur.role) ? 'petit' : 'sec petit'}
                    onClick={accueil}>Analyse</button>
          </> : ecran !== 'accueil' && <button className="sec petit" onClick={accueil}>Séances</button>}
          {abonnement && <span className="quota" title={`Plan ${abonnement.plan}`}>
            <span>Quota : {abonnement.usage.analyses}/{abonnement.quota.analyses}</span>
            <span className="quota-barre"><span style={{
              width: `${Math.min(100, (abonnement.usage.analyses / Math.max(1, abonnement.quota.analyses)) * 100)}%`,
            }} /></span>
          </span>}
          {notifications.length > 0 && <button className="sec petit cloche"
            title={`${notifications.filter((n) => !n.lu).length} notification(s)`}
            onClick={marquerNotificationsLues}>
            🔔 {notifications.filter((n) => !n.lu).length || ''}
          </button>}
          <span className="utilisateur">Connecté : <b>{utilisateur.email || utilisateur.user_id}</b> · {utilisateur.role}</span>
          <button className="sec petit" onClick={deconnecter}>Déconnexion</button>
        </div>
      </header>
      {/* filet : le dégradé de la marque tant qu'il n'y a pas d'étapes, les 8 couleurs ensuite */}
      {ecran === 'resultat' ? <Filet /> : <div className="filet-marque" aria-hidden="true" />}

      <main className="corps">
        {erreur && <p className="bloc alerte-txt" role="alert" aria-live="assertive">{erreur}</p>}
        {ecran === 'admin' && <AdminDashboard onOuvrir={ouvrir} />}
        {ecran === 'coach' && <CoachDashboard onOuvrir={ouvrir} />}
        {ecran === 'accueil' && <>
          <GuideFilmage />
          <Nouvelle onLancee={lancee} onErreur={setErreur} abonnement={abonnement}
                    onAbonnement={setAbonnement} tailleProfil={tailleProfil}
                    estCoach={['coach', 'club_admin', 'super_admin'].includes(utilisateur.role)} />
          <BandeauAbonnement abonnement={abonnement} />
          {notifications.length > 0 && <Notifications liste={notifications} />}
          <Seances liste={historique} onOuvrir={ouvrir} onSupprimer={supprimer} onComparer={comparer} />
        </>}
        {ecran === 'analyse' && <>
          <Progression seance={seance} onRetour={accueil} />
          <Seances liste={historique} onOuvrir={ouvrir} onSupprimer={supprimer} onComparer={comparer} />
        </>}
        {ecran === 'resultat' && seance && <Resultat seance={seance} onRafraichir={() => ouvrir(sid)} />}
        {ecran === 'comparaison' && comparees && <Comparaison {...comparees} />}
      </main>

      <footer className="pied">
        <img src="/spovio-mark.png" alt="" />
        <span>Spovio — mesures 2D indicatives, à valider avec l’entraîneur.</span>
      </footer>
    </>
  )
}

/* ---------------------------------------------------------------- tableau de bord admin */
const STATUTS = {
  AVAILABLE: ['Disponible', 'ok'],
  IN_DEVELOPMENT: ['En développement', 'encours'],
  COMING_SOON: ['Bientôt disponible', 'attente'],
  DISABLED: ['Désactivé', 'off'],
}
const ecranInitial = (role) => role === 'super_admin' ? 'admin'
  : (role === 'coach' || role === 'club_admin') ? 'coach' : 'accueil'

/* ---------------------------------------------------------------- guide de filmage */
function GuideFilmage() {
  const [ouvert, setOuvert] = useState(false)
  return <section className="bloc guide">
    <div className="bloc-tete">
      <h2>Avant de filmer</h2>
      <button className="nu petit" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
        {ouvert ? 'Masquer le guide' : 'Voir le guide de placement'}
      </button>
    </div>
    {ouvert ? <div className="guide-grille">
      <div><b>1. Place la caméra</b><p className="note">À hauteur d’épaule, à 4–6 m sur le côté ou derrière le joueur. Cadre le joueur entier, balle comprises.</p></div>
      <div><b>2. Vise la lumière</b><p className="note">Filme de face ou de trois quarts, jamais contre-jour. Évite les ombres portées sur le visage.</p></div>
      <div><b>3. Règle la vidéo</b><p className="note">Paysage (pas vertical), 60 fps si possible, au moins 25 fps. Une vidéo trop sombre ou saccadée baisse la précision des mesures.</p></div>
      <div><b>4. Un seul joueur</b><p className="note">Dégage l’arrière-plan : plusieurs personnes dans l’image rendent la détection du service moins fiable.</p></div>
    </div> : <p className="note">Caméra à hauteur d’épaule, joueur entier dans le cadre, lumière de face, 60 fps si possible.</p>}
  </section>
}

/* ---------------------------------------------------------------- abonnement / notifications */
function BandeauAbonnement({ abonnement }) {
  if (!abonnement) return null
  const { plan, usage, quota, restant, statut } = abonnement
  return <section className="bloc">
    <div className="bloc-tete"><h2>Mon abonnement</h2><p className="note">Plan {plan} · {statut}</p></div>
    <p className="note">Analyses ce mois : <b>{usage.analyses}/{quota.analyses}</b> — {restant} restante(s).
      Athlètes : {usage.athlètes}/{quota.athletes}.</p>
    <div className="quota-barre grande"><span style={{
      width: `${Math.min(100, (usage.analyses / Math.max(1, quota.analyses)) * 100)}%`,
    }} /></div>
    {restant === 0 && <p className="note alerte-txt">Quota atteint. Passe à un plan supérieur ou achète des crédits pour continuer (code QUOTA_EXCEEDED).</p>}
  </section>
}

function Notifications({ liste }) {
  return <section className="bloc">
    <div className="bloc-tete"><h2>Notifications</h2><p className="note">{liste.length} récente(s)</p></div>
    <ul className="notifications">
      {liste.slice(0, 5).map((n) => <li key={n.id}>
        <b>{n.titre}</b> {n.message}
        <span className="note">{n.date ? dateFr(n.date) : ''}</span>
      </li>)}
    </ul>
  </section>
}

function CoachDashboard({ onOuvrir }) {
  const [donnees, setDonnees] = useState(null)
  const [erreur, setErreur] = useState(null)

  useEffect(() => {
    let vivant = true
    api.get('/api/coach/dashboard')
      .then((d) => { if (vivant) setDonnees(d) })
      .catch((e) => { if (vivant) setErreur(messageErreur(e)) })
    return () => { vivant = false }
  }, [])

  if (erreur) return <p className="bloc alerte-txt" role="alert">{erreur}</p>
  if (!donnees) return <p className="bloc note">Chargement de l’espace entraîneur…</p>

  const { stats, athletes, analyses, fonctionnalites, sessions } = donnees
  return <>
    <section className="bloc admin-intro">
      <h1>Espace entraîneur</h1>
      <p className="note">Suivi des athlètes et des analyses vidéo. Le bouton « Analyse » ouvre le service de tennis.</p>
    </section>

    <section className="bloc">
      <div className="stats">
        <div className="stat"><b>{stats.athletes}</b><span>Athlètes suivis</span></div>
        <div className="stat"><b>{stats.analyses}</b><span>Analyses enregistrées</span></div>
        <div className="stat"><b>{stats.sessions}</b><span>Séances vidéo</span></div>
      </div>
    </section>

    <section className="bloc">
      <div className="bloc-tete"><h2>Athlètes suivis</h2><p className="note">{athletes.length} athlète(s)</p></div>
      {athletes.length === 0 ? <p className="note">Aucun compte athlète pour le moment.</p> :
        <div className="tableau-defilant">
          <table className="tableau">
            <thead><tr><th>E-mail</th><th>Nom</th><th>Taille</th><th>Organisation</th><th>Actif</th></tr></thead>
            <tbody>
              {athletes.map((a) => <tr key={a.email}>
                <td>{a.email}</td><td>{a.nom || '—'}</td>
                <td>{a.taille ? `${a.taille} cm` : '—'}</td>
                <td>{a.organisation}</td><td>{a.actif ? 'Oui' : 'Non'}</td>
              </tr>)}
            </tbody>
          </table>
        </div>}
    </section>

    <section className="bloc">
      <div className="bloc-tete"><h2>Analyses enregistrées</h2><p className="note">Dernières analyses de la plateforme</p></div>
      {analyses.length === 0 ? <p className="note">Aucune analyse enregistrée pour le moment.</p> :
        <div className="tableau-defilant">
          <table className="tableau">
            <thead><tr><th>Titre</th><th>Mode</th><th>État</th><th>Date</th></tr></thead>
            <tbody>
              {analyses.map((a) => <tr key={a.id}>
                <td>{a.titre}</td><td>{a.mode}</td>
                <td><span className={`badge ${CLASSE_ETAT[a.etat] || ''}`}>{a.etat}</span></td>
                <td>{a.date ? dateFr(a.date) : '—'}</td>
              </tr>)}
            </tbody>
          </table>
        </div>}
    </section>

    <section className="bloc">
      <div className="bloc-tete"><h2>Fonctionnalités</h2><p className="note">Disponibilité des modules</p></div>
      <ul className="fonctionnalites">
        {Object.entries(fonctionnalites).map(([cle, f]) => {
          const [libelle, classe] = STATUTS[f.statut] || [f.statut, 'attente']
          return <li key={cle}>
            <span><b>{f.description}</b> <small>{cle}</small></span>
            <span className={`badge ${classe}`}>{libelle}</span>
          </li>
        })}
      </ul>
    </section>

    <section className="bloc">
      <div className="bloc-tete"><h2>Séances récentes</h2><p className="note">10 dernières analyses vidéo</p></div>
      {sessions.length === 0 ? <p className="note">Aucune séance pour le moment.</p> :
        <div className="tableau-defilant">
          <table className="tableau">
            <thead><tr><th>Nom</th><th>Date</th><th>État</th><th></th></tr></thead>
            <tbody>
              {sessions.map((s) => <tr key={s.id}>
                <td>{s.nom}</td><td>{dateFr(s.date)}</td>
                <td><span className={`badge ${CLASSE_ETAT[s.etat] || ''}`}>{s.etat}</span></td>
                <td><button type="button" className="nu petit" onClick={() => onOuvrir(s.id)}>Ouvrir</button></td>
              </tr>)}
            </tbody>
          </table>
        </div>}
    </section>
  </>
}

function AdminDashboard({ onOuvrir }) {
  const [donnees, setDonnees] = useState(null)
  const [erreur, setErreur] = useState(null)

  useEffect(() => {
    let vivant = true
    api.get('/api/admin/dashboard')
      .then((d) => { if (vivant) setDonnees(d) })
      .catch((e) => { if (vivant) setErreur(messageErreur(e)) })
    return () => { vivant = false }
  }, [])

  if (erreur) return <p className="bloc alerte-txt" role="alert">{erreur}</p>
  if (!donnees) return <p className="bloc note">Chargement du tableau de bord…</p>

  const { stats, utilisateurs, organisations, fonctionnalites, sessions } = donnees
  return <>
    <section className="bloc admin-intro">
      <h1>Tableau de bord</h1>
      <p className="note">Vue d’ensemble de la plateforme SPOVIO. Les analyses vidéo restent accessibles via « Analyse ».</p>
    </section>

    <section className="bloc">
      <div className="stats">
        <div className="stat"><b>{stats.utilisateurs}</b><span>Comptes</span></div>
        <div className="stat"><b>{stats.organisations}</b><span>Organisations</span></div>
        <div className="stat"><b>{stats.memberships}</b><span>Appartenances</span></div>
        <div className="stat"><b>{stats.analyses}</b><span>Analyses enregistrées</span></div>
        <div className="stat"><b>{stats.sessions}</b><span>Séances vidéo</span></div>
      </div>
    </section>

    <section className="bloc">
      <div className="bloc-tete"><h2>Utilisateurs</h2><p className="note">{utilisateurs.length} compte(s)</p></div>
      <div className="tableau-defilant">
        <table className="tableau">
          <thead><tr><th>E-mail</th><th>Rôle</th><th>Organisations</th><th>Actif</th></tr></thead>
          <tbody>
            {utilisateurs.map((u) => <tr key={u.id}>
              <td>{u.email}</td>
              <td><span className="badge">{u.role}</span></td>
              <td>{u.organisations.join(', ') || '—'}</td>
              <td>{u.actif ? 'Oui' : 'Non'}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>

    <section className="bloc">
      <div className="bloc-tete"><h2>Organisations</h2><p className="note">{organisations.length} organisation(s)</p></div>
      <div className="tableau-defilant">
        <table className="tableau">
          <thead><tr><th>Nom</th><th>Membres actifs</th><th>Description</th></tr></thead>
          <tbody>
            {organisations.map((o) => <tr key={o.id}>
              <td>{o.nom}</td><td>{o.membres}</td><td>{o.description || '—'}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>

    <section className="bloc">
      <div className="bloc-tete"><h2>Fonctionnalités</h2><p className="note">Disponibilité des modules</p></div>
      <ul className="fonctionnalites">
        {Object.entries(fonctionnalites).map(([cle, f]) => {
          const [libelle, classe] = STATUTS[f.statut] || [f.statut, 'attente']
          return <li key={cle}>
            <span><b>{f.description}</b> <small>{cle}</small></span>
            <span className={`badge ${classe}`}>{libelle}</span>
          </li>
        })}
      </ul>
    </section>

    <section className="bloc">
      <div className="bloc-tete"><h2>Séances récentes</h2><p className="note">10 dernières analyses</p></div>
      {sessions.length === 0 ? <p className="note">Aucune séance pour le moment.</p> :
        <div className="tableau-defilant">
          <table className="tableau">
            <thead><tr><th>Nom</th><th>Date</th><th>État</th><th></th></tr></thead>
            <tbody>
              {sessions.map((s) => <tr key={s.id}>
                <td>{s.nom}</td><td>{dateFr(s.date)}</td>
                <td><span className={`badge ${CLASSE_ETAT[s.etat] || ''}`}>{s.etat}</span></td>
                <td><button type="button" className="nu petit" onClick={() => onOuvrir(s.id)}>Ouvrir</button></td>
              </tr>)}
            </tbody>
          </table>
        </div>}
    </section>
  </>
}

/* ---------------------------------------------------------------- authentification */
function Connexion({ onConnecte, features }) {
  const [mode, setMode] = useState('connexion') // connexion | inscription | reset
  const [email, setEmail] = useState('')
  const [motDePasse, setMotDePasse] = useState('')
  const [token, setToken] = useState('')
  const [role, setRole] = useState('athlete')
  const [erreur, setErreur] = useState(null)
  const [succes, setSucces] = useState(null)
  const [envoi, setEnvoi] = useState(false)

  const soumettre = async (e) => {
    e.preventDefault()
    setErreur(null); setSucces(null); setEnvoi(true)
    try {
      if (mode === 'reset') {
        if (!token) {
          await api.post('/api/mot-de-passe/demande', { email })
          setSucces('Si ce compte existe, un lien de réinitialisation a été envoyé (visible dans les logs en développement).')
        } else {
          await api.post('/api/mot-de-passe/reinitialise', { token, password: motDePasse })
          setSucces('Mot de passe mis à jour. Tu peux maintenant te connecter.')
          setMode('connexion'); setToken(''); setMotDePasse('')
        }
      } else {
        onConnecte(await api.post(mode === 'connexion' ? '/api/connexion' : '/api/inscription',
          mode === 'connexion' ? { email, password: motDePasse } : { email, password: motDePasse, role }))
      }
    } catch (e) { setErreur(messageErreur(e)) }
    finally { setEnvoi(false) }
  }

  return (
    <>
      <header className="barre">
        <div className="barre-in">
          <div className="marque"><img src="/spovio-mark.png" alt="Spovio" /><span className="mot">SPOVIO</span></div>
          <div className="barre-sep" />
          <p className="barre-titre">Analyse du service de tennis</p>
        </div>
      </header>
      <div className="filet-marque" aria-hidden="true" />
      <main className="corps connexion-corps">
        <section className="bloc connexion-bloc">
          <div className="connexion-tete">
            <img src="/spovio-mark.png" alt="" />
            <div>
              <h1>{mode === 'connexion' ? 'Connecte-toi' : mode === 'inscription' ? 'Crée un compte' : 'Mot de passe oublié'}</h1>
              <p className="note">{mode === 'connexion'
                ? 'Reprends tes séances ou change de compte pour analyser un autre joueur.'
                : mode === 'inscription'
                  ? 'Un compte athlète suffit pour enregistrer tes analyses.'
                  : 'Demande un lien, puis colle-le avec ton nouveau mot de passe.'}</p>
            </div>
          </div>
          {erreur && <p className="bloc alerte-txt" role="alert" aria-live="assertive">{erreur}</p>}
          {succes && <p className="bloc note" role="status">{succes}</p>}
          <form className="connexion-form" onSubmit={soumettre}>
            <label>Adresse e-mail
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                     autoComplete="email" required />
            </label>
            {mode === 'reset' && <label>Jeton reçu par e-mail (facultatif pour demander le lien)
              <input type="text" value={token} onChange={(e) => setToken(e.target.value)}
                     placeholder="Colle le token ici" />
            </label>}
            {(mode !== 'reset' || token) && <label>Mot de passe
              <input type="password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)}
                     autoComplete={mode === 'connexion' ? 'current-password' : 'new-password'}
                     minLength={mode === 'inscription' || token ? 8 : 1} required />
            </label>}
            {mode === 'inscription' && <label>Type de compte
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="athlete">Athlète — analyser mes services</option>
                <option value="coach">Entraîneur — suivre des athlètes</option>
              </select>
            </label>}
            <button type="submit" disabled={envoi}>
              {envoi ? 'En cours…' : mode === 'connexion' ? 'Se connecter'
                : mode === 'inscription' ? 'Créer le compte'
                  : token ? 'Réinitialiser' : 'Envoyer le lien'}
            </button>
          </form>
          <p className="note">
            {mode === 'connexion' ? 'Pas encore de compte ? ' : 'Déjà un compte ? '}
            <button type="button" className="nu petit"
                    onClick={() => { setMode(mode === 'connexion' ? 'inscription' : 'connexion'); setErreur(null); setSucces(null) }}>
              {mode === 'connexion' ? 'En créer un' : 'Se connecter'}
            </button>
            {mode !== 'reset' && <> · <button type="button" className="nu petit"
              onClick={() => { setMode('reset'); setErreur(null); setSucces(null) }}>Mot de passe oublié ?</button></>}
          </p>
          {mode === 'connexion' && features?.demo_mode !== false && <p className="note connexion-indice">
            Démonstration : <b>admin@spovio.local</b> / <b>admin123</b> ·
            entraîneur <b>coach@spovio.local</b> / <b>coach123</b>.
          </p>}
        </section>
      </main>
      <footer className="pied">
        <img src="/spovio-mark.png" alt="" />
        <span>Spovio — mesures 2D indicatives, à valider avec l’entraîneur.</span>
      </footer>
    </>
  )
}

/* ---------------------------------------------------------------- nouvelle analyse */
function Nouvelle({ onLancee, onErreur, abonnement, onAbonnement, tailleProfil, estCoach }) {
  const [nom, setNom] = useState('')
  const [lignes, setLignes] = useState([{ fichier: null, label: 'auto', crop: 'auto' }])
  const [garder, setGarder] = useState(true)
  const [taille, setTaille] = useState('')
  const [envoi, setEnvoi] = useState(false)
  // la taille du profil est proposée mais reste modifiable (un joueur différent peut être filmé)
  useEffect(() => {
    if (tailleProfil && !taille) setTaille(String(tailleProfil)) // eslint-disable-line react/set-state-in-effect
  }, [tailleProfil]) // eslint-disable-line react-hooks/exhaustive-deps
  const tailleOk = +taille >= 120 && +taille <= 230
  const maj = (i, ch) => setLignes(lignes.map((l, j) => (j === i ? { ...l, ...ch } : l)))
  const prets = lignes.filter((l) => l.fichier)
  // une coupe est valable si elle laisse au moins une demi-seconde
  const coupeOk = lignes.every((l) => !l.fichier || !l.debut || !l.fin || +l.fin - +l.debut >= 0.5)
  // aucun service repéré et aucune coupe à la main : il n'y a rien à analyser
  const sansService = (s, l) => s?.etat === 'fait' && !s.erreur && (s.services || []).length === 0
    && !(l?.debut || l?.fin)

  // coupe manuelle : les bornes se prennent sur l'image affichée
  const videos = useRef({})
  const prendre = (i, borne) => {
    const v = videos.current[i]; if (!v) return
    maj(i, { [borne]: v.currentTime.toFixed(2) })
  }
  // lecture de la seule partie gardée : on s'arrête sur un événement de la vidéo,
  // pas en surveillant v.paused (le navigateur met en pause pendant un déplacement)
  const stoppeurs = useRef({})
  async function jouerPlage(i, a, b) {
    const v = videos.current[i]; if (!v) return
    if (stoppeurs.current[i]) v.removeEventListener('timeupdate', stoppeurs.current[i])
    const arret = () => {
      if (v.currentTime < b - 0.03) return
      v.pause(); v.removeEventListener('timeupdate', arret); stoppeurs.current[i] = null
    }
    stoppeurs.current[i] = arret
    v.addEventListener('timeupdate', arret)
    v.currentTime = a
    try { await v.play() } catch { /* le navigateur a refusé la lecture */ }
  }
  const revoir = (i) => {
    const l = lignes[i]
    jouerPlage(i, +l.debut || 0, l.fin ? +l.fin : (l.duree || 0))
  }
  // durée gardée après coupe (null tant que la durée de la vidéo est inconnue)
  const garde = (l) => {
    const b = l.fin ? +l.fin : l.duree
    return b == null ? null : Math.max(0, b - (+l.debut || 0))
  }

  // repérage des services : une vidéo peut en contenir plusieurs, chacun analysé à part
  const [scan, setScan] = useState(null)
  const choisis = scan?.choisis || []
  const servicesChoisis = (scan?.services || []).filter((s) => choisis.includes(s.numero))
  async function reperer(i, fichier) {
    const f = fichier || lignes[i].fichier
    if (!f) return
    setScan({ etat: 'cours' }); onErreur(null)
    const fd = new FormData(); fd.append('video', f)
    try {
      const d = await api.upload('/api/services', fd)
      setScan({ etat: 'fait', ...d, choisis: d.services.map((s) => s.numero) })
    } catch (e) {
      setScan({ etat: 'fait', services: [], erreur: e.message })
    }
  }
  // deux vues : les deux vidéos montrent-elles bien la même série ?
  const [verif, setVerif] = useState(null)
  // Les exports nomment les fichiers « Joueur_Côté_vue1-gauche » : tout ce qui précède
  // « _vue » identifie le service. C'est le seul signal fiable quand les vidéos n'ont pas
  // de son — et il est instantané, sans analyse.
  const cleNom = (n) => n.replace(/\.[^.]+$/, '').split(/_vue\s*\d*/i)[0].trim().toLowerCase()
  const comparerNoms = (a, b) => (/_vue/i.test(a) && /_vue/i.test(b)
    ? { a: cleNom(a), b: cleNom(b), meme: cleNom(a) === cleNom(b) } : null)

  async function verifier(lesDeux) {
    const deux = (lesDeux || prets).slice(0, 2)
    if (deux.length !== 2) return
    const noms = comparerNoms(deux[0].fichier.name, deux[1].fichier.name)
    if (noms && !noms.meme) {        // inutile de balayer les vidéos : les noms suffisent
      setVerif({ etat: 'fait', verdict: 'noms_differents', noms }); return
    }
    setVerif({ etat: 'cours', noms }); onErreur(null)
    const fd = new FormData()
    deux.forEach((l) => fd.append('videos', l.fichier))
    try {
      const d = await api.upload('/api/comparer', fd)
      setVerif({ etat: 'fait', noms, ...d })
    } catch (e) { setVerif({ etat: 'fait', noms, erreur: e.message }) }
  }
  const basculer = (n) => setScan({
    ...scan, choisis: choisis.includes(n) ? choisis.filter((x) => x !== n) : [...choisis, n].sort((a, b) => a - b),
  })

  // aperçu : la vidéo choisie est lisible tout de suite, avant l'analyse
  const urls = useRef(new Set())
  const oublier = (u) => { if (u) { URL.revokeObjectURL(u); urls.current.delete(u) } }
  const choisir = (i, f) => {
    oublier(lignes[i].url)
    const u = f ? URL.createObjectURL(f) : null
    if (u) urls.current.add(u)
    const suite = lignes.map((l, j) => (j === i ? { ...l, fichier: f || null, url: u } : l))
    setLignes(suite)
    // tout part tout seul : pas besoin de savoir qu'un bouton existe
    setScan(null); setVerif(null)
    // repérage automatique de la seule vidéo envoyée ; la vérification « même série »,
    // elle, reste un geste volontaire (bouton) : elle balaie deux vidéos et n'est pas
    // nécessaire pour envoyer une analyse.
    if (f && suite.length === 1) reperer(i, f)
  }
  const retirer = (i) => { oublier(lignes[i].url); setLignes(lignes.filter((_, j) => j !== i)) }
  useEffect(() => { const s = urls.current; return () => s.forEach((u) => URL.revokeObjectURL(u)) }, [])

  async function envoyer(comparaison = false) {
    onErreur(null); setEnvoi(true)
    const fd = new FormData()
    fd.append('nom', nom); fd.append('garder_temps', garder ? '1' : '0'); fd.append('taille_cm', taille)
    if (comparaison) fd.append('mode', 'comparaison')
    if (servicesChoisis.length && prets.length === 1) {
      // une seule vidéo envoyée, une entrée par service choisi
      fd.append('videos', prets[0].fichier)
      servicesChoisis.forEach((s) => {
        fd.append('labels', 'auto'); fd.append('crops', prets[0].crop)
        fd.append('debuts', s.debut); fd.append('fins', s.fin)
      })
    } else {
      prets.forEach((l) => {
        fd.append('videos', l.fichier); fd.append('labels', l.label); fd.append('crops', l.crop)
        fd.append('debuts', l.debut ?? ''); fd.append('fins', l.fin ?? '')
      })
    }
    try {
      const d = await api.upload('/api/sessions', fd)
      onLancee(d.id)
    } catch (e) {
      // Les erreurs de quota/billing sont affichées telles quelles ; on rafraîchit
      // l'abonnement pour que la jauge reflète immédiatement la réalité du serveur.
      if (e instanceof ApiError && ['QUOTA_EXCEEDED', 'ABONNEMENT_EXPIRE'].includes(e.code)) {
        api.get('/api/abonnement').then((d) => onAbonnement?.(d.abonnement)).catch(() => null)
      }
      onErreur(messageErreur(e)); setEnvoi(false)
    }
  }

  return (
    <>
      <div className="hero">
        <img src="/spovio-lockup.png" alt="Spovio" />
        <div className="hero-txt">
          <h1>Du service filmé aux huit étapes, chiffrées.</h1>
          <p>Envoie une ou deux vues du même service. Spovio suit la posture image par image,
            découpe les huit étapes et compare chaque angle aux repères de l’entraîneur.</p>
        </div>
      </div>

      <section className="bloc">
        <div className="bloc-tete">
          <h2>Nouvelle analyse</h2>
          <p>Compte deux à cinq minutes par vue.</p>
          {abonnement && <p className="note">
            {estCoach ? 'Analyses de ton organisation' : 'Tes analyses'} ce mois :
            {' '}<b>{abonnement.usage.analyses}/{abonnement.quota.analyses}</b>
            {abonnement.restant === 0 && <span className="alerte-txt"> · quota atteint</span>}
          </p>}
        </div>
        <div className="panneau">
          <div className="champs">
            <label className="champ"><span>Joueur ou séance</span>
              <input type="text" value={nom} placeholder="Mahmoud — service 1" onChange={(e) => setNom(e.target.value)} />
            </label>
            <label className="champ"><span>Taille du joueur, en cm</span>
              <input type="number" min="120" max="230" value={taille} placeholder="178" onChange={(e) => setTaille(e.target.value)} />
            </label>
          </div>

          <div className="vues">
            {lignes.map((l, i) => (
              <div className="vue-ligne" key={i}>
                <div className="vue-haut">
                  <input type="file" accept="video/*" onChange={(e) => choisir(i, e.target.files[0])} />
                  <select value={l.label} aria-label="Position de la caméra" onChange={(e) => maj(i, { label: e.target.value })}>
                    <option value="auto">Caméra détectée</option>
                    {LABELS.map((x) => <option key={x}>{x}</option>)}
                  </select>
                  <select value={l.crop} aria-label="Découpe de l’image" onChange={(e) => maj(i, { crop: e.target.value })}>
                    <option value="auto">Découpe automatique</option>
                    <option value="gauche">Moitié gauche</option>
                    <option value="droite">Moitié droite</option>
                    <option value="entiere">Image entière</option>
                  </select>
                  {lignes.length > 1 && <><span className="espace" />
                    <button className="nu" onClick={() => retirer(i)}>Enlever</button></>}
                </div>
                {l.url && (
                  <figure className="apercu">
                    <Video src={l.url} controls playsInline
                      innerRef={(el) => { videos.current[i] = el }}
                      onLoadedMetadata={(ev) => maj(i, { duree: ev.currentTarget.duration })} />
                    <div className="coupe">
                      <figcaption><b>{l.fichier.name}</b>{(l.fichier.size / 1048576).toFixed(1)} Mo
                        {l.duree ? `, ${l.duree.toFixed(1)} s` : ''}.</figcaption>
                      <p className="note">Mets la lecture sur l’image voulue, puis prends-la comme début ou comme fin.
                        Laisse vide pour garder jusqu’au bord.</p>
                      <div className="coupe-ligne">
                        <button className="sec petit" onClick={() => prendre(i, 'debut')}>Début ici</button>
                        <input type="number" min="0" step="0.1" aria-label="Début, en secondes"
                          value={l.debut ?? ''} placeholder="0"
                          onChange={(ev) => maj(i, { debut: ev.target.value })} />
                        <span className="unite">s</span>
                      </div>
                      <div className="coupe-ligne">
                        <button className="sec petit" onClick={() => prendre(i, 'fin')}>Fin ici</button>
                        <input type="number" min="0" step="0.1" aria-label="Fin, en secondes"
                          value={l.fin ?? ''} placeholder={l.duree ? l.duree.toFixed(1) : 'fin'}
                          onChange={(ev) => maj(i, { fin: ev.target.value })} />
                        <span className="unite">s</span>
                      </div>
                      <div className="coupe-ligne">
                        <button className="nu petit" onClick={() => revoir(i)}>Revoir la partie gardée</button>
                        {(l.debut || l.fin) && <button className="nu petit" onClick={() => maj(i, { debut: '', fin: '' })}>Tout garder</button>}
                      </div>
                      {l.debut || l.fin
                        ? (+l.debut && +l.fin && +l.fin - +l.debut < 0.5
                          ? <p className="note alerte-txt">La fin doit tomber au moins une demi-seconde après le début.</p>
                          : <p className="note"><b>{garde(l) ? `${garde(l).toFixed(1)} s gardées` : 'Coupe prise en compte'}</b>,
                            de {(+l.debut || 0).toFixed(1)} s à {l.fin ? (+l.fin).toFixed(1) : (l.duree || 0).toFixed(1)} s.
                            La coupe automatique ne s’applique pas à cette vue.</p>)
                        : <p className="note">Vidéo entière pour le moment.</p>}

                      {lignes.length === 1 && <div className="services">
                        <button className="sec petit" disabled={scan?.etat === 'cours'} onClick={() => reperer(i)}>
                          {scan?.etat === 'cours' ? 'Repérage…' : scan?.etat === 'fait' ? 'Repérer à nouveau' : 'Repérer les services'}
                        </button>
                        {scan?.etat === 'cours' && <p className="note">Recherche des services dans la vidéo, une dizaine de secondes.</p>}
                        {scan?.erreur && <p className="note alerte-txt">{scan.erreur}</p>}
                        {scan?.etat === 'fait' && !scan.erreur && (scan.services.length
                          ? <>
                            <p className="note"><b>{scan.services.length} service{scan.services.length > 1 ? 's' : ''} repéré{scan.services.length > 1 ? 's' : ''}</b>
                              {' '}sur {scan.duree} s. Chaque service coché sera analysé à part.</p>
                            <ul className="liste-services">
                              {scan.services.map((s) => (
                                <li key={s.numero}>
                                  <label>
                                    <input type="checkbox" checked={choisis.includes(s.numero)} onChange={() => basculer(s.numero)} />
                                    {s.vignette && <img className="vignette-service" src={s.vignette}
                                      alt={`Image repérée du service ${s.numero}`} />}
                                    <span>Service {s.numero}
                                      <span className="note"> de {s.debut} à {s.fin} s</span></span>
                                  </label>
                                  <button className="nu petit" onClick={() => jouerPlage(i, s.debut, s.fin)}>Voir</button>
                                </li>
                              ))}
                            </ul>
                            <p className="note">Chaque vignette montre l’instant repéré : si le joueur n’y a pas
                              le bras tendu vers la balle, décoche ce service.</p>
                          </>
                          : <p className="note alerte-txt">Aucun service repéré dans cette vidéo. L’analyse est
                            bloquée : les huit étapes se détectent sur un service, pas sur une vidéo où le joueur
                            attend. Indique le début et la fin à la main si tu sais qu’il y en a un, ou filme le
                            joueur de plus près.</p>)}
                      </div>}
                    </div>
                  </figure>
                )}
              </div>
            ))}
          </div>

          {prets.length === 2 && (
            <div className="verif">
              <button className="sec petit" disabled={verif?.etat === 'cours'} onClick={verifier}>
                {verif?.etat === 'cours' ? 'Vérification…' : 'Vérifier que c’est la même série'}
              </button>
              {verif?.etat === 'cours' && <p className="note">Les deux vidéos sont balayées, une vingtaine de secondes.</p>}
              {verif?.erreur && <p className="note alerte-txt">{verif.erreur}</p>}
              {verif?.etat === 'fait' && !verif.erreur && (() => {
                // Le nom de fichier est le signal FIABLE d'identité : deux vues envoyées
                // ensemble ne diffèrent que par « vue1 / vue2 ». La chronologie ne fait que
                // corroborer — sur un seul service elle ne peut rien prouver, mais ça
                // n'infirme pas les noms. On n'affiche un doute que si les noms ne concordent
                // pas, ou si le son prouve activement que ce n'est pas le même moment.
                const concord = verif.noms?.meme
                const alignes = verif.instants_a?.length === 1 && verif.instants_b?.length === 1
                  && Math.abs((verif.instants_a[0] || 0) - (verif.instants_b[0] || 0)) < 0.6
                const memeSerie = verif.verdict === 'meme'
                  || (concord && verif.verdict !== 'different' && verif.verdict !== 'noms_differents')
                const tete = verif.verdict === 'noms_differents' ? 'Deux joueurs différents : analyse bloquée.'
                  : memeSerie ? 'Même série, filmée de deux endroits — les deux vues se complètent.'
                  : { different: 'Ce ne sont pas deux vues de la même série.',
                      doute: 'Impossible de trancher automatiquement.',
                      indecidable: 'Vérification impossible.' }[verif.verdict]
                return (
                  <p className={`note verdict ${memeSerie ? 'meme' : verif.verdict}`}>
                    <b>{tete}</b>{' '}
                    {verif.verdict === 'noms_differents'
                      ? <>les fichiers portent deux noms différents, « {verif.noms.a} » et
                        « {verif.noms.b} ». Deux vues doivent montrer le même joueur au même moment.
                        Si tu veux les mettre en regard, lance une comparaison.</>
                      : <>
                        {concord ? `Les noms de fichiers concordent (« ${verif.noms.a} ») : c’est le signal fiable d’identité. ` : ''}
                        {memeSerie && alignes
                          ? `Les deux caméras voient le service au même instant (${verif.instants_a.join(', ')} s et ${verif.instants_b.join(', ')} s), ce qui le confirme.`
                          : <>{verif.raison}.{verif.instants_a
                            ? ` Service repéré à ${verif.instants_a.join(', ') || '—'} s d’un côté, `
                              + `${verif.instants_b.join(', ') || '—'} s de l’autre.` : ''}</>}
                        {verif.verdict === 'meme' && verif.decalage_s
                          ? ` La deuxième caméra est décalée de ${verif.decalage_s} s.` : ''}
                      </>}
                  </p>
                )
              })()}
              {verif?.verdict === 'noms_differents' && (
                <button disabled={!tailleOk || envoi} onClick={() => envoyer(true)}>
                  {envoi ? 'Envoi…' : `Comparer ${verif.noms.a} et ${verif.noms.b}`}
                </button>
              )}
            </div>
          )}

          <div className="actions">
            <button disabled={!prets.length || !tailleOk || !coupeOk || envoi || scan?.etat === 'cours'
              || verif?.verdict === 'noms_differents'
              || (prets.length === 1 && sansService(scan, lignes[0]))} onClick={() => envoyer(false)}>
              {envoi ? 'Envoi…'
                : prets.length === 1 && sansService(scan, lignes[0]) ? 'Aucun service à analyser'
                  : scan?.etat === 'cours' ? 'Repérage des services…'
                  : servicesChoisis.length > 1 && prets.length === 1 ? `Analyser les ${servicesChoisis.length} services`
                    : prets.length > 1 ? `Analyser les ${prets.length} vues` : 'Analyser le service'}
            </button>
            <button className="sec" onClick={() => setLignes([...lignes, { fichier: null, label: 'auto', crop: 'auto' }])}>
              Ajouter une vue
            </button>
            <label><input type="checkbox" checked={garder} onChange={(e) => setGarder(e.target.checked)} />
              Couper automatiquement avant et après le service</label>
          </div>
          {!tailleOk && <p className="note">La taille du joueur calibre les mesures en mètres : indique-la entre 120 et 230 cm pour lancer l’analyse.</p>}
        </div>
      </section>
    </>
  )
}

/* ---------------------------------------------------------------- progression */
function Progression({ seance, onRetour }) {
  return (
    <section className="bloc">
      <div className="bloc-tete">
        <h2>Analyse en cours</h2>
        <p>Tu peux quitter cette page, le calcul continue sur le serveur.</p>
      </div>
      <div className="panneau" role="status" aria-live="polite">
        {!seance && <p className="note">Envoi des vidéos au serveur…</p>}
        {seance && seance.videos.map((v) => (
          <div key={v.id} className="tache">
            <div className="tache-tete">
              <b>{v.label}</b>
              <span>{v.fichier}</span>
              <span className="espace" />
              {v.etat === 'erreur' ? <span className="alerte-txt">{v.erreur}</span> : <span>{v.etape}</span>}
            </div>
            <div className="jauge"><div style={{ width: `${Math.round((v.progression || 0) * 100)}%` }} /></div>
          </div>
        ))}
        <div className="actions"><button className="sec" onClick={onRetour}>Revenir aux séances</button></div>
      </div>
    </section>
  )
}

/* ---------------------------------------------------------------- séances */
function Seances({ liste, onOuvrir, onSupprimer, onComparer }) {
  const [coches, setCoches] = useState([])
  const basculer = (id) => setCoches(coches.includes(id) ? coches.filter((x) => x !== id) : [...coches, id])
  const finies = liste.filter((s) => s.etat === 'terminé')
  return (
    <section className="bloc">
      <div className="bloc-tete">
        <h2>Séances</h2>
        <p>{liste.length ? `${liste.length} séance${liste.length > 1 ? 's' : ''} enregistrée${liste.length > 1 ? 's' : ''}` : 'Rien pour le moment'}</p>
        {finies.length > 1 && <><span className="espace" />
          {coches.length >= 2
            ? <>
              <button className="sec petit" onClick={() => onComparer(coches)}>
                Comparer les {coches.length} séances choisies
              </button>
              <button className="nu petit" onClick={() => setCoches([])}>Tout décocher</button>
            </>
            : <p className="note">{coches.length === 1
              ? 'Choisis au moins une deuxième séance à comparer.'
              : 'Marque deux séances ou plus « comparer » pour les mettre en regard.'}</p>}</>}
      </div>
      {!liste.length
        ? <p className="note">Envoie un premier service : la séance et ses mesures resteront ici, datées.</p>
        : <div className="seances">
          {liste.map((s) => (
            <article className={`seance${coches.includes(s.id) ? ' prise' : ''}`} key={s.id}>
              {s.thumb ? <img src={s.thumb} alt="" /> : <div className="vide">pas d’image</div>}
              <div className="seance-txt">
                <b>{s.nom}</b>
                <span className="quand">{dateFr(s.date)}</span>
                <span className="vues-liste">
                  {s.vues.map((v) => v.label).join(', ')}
                  {s.taille_cm ? ` — joueur ${s.taille_cm} cm` : ''}
                </span>
                <span><span className={`etat ${CLASSE_ETAT[s.etat] || ''}`}>{s.etat}</span></span>
                <div className="seance-boutons">
                  <button className="sec petit" onClick={() => onOuvrir(s.id)}>Ouvrir</button>
                  {s.etat === 'terminé' && (
                    <button className={`pastille-choix${coches.includes(s.id) ? ' prise' : ''}`}
                      aria-pressed={coches.includes(s.id)}
                      title="Choisis deux séances pour les comparer"
                      onClick={() => basculer(s.id)}>
                      {coches.includes(s.id) ? '✓ à comparer' : 'comparer'}
                    </button>
                  )}
                  <button className="nu petit" onClick={() => onSupprimer(s.id)}>Supprimer</button>
                </div>
              </div>
            </article>
          ))}
        </div>}
    </section>
  )
}

/* ---------------------------------------------------------------- résultat */
const COM = { correct: 'var(--ok)', surveiller: 'var(--veille)', erreur: 'var(--alerte)', na: 'var(--muet)' }
const TUILE = { ok: 'var(--ok)', attention: 'var(--veille)', erreur: 'var(--alerte)', neutre: 'var(--muet)' }

function Tuiles({ etape }) {
  return (
    <div className="tuiles">
      {etape.tuiles.map((t) => (
        <div key={t.cle} className="tuile" data-st={t.statut} data-fiable={t.fiable === false ? 'non' : 'oui'}
          style={{ '--s': TUILE[t.statut] }}
          title={t.fiable === false ? 'Bras mal suivi : cette valeur n’est pas fiable' : undefined}>
          <span className="tl">{t.label}
            {t.fiable === false ? <small>bras mal suivi</small> : t.ref && <small>repère {t.ref[0]} à {t.ref[1]}°</small>}</span>
          <span className="tv">{t.valeur}°</span>
        </div>
      ))}
    </div>
  )
}

/* mêmes angles, une colonne par service (ou par vue) : la comparaison est le but */
function Comparatif({ vues, k }) {
  // une ancienne analyse peut ne pas avoir les tuiles de cette étape : on l'affiche
  // comme « non disponible » plutôt que de faire planter tout l'écran.
  if (!vues.length) return null
  const lignes = vues[0]?.resultat?.etapes?.[k]?.tuiles
  if (!lignes) return <p className="note">Cette étape n’est pas disponible pour ces analyses.</p>
  return (
    <table className="comparatif">
      <thead>
        <tr><td /><th scope="col">repère</th>{vues.map((v) => <th key={v.cle || v.id} scope="col">{v.label}</th>)}</tr>
      </thead>
      <tbody>
        {lignes.map((t, i) => (
          <tr key={t.cle}>
            <th scope="row">{t.label}</th>
            <td className="ref">{t.ref ? `${t.ref[0]}–${t.ref[1]}°` : '—'}</td>
            {vues.map((v) => {
              const u = v.resultat?.etapes?.[k]?.tuiles?.[i] || { valeur: '—', statut: 'neutre' }
              return (
                <td key={v.cle || v.id} className="val" data-st={u.statut} data-fiable={u.fiable === false ? 'non' : 'oui'}
                  style={{ '--s': TUILE[u.statut] }}
                  title={u.fiable === false ? 'Bras mal suivi : cette valeur n’est pas fiable' : undefined}>{u.valeur}°</td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Commentaires({ etape }) {
  return (
    <ul className="coms">
      {etape.commentaires.map((c, i) => (
        <li key={i} data-st={c.statut} style={{ '--s': COM[c.statut] }}>
          <i />
          <div><b>{c.titre}</b><br /><small>{c.detail}</small></div>
        </li>
      ))}
    </ul>
  )
}

function EtapesNav({ etapes, actif, onChoisir, titre }) {
  return (
    <nav className="etapes-nav" aria-label={titre}>
      {etapes.map((et, k) => (
        <button key={k} className={k === actif ? 'actif' : ''} style={{ '--c': COULEURS[k] }} onClick={() => onChoisir(k)}>
          <span className="n">{k + 1}</span>
          <span className="nom">{et.nom}</span>
        </button>
      ))}
    </nav>
  )
}

/* ---------------------------------------------------------------- comparaison de séances */
function Comparaison({ seances, entrees }) {
  const cols = entrees.map((v) => ({ ...v, label: v.titre, cle: `${v.sid}-${v.id}` }))
  const etapes = cols[0]?.resultat?.etapes || []
  const nb = (x, u = '', d = 0) => (typeof x === 'number' && Number.isFinite(x) ? `${x.toFixed(d)}${u}` : '—')
  const tps = (v, k) => v.resultat?.etapes?.[k]?.temps
  const ang = (v, k, cle) => {
    const a = v.resultat?.etapes?.[k]?.angles?.[cle]
    return typeof a === 'number' && Number.isFinite(a) ? `${a}°` : '—'
  }
  const douteux = (v) => (v.resultat?.diagnostic?.angles_douteux || []).length > 0
  const large = cols.length > 3            // au-delà, une étape par ligne pour respirer

  return (
    <>
      <div className="seance-tete">
        <h1>Comparaison</h1>
        <dl className="meta">
          {seances.map((s) => (
            <div key={s.id}><dt>{s.nom}</dt>
              <dd>{dateFr(s.date)}{s.taille_cm ? ` · ${s.taille_cm} cm` : ''}</dd></div>
          ))}
          <div><dt>Mis en regard</dt><dd>{cols.length} analyses</dd></div>
        </dl>
      </div>

      <section className="bloc">
        <div className="bloc-tete">
          <h2>Les chiffres côte à côte</h2>
          <p>Une colonne par analyse{cols.length > 4 ? ', faites défiler vers la droite' : ''}.
            Un tiret signale une mesure que la vidéo ne permet pas.</p>
        </div>
        <div className="defilable">
        <table className="comparatif fige">
          <colgroup><col style={{ width: '190px' }} />{cols.map((v) => <col key={v.cle} />)}</colgroup>
          <thead>
            <tr><td />{cols.map((v) => <th key={v.cle} scope="col">{v.label}</th>)}</tr>
          </thead>
          <tbody>
            {[
              ['Hauteur du contact', (v) => (douteux(v) ? '—' : nb(v.resultat?.mesures?.contact_m, ' m', 2))],
              ['Contact / taille', (v) => (douteux(v) ? '—' : nb(v.resultat?.mesures?.contact_x_taille, ' ×', 2))],
              ['Décollage au contact', (v) => nb(v.resultat?.mesures?.saut_cm, ' cm')],
              ['Jambe arrière relevée', (v) => nb(v.resultat?.mesures?.arabesque_cm, ' cm')],
              ['Genou côté raquette, chargement', (v) => ang(v, 2, 'genou_raq')],
              ['Genou côté opposé, chargement', (v) => ang(v, 2, 'genou_opp')],
              ['Tronc à l’armé', (v) => ang(v, 3, 'tronc')],
              ['Lâcher → contact', (v) => {
                const a = tps(v, 1), b = tps(v, 5)
                return typeof a === 'number' && typeof b === 'number' ? nb(b - a, ' s', 2) : '—'
              }],
              ['Joueur dans l’image', (v) => nb((v.resultat?.diagnostic?.part_hauteur || 0) * 100, ' %')],
              ['Bras frappeur instable', (v) => nb((v.resultat?.diagnostic?.bras_instable || 0) * 100, ' %')],
            ].map(([titre, f]) => (
              <tr key={titre}>
                <th scope="row">{titre}</th>
                {cols.map((v) => <td key={v.cle} className="val">{f(v)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>

      <section className="bloc">
        <div className="bloc-tete">
          <h2>Les huit étapes</h2>
          <p>Même étape pour chaque analyse, avec les angles mesurés.</p>
        </div>
        {/* minmax(0, 1fr) et non 1fr : sinon la piste refuse de descendre sous la largeur
            minimale de son contenu et c'est la page entière qui déborde */}
        <div className={`grille-etapes${large ? '' : ' compare'}`}
          style={large ? { gridTemplateColumns: 'minmax(0, 1fr)' } : undefined}>
          {etapes.map((et, k) => (
            <article className="etape-carte" key={k}>
              <div className="etape-tete">
                <span className="pastille" style={{ background: COULEURS[k] }}>{k + 1}</span>
                <b>{et.nom}</b>
              </div>
              <div className="defilable">
                <div className="imgs" style={large ? { minWidth: `${cols.length * 128}px` } : undefined}>
                  {cols.map((v) => (
                    <figure key={v.cle}>
                      <img src={`/files/${v.sid}/${v.id}/etape_${k + 1}.jpg`} alt="" />
                      <figcaption>{v.label}<br />{nb(tps(v, k), '', 2)} s</figcaption>
                    </figure>
                  ))}
                </div>
              </div>
              <div className="defilable"><Comparatif vues={cols} k={k} /></div>
            </article>
          ))}
        </div>
      </section>

      <section className="bloc">
        <div className="bloc-tete"><h2>Vidéos</h2></div>
        <div className="grille-videos">
          {cols.map((v) => (
            <figure key={v.cle}>
              <Video controls playsInline preload="metadata"
                src={`/files/${v.sid}/${v.id}/${v.resultat?.video_pauses?.fichier || 'service_annote.mp4'}`} />
              <figcaption><b>{v.label}</b>
                <a href={`/api/sessions/${v.sid}/${v.id}/bilan.pdf`}>Bilan PDF</a></figcaption>
            </figure>
          ))}
        </div>
      </section>
    </>
  )
}

function Resultat({ seance, onRafraichir }) {
  const vues = seance.videos.filter((v) => v.etat === 'terminé')
  const [iv, setIv] = useState(0)
  const [actif, setActif] = useState(0)          // étape affichée sous la vidéo (0..7)
  const [pause, setPause] = useState(3)
  const [vitesse, setVitesse] = useState(0.25)
  const [guidee, setGuidee] = useState(false)
  const videoRef = useRef(null)
  const pausesRef = useRef(null)
  const stop = useRef(false)
  useEffect(() => { stopper(); setActif(0) }, [iv]) // eslint-disable-line

  // une séance peut n'avoir aucune entrée terminée (toutes en erreur, entrée retirée) :
  // sans ce garde-fou, `vues[-1]` valait undefined et l'écran entier plantait.
  if (!vues.length) {
    return (
      <section className="bloc">
        <div className="bloc-tete"><h2>Aucune analyse terminée</h2></div>
        <p className="note">Cette séance n’a aucune vue analysée avec succès. Ouvre-la depuis la liste
          pour voir le motif, puis relance l’analyse.</p>
      </section>
    )
  }

  const vue = vues[Math.min(iv, vues.length - 1)]; const etapes = vue.resultat?.etapes || []
  if (!etapes.length) {
    return (
      <section className="bloc">
        <div className="bloc-tete"><h2>Résultat incomplet</h2></div>
        <p className="note">Le résultat de cette vue est illisible ou incomplet. Relance son analyse.</p>
      </section>
    )
  }
  const vp = vue.resultat.video_pauses          // vidéo où l'arrêt de 3 s est dans le fichier
  const mes = vue.resultat.mesures
  const url = (nom) => `/files/${seance.id}/${vue.id}/${nom}`
  // une séance regroupe soit plusieurs caméras d'un même service, soit plusieurs services
  const mot = seance.mode === 'services'
    ? { un: 'Service', pl: 'Services', chaque: 'chaque service', source: 'du service choisi' }
    : seance.mode === 'comparaison'
      ? { un: 'Joueur', pl: 'Joueurs', chaque: 'chaque joueur', source: 'du joueur choisi' }
      : { un: 'Vue', pl: 'Vues', chaque: 'chaque vue', source: 'de la vue choisie' }

  // l'étape active suit la lecture normale
  const surTemps = () => {
    const v = videoRef.current; if (!v) return
    let k = 0; etapes.forEach((e, i) => { if (v.currentTime >= e.temps - 0.001) k = i }); setActif(k)
  }

  function stopper() {
    stop.current = true; setGuidee(false)
    const v = videoRef.current; if (v) { v.pause(); v.playbackRate = 1 }
  }

  // pause (N s) sur l'image de l'étape, puis ralenti jusqu'à la fin de l'étape
  async function jouerEtape(k) {
    const v = videoRef.current; if (!v) return
    const e = etapes[k]; setActif(k)
    v.pause(); v.currentTime = e.temps
    await sleep(pause * 1000); if (stop.current) return
    if (e.fin - e.temps < 0.02) return
    v.playbackRate = vitesse; await v.play()
    while (!stop.current && v.currentTime < e.fin - 0.02 && !v.ended) await sleep(30)
    v.pause(); v.playbackRate = 1
  }
  async function retirerEntree() {
    const quoi = seance.mode === 'services' ? 'ce service' : 'cette vue'
    if (!window.confirm(`Retirer ${vue.label} de la séance ? Ses images et ses vidéos seront supprimées, `
      + `et les mesures de ${quoi} ne compteront plus.`)) return
    try {
      await api.delete(`/api/sessions/${seance.id}/${vue.id}`)
      stopper(); setIv(0); setActif(0)
      onRafraichir()
    } catch (e) { window.alert(messageErreur(e)) }
  }
  async function etapeSeule(k) { stop.current = false; setGuidee(false); await jouerEtape(k) }
  async function lectureGuidee() {
    stop.current = false; setGuidee(true)
    for (let k = 0; k < 8 && !stop.current; k++) await jouerEtape(k)
    setGuidee(false)
  }
  const e = etapes[actif]

  return (
    <>
      <div className="seance-tete">
        <h1>{seance.nom}</h1>
        <dl className="meta">
          <div><dt>Service filmé le</dt><dd>{dateFr(seance.date)}</dd></div>
          {seance.taille_cm && <div><dt>Taille du joueur</dt><dd>{seance.taille_cm} cm</dd></div>}
          <div><dt>Main frappeuse</dt><dd>{vue.resultat.main}</dd></div>
          <div><dt>{mot.pl} analysés</dt><dd>{vues.map((v) => v.label).join(', ')}</dd></div>
          <div><dt>Posture retrouvée</dt><dd>{Math.round((vue.resultat.pose_detectee || 0) * 100)} %</dd></div>
        </dl>
        {mes && mes.contact_m !== undefined && (() => {
          const douteux = mes.fiable_poignet === false
          const barre = douteux ? 'non' : 'oui'
          const Case = ({ titre, valeur, unite, poignet }) => (
            <div data-poignet={poignet ? 'oui' : undefined}
              title={poignet && douteux ? 'Mesure issue du poignet frappeur, mal suivi sur cette vidéo' : undefined}>
              <dt>{titre}</dt>
              <dd>{valeur}<small>{unite}</small></dd>
              {poignet && douteux && <span className="pourquoi">à écarter : poignet mal suivi</span>}
            </div>
          )
          return (
            <dl className="synthese" data-fiable={barre}>
              <Case titre="Hauteur du contact" valeur={mes.contact_m.toFixed(2)} unite="m" poignet />
              <Case titre="Contact rapporté à la taille" valeur={mes.contact_x_taille} unite="×" poignet />
              <Case titre="Décollage au contact" valeur={mes.saut_cm} unite="cm" />
              <Case titre="Pointe de vitesse du poignet" valeur={mes.vitesse_poignet_max_ms} unite="m/s" poignet />
            </dl>
          )
        })()}
        {mes && mes.fiable_poignet === false && (
          <p className="note">Les valeurs barrées sont calculées à partir du poignet frappeur, que le modèle
            de pose n’a pas suivi correctement sur cette vidéo : elles sont affichées pour information, mais
            ne les utilise pas. Le décollage, lui, est mesuré aux pieds et reste exploitable.</p>
        )}
      </div>

      {vues.some((v) => v.resultat.diagnostic?.alerte) && (
        <div className="avertissement">
          <b>Mesures à prendre avec prudence</b>
          <ul>
            {vues.filter((v) => v.resultat.diagnostic?.alerte).map((v) => (
              <li key={v.id}>{vues.length > 1 && <b>{v.label} — </b>}{v.resultat.diagnostic.alerte}</li>
            ))}
          </ul>
        </div>
      )}

      {vues.length > 1 && (
        <div className="bloc">
          <div className="bloc-tete"><h2>{mot.un}</h2>
            <p>Les mesures affichées viennent {mot.source}. Les tableaux, eux, comparent {mot.chaque}.</p></div>
          <div className="onglets">
            {vues.map((v, i) => <button key={v.id} className={i === iv ? '' : 'sec'} onClick={() => setIv(i)}>{v.label}</button>)}
            <span className="espace" />
            <button className="nu petit" onClick={retirerEntree}>
              Retirer {vue.label}
            </button>
          </div>
          {seance.mode === 'services' && (
            <p className="note">Le repérage compte parfois un geste à vide comme un service :
              retire-le, les suivants sont renumérotés.</p>
          )}
        </div>
      )}

      {/* 1. les 8 étapes */}
      <section className="bloc">
        <div className="bloc-tete">
          <h2>Les huit étapes</h2>
          <p>Même étape sur {mot.chaque}, avec les angles mesurés.</p>
        </div>
        <div className={`grille-etapes${vues.length > 1 ? ' compare' : ''}`}>
          {etapes.map((et, k) => (
            <article className="etape-carte" key={k}>
              <div className="etape-tete">
                <span className="pastille" style={{ background: COULEURS[k] }}>{k + 1}</span>
                <b>{et.nom}</b>
                {vues.length === 1 && <span className="t">{et.temps.toFixed(2)} s</span>}
              </div>
              <div className="imgs">
                {vues.map((v) => (
                  <figure key={v.id}>
                    <img src={`/files/${seance.id}/${v.id}/etape_${k + 1}.jpg`} alt="" />
                    <figcaption>{v.label}
                      {vues.length > 1 && <><br />{v.resultat.etapes[k].temps.toFixed(2)} s</>}</figcaption>
                  </figure>
                ))}
              </div>
              {vues.length > 1
                ? <Comparatif vues={vues} k={k} />
                : <Tuiles etape={vues[0].resultat.etapes[k]} />}
            </article>
          ))}
        </div>
      </section>

      {/* 2. lecteur piloté */}
      <section className="bloc">
        <div className="bloc-tete">
          <h2>Vidéo annotée</h2>
          <p>Choisis une étape : arrêt de {pause} s sur l’image, puis ralenti ×{vitesse} jusqu’à la suivante.</p>
        </div>
        <div className="lecteur">
          <Video innerRef={videoRef} key={vue.id} controls playsInline src={url('service_annote.mp4')} onTimeUpdate={surTemps} />
        </div>
        <EtapesNav etapes={etapes} actif={actif} onChoisir={etapeSeule} titre="Aller à une étape" />
        <div className="reglages">
          <button onClick={guidee ? stopper : lectureGuidee}>{guidee ? 'Arrêter' : 'Lire les huit étapes'}</button>
          <label>Arrêt
            <input type="number" min="0" max="30" value={pause} onChange={(ev) => setPause(+ev.target.value)} /> s</label>
          <label>Ralenti
            <select value={vitesse} onChange={(ev) => setVitesse(+ev.target.value)}>
              <option value={0.1}>×0,1</option><option value={0.25}>×0,25</option><option value={0.5}>×0,5</option><option value={1}>×1</option>
            </select></label>
        </div>

        <div className="detail" style={{ '--c': COULEURS[actif] }}>
          <div className="detail-tete">
            <h3>{actif + 1}. {e.nom}</h3>
            <span>{e.nom_en}, de {e.temps.toFixed(2)} s à {e.fin.toFixed(2)} s</span>
          </div>
          {e.mesures && e.mesures.hauteur_poignet_m !== undefined && (
            <p className="mesure-ligne">Poignet à <b>{e.mesures.hauteur_poignet_m.toFixed(2)} m</b> du sol,
              vitesse <b>{e.mesures.vitesse_poignet_ms} m/s</b>
              {e.mesures.contact_x_taille && <>, contact à <b>{e.mesures.contact_x_taille} ×</b> la taille du joueur</>}.</p>
          )}
          <div className="deux">
            <div><h4>Ce qui est vu</h4><Commentaires etape={e} /></div>
            <div><h4>Angles mesurés</h4><Tuiles etape={e} /></div>
          </div>
        </div>
      </section>

      {/* 3. vidéo dont les arrêts sont enregistrés dans le fichier */}
      <section className="bloc">
        <div className="bloc-tete">
          <h2>Vidéo des étapes</h2>
          <p>{vp
            ? `Arrêt de ${vp.pause_s} s sur chaque étape, enregistré dans le fichier : l’arrêt reste là même hors de Spovio.`
            : 'Séance analysée avant l’ajout des arrêts.'}</p>
        </div>
        {!vp
          ? <p className="note">Relance l’analyse de cette vidéo pour obtenir le fichier avec les arrêts.</p>
          : vues.length > 1
            ? <>
              {/* une vidéo par service : elles se lisent seules, chacune avec ses arrêts */}
              <div className="grille-videos">
                {vues.map((v) => {
                  const p = v.resultat.video_pauses
                  const u = `/files/${seance.id}/${v.id}/${p ? p.fichier : 'service_annote.mp4'}`
                  return (
                    <figure key={v.id}>
                      <Video controls playsInline preload="metadata" src={u} />
                      <figcaption>
                        <b>{v.label}</b>
                        <span>contact à {v.resultat.etapes[5].temps.toFixed(2)} s
                          {v.resultat.mesures?.contact_m !== undefined && <> · {v.resultat.mesures.contact_m.toFixed(2)} m</>}</span>
                        <a href={`${u}?dl=1`}>Télécharger</a>
                      </figcaption>
                    </figure>
                  )
                })}
              </div>
              <p className="note">Chaque vidéo se fige {vp.pause_s} s sur ses huit étapes, numéro et nom affichés.
                Les arrêts sont dans les fichiers : ils restent là après téléchargement.</p>
            </>
            : <>
              <div className="lecteur">
                <Video innerRef={pausesRef} key={`p${vue.id}`} controls playsInline src={url(vp.fichier)} />
              </div>
              <EtapesNav etapes={etapes} actif={-1} titre="Aller à l’arrêt d’une étape"
                onChoisir={(k) => { const v = pausesRef.current; if (v) { v.currentTime = vp.temps[k]; v.play() } }} />
              <p className="note">Durée {vp.duree} s, dont {Math.round(vp.pause_s * 8)} s d’arrêts. Lecture simple :
                la vidéo se fige {vp.pause_s} s sur chaque étape, avec son numéro et son nom.</p>
            </>}
        <div className="liens">
          <a className="lien-btn" href={`/api/sessions/${seance.id}/${vue.id}/bilan.pdf`}>
            Bilan PDF — {vue.label}
          </a>
          {vp && <a className="lien-btn sec" href={`${url(vp.fichier)}?dl=1`}>Vidéo des étapes</a>}
          <a className="lien-btn sec" href={`${url('service_annote.mp4')}?dl=1`}>Vidéo annotée</a>
          <a className="lien-btn sec" href={`${url(vue.brute)}?dl=1`}>Vidéo d’origine</a>
          <a className="lien-btn sec" href={`${url('courbes.png')}?dl=1`}>Courbes</a>
        </div>
      </section>

      {/* 4. vidéo envoyée */}
      <section className="bloc">
        <div className="bloc-tete">
          <h2>Vidéo d’origine</h2>
          <p>{vue.fichier}</p>
        </div>
        <div className="lecteur">
          <Video key={`b${vue.id}`} controls playsInline preload="metadata" src={url(vue.brute)} />
        </div>
      </section>

      {/* 5. courbes */}
      <section className="bloc">
        <div className="bloc-tete">
          <h2>Courbes</h2>
          <p>Hauteur du poignet, angles genou et coude, vitesses angulaires — {vue.label}.</p>
        </div>
        <img src={url('courbes.png')} alt="Hauteur du poignet, angles et vitesses angulaires au cours du service"
          style={{ width: '100%', borderRadius: 'var(--r)', border: '1px solid var(--trait)' }} />
      </section>

      {/* 6. précisions */}
      <section className="bloc">
        <div className="bloc-tete"><h2>Ce que valent ces chiffres</h2></div>
        <p className="note">
          L’échelle vient de la taille du joueur et suppose la caméra perpendiculaire au joueur : une caméra de biais
          raccourcit les distances. À 30 images par seconde, la pointe de vitesse est sous-estimée. Les repères d’angles
          sont indicatifs, à valider avec l’entraîneur.
        </p>
        <p className="note" style={{ marginTop: 10 }}>
          Vue {vue.resultat.nettoyage?.vue || '—'}, posture retrouvée sur {Math.round((vue.resultat.pose_detectee || 0) * 100)} % des images.
          Recadrage {vue.resultat.nettoyage?.bandes_noires || '—'}, {vue.resultat.nettoyage?.temps || '—'}.
        </p>
        {vue.resultat.diagnostic && (
          <p className="note" style={{ marginTop: 10 }}>
            Qualité de la prise de vue : le joueur occupe {Math.round(vue.resultat.diagnostic.part_hauteur * 100)} % de
            la hauteur de l’image, la longueur de son bras frappeur varie de {Math.round(vue.resultat.diagnostic.bras_instable * 100)} %
            d’une image à l’autre (un bras bien suivi reste sous 20 %), et le modèle annonce une visibilité
            de {vue.resultat.diagnostic.visibilite}. Modèle de pose : {vue.resultat.calcul?.modele || 'full'}.
          </p>
        )}
      </section>
    </>
  )
}
