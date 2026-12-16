# DVF France — version 2

Application Next.js / React / TypeScript pour rechercher et analyser les transactions immobilières autour d’une adresse et exporter les résultats dans Excel.

## Installation et mise à jour

1. Décompresser ce ZIP. Copier **le contenu** du dossier DVF-France-v2 à la racine du dépôt GitHub existant (remplacer les fichiers de même nom, conserver les autres fichiers propres au déploiement).
2. Sur un ordinateur avec Node.js 20.9+ : `npm ci`, puis `npm run dev`.
3. Ouvrir `http://localhost:3000`.
4. Pour la production : `npm run build` puis `npm start`.
5. Committer les changements (package.json, package-lock.json et src/ notamment) et redéployer si nécessaire.

Aucune clé API n’est requise. Le serveur doit pouvoir joindre data.gouv.fr, tabular-api.data.gouv.fr, geo.api.gouv.fr, data.geopf.fr et apicarto.ign.fr. Le fond cartographique OpenStreetMap est chargé dans le navigateur. Le cache local, configurable avec `DVF_CACHE_DIR`, est éphémère sur les plateformes serverless ; laisser assez de temps et de mémoire aux fonctions, surtout lors d’une première analyse multi-départements.

## Source DVF 2026

Depuis la livraison d’octobre 2026, l’ancien répertoire geo-dvf par département est archivé. Le connecteur récupère les identifiants de millésimes depuis le catalogue officiel :
https://www.data.gouv.fr/datasets/demandes-de-valeurs-foncieres-geolocalisees/

Il exporte un CSV départemental via l’API tabulaire, contrôle le nombre de lignes et met le fichier en cache par ID de ressource et département. Les identifiants connus d’octobre 2026 servent de secours si le catalogue est temporairement inaccessible. Le premier accès peut prendre plusieurs secondes. Une mise à jour du catalogue est détectée automatiquement, sous réserve de disponibilité des ressources dans l’API tabulaire. En cas d’échec, un avertissement explicite est affiché.

La publication au 16 décembre 2026 couvre les ventes jusqu'au **30 juin 2026** (2021 est aussi partielle : S2). Par défaut les dates couvrent 2024–S1 2026. Pour comparer des volumes homogènes, utiliser le comparatif S1 (janvier à juin dans la période sélectionnée).

## Fonctionnalités

- Seuils de prix et de surface personnalisables. Valeurs initiales héritées : 4 000–22 000 €/m².
- Trois modes : sections entières (rayon de détection), rayon strict, et intersection des deux.
- Détection géographique approximative des départements limitrophes (16 points d’échantillonnage), ajout manuel des codes. La recherche aux frontières doit être contrôlée.
- Regroupement des mutations toutes lignes chargées, détection des locaux mixtes, doublons probables et alertes de qualité. Les lignes sans identifiant de local restent ambiguës ; la DVF n’est pas un état exhaustif du détail des lots.
- Carte interactive : transactions par statut, rayon, contours IGN des sections lorsqu'ils sont disponibles.
- Contrôle manuel avec justification et confirmation pour retenir un bien signalé ; statistiques recalculées, export conforme à la sélection. Réinitialisation possible via une nouvelle analyse.
- Comparaison de plusieurs adresses dans la session, analyse des surfaces et statistiques par typologie, comparatifs dynamiques annuels et S1.
- Export Excel : transactions brutes, retenues, exclues/à vérifier, statistiques, méthodologie, comparatifs et graphique S1 natif, tranches de surface.

## Contrôles et limites

`npm run typecheck` : vérification TypeScript. `npm test` : tests de régression (mutations complexes hors périmètre, doublons, seuils, modes, années, décisions, export Excel). `npm run build` : compilation production.

Les transactions sont regroupées par identifiant de mutation à l’intérieur d’un millésime ; les identifiants DVF peuvent changer à chaque publication. Les transactions sont localisées au centre de la parcelle, pas à l’emplacement exact du logement. Une vente « Appartement + dépendance » utilise le prix total rapporté à la surface bâtie de l’appartement. Les appartements de vente ordinaire ne sont pas tous nécessairement anciens ; la VEFA explicite est exclue. Les ventes dont le montant ou la surface sont douteux ne doivent pas être retenues sans vérification. La comparaison d’adresses est locale à la session, et n'est pas persistée après rechargement. Les décisions manuelles sont répercutées dans le classeur lors de l'export courant et perdues lors d'une nouvelle analyse.
Version 2 - Décembre 2026
