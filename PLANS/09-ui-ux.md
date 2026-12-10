# Phase 9 — UI/UX

## 9.1 Architecture frontend

- [ ] Découper `App.jsx` en `pages/`, `components/`, `api/`, `hooks/`
- [ ] React Router (URL partageables `/seances/123`, bouton retour, liens directs)
- [ ] TanStack Query (cache, rechargement, erreurs, chargement)
- [x] Client API central `frontend/src/api.js` (gestion du format d'erreur unique)
- [ ] Design system : tokens, bouton, champ, carte, tableau, modale, toast
- [ ] i18n FR / AR / EN + RTL

## 9.2 Onboarding et premier usage

- [ ] Parcours par rôle (athlète « analyser mon service », coach « ajouter un athlète », club « configurer mon club »)
- [ ] Écran vide utile (exemple de bilan, vidéo démo, checklist)
- [x] Guide de filmage avant upload (caméra, cadrage, lumière, 60 fps)
- [x] Comptes démo masqués en production (via `/api/features` → `demo_mode`)

## 9.3 Nouvelle analyse

- [ ] Assistant en étapes (vidéo → joueur → options → lancement)
- [x] Taille pré-remplie depuis le profil (`/api/profil/moi`)
- [ ] Sélection de l'athlète pour un coach
- [ ] Aperçu vidéo + découpe visuelle sur timeline
- [ ] Sélection du joueur par clic si plusieurs personnes
- [ ] Contrôle qualité avant analyse (vertical, sombre, court, bas FPS)
- [ ] Barre d'upload réelle + reprise + annulation

## 9.4 Progression

- [x] SSE existe
- [ ] Estimation temps restant
- [ ] Possibilité de quitter la page (notification à la fin)
- [ ] Libellés compréhensibles au lieu de termes techniques
- [ ] État d'échec avec « Réessayer » / « Contacter le support »

## 9.5 Résultat (le plus important)

- [ ] Résumé : 3 points forts, 3 points à travailler, fiabilité
- [ ] Mode simple (athlète) / mode expert (coach)
- [ ] Lecteur synchronisé avec les 8 étapes et les courbes
- [ ] Ralenti, image par image, comparaison côte à côte
- [ ] Verdicts lisibles sans couleur seule (icône + texte)
- [ ] Infobulle fiabilité A/B/C

## 9.6 Dashboards et espace coach

- [ ] CRUD depuis l'interface (API prête)
- [ ] Recherche, tri, filtres, pagination, actions groupées
- [ ] Fiche athlète (photo, profil, historique, progression, notes)
- [ ] Dashboard orienté décision (« 3 athlètes sans analyse depuis 30 jours »)
- [~] Écran facturation avec jauge de quota (`BandeauAbonnement` + jauge dans la barre) — factures à faire
- [x] Cloche de notifications (API + UI : clic = marquer comme lu, liste des 5 dernières)

## 9.7 États (4 par écran)

- [x] Chargement (squelettes sur les dashboards)
- [x] Vide (messages explicites)
- [~] Erreur (message + code via `messageErreur()` ; action de reprise à contextualiser)
- [x] Droit insuffisant / quota atteint (message + mise à niveau)
- [x] Confirmation avant suppression (fenêtre native, à remplacer par modale)

## 9.8 Mobile, accessibilité, identité

- [ ] Mobile first, boutons larges, upload caméra, PWA
- [ ] Navigation clavier, contrastes, libellés lecteur d'écran, alt des images
- [ ] Thème sombre + accent vert `#00e892`, Orbitron pour les titres
- [ ] Mode clair pour impression / plein soleil
- [x] White-label PDF (backend), UI à faire

## 9.9 Mesure UX

- [ ] Analytique produit (abandon upload / attente / lecture bilan)
- [ ] Tests avec 5–8 vrais coachs et joueurs
- [ ] Feedback intégré « ce bilan est-il utile ? »

## Priorité UI/UX

1. Guide de filmage + contrôle qualité → 2. Écran résultat → 3. Découpage + React Router →
4. Dashboards actionnables → 5. Mobile/i18n/accessibilité → 6. Facturation/white-label.
