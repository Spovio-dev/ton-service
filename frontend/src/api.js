/** Client API central : une seule gestion du format d'erreur {ok, code, message, erreur}. */

export class ApiError extends Error {
  constructor(message, code, statut, details) {
    super(message)
    this.name = 'ApiError'
    this.code = code || 'ERREUR'
    this.statut = statut
    this.details = details
  }
}

async function lireReponse(r) {
  const type = r.headers?.get?.('content-type') || ''
  if (!type.includes('application/json')) return null
  return r.json().catch(() => null)
}

async function requete(chemin, { corps, ...options } = {}) {
  const init = { credentials: 'same-origin', ...options }
  if (corps !== undefined) {
    if (corps instanceof FormData) {
      init.body = corps
    } else {
      init.headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
      init.body = JSON.stringify(corps)
    }
  }
  let r
  try {
    r = await fetch(chemin, init)
  } catch {
    throw new ApiError('Le serveur ne répond pas. Lance « python app.py » dans le dossier backend.', 'SERVEUR_INDISPONIBLE', 0)
  }
  const donnees = await lireReponse(r)
  if (!r.ok) {
    const message = donnees?.message || donnees?.erreur || `Erreur ${r.status}`
    throw new ApiError(message, donnees?.code || 'ERREUR', r.status, donnees)
  }
  return donnees ?? { ok: true }
}

export const api = {
  get: (chemin) => requete(chemin),
  post: (chemin, corps) => requete(chemin, { method: 'POST', corps }),
  patch: (chemin, corps) => requete(chemin, { method: 'PATCH', corps }),
  put: (chemin, corps) => requete(chemin, { method: 'PUT', corps }),
  delete: (chemin) => requete(chemin, { method: 'DELETE' }),
  upload: (chemin, formData) => requete(chemin, { method: 'POST', corps: formData }),
}

/** Message prêt à afficher : le code reste visible pour le support. */
export function messageErreur(e) {
  if (!e) return ''
  if (e instanceof ApiError && e.code && e.code !== 'ERREUR') {
    return `${e.message} (code : ${e.code})`
  }
  return e.message || String(e)
}
