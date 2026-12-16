import type { DVFTransaction, Typologie, TransactionStatut, CadastrePerimetre } from './types';
import type { RawDVFRow } from './dvf';



export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function parseFloat2(v: string | undefined): number | null {
  if (!v || v.trim() === '') return null;
  const n = parseFloat(v.replace(',', '.'));
  return isNaN(n) ? null : n;
}

function parseInt2(v: string | undefined): number | null {
  if (!v || v.trim() === '') return null;
  const n = parseInt(v, 10);
  return isNaN(n) ? null : n;
}

function getTypologie(pieces: number | null): Typologie {
  if (pieces === null || pieces < 1) return 'Inconnu';
  if (pieces === 1) return 'T1';
  if (pieces === 2) return 'T2';
  if (pieces === 3) return 'T3';
  if (pieces === 4) return 'T4';
  return 'T5+';
}

function buildAdresseComplete(row: RawDVFRow): string {
  const parts = [
    row.adresse_numero,
    row.adresse_suffixe,
    row.adresse_nom_voie,
    row.code_postal,
    row.nom_commune,
  ].filter(Boolean);
  return parts.join(' ').trim();
}

export interface FilterOptions {
  lat: number;
  lon: number;
  rayonM: number;
  dateDebut: string;
  dateFin: string;
  perimetre?: CadastrePerimetre | null;
  mode?: 'cadastre' | 'rayon' | 'mixte';
  prixMin?: number;
  prixMax?: number;
  surfaceMin?: number;
  surfaceMax?: number;
}

export function processRows(rows: RawDVFRow[], opts: FilterOptions): DVFTransaction[] {
  const { lat, lon, rayonM, dateDebut, dateFin, perimetre, mode = 'cadastre', prixMin = 4000, prixMax = 22000, surfaceMin = 0, surfaceMax = Infinity } = opts;
  const dateDebutMs = new Date(dateDebut).getTime();
  const dateFinMs = new Date(dateFin).getTime();

  // Construction du set de clés autorisées (commune+section_complete = id_parcelle.slice(0,10))
  const cleAutorisees: Set<string> | null =
    mode !== 'rayon' && perimetre && !perimetre.fallback_haversine && perimetre.sections_autorisees.length > 0
      ? new Set(perimetre.sections_autorisees.map((s) => s.cle))
      : null;

  // Pre-filter : date + filtre cadastral ou haversine
  const inScope = rows.filter((row) => {
    const d = new Date(row.date_mutation).getTime();
    if (isNaN(d) || d < dateDebutMs || d > dateFinMs) return false;

    if (cleAutorisees) {
      // Filtre cadastral : id_parcelle.slice(0,10) = code_commune(5) + section_complete(5)
      const idp = row.id_parcelle || '';
      if (idp.length < 10) return false;
      if (!cleAutorisees.has(idp.slice(0, 10))) return false;
      if (mode === 'cadastre') return true;
    }

    // Fallback haversine
    const rowLat = parseFloat2(row.latitude);
    const rowLon = parseFloat2(row.longitude);
    if (rowLat === null || rowLon === null) return false;
    return haversineMeters(lat, lon, rowLat, rowLon) <= rayonM;
  });

  // Sélectionner la mutation si une de ses lignes est dans le périmètre, puis retrouver
  // toutes ses lignes (y compris les locaux extérieurs) avant tout calcul.
  const mutationKey = (r: RawDVFRow) => r.date_mutation.slice(0, 4) + ':' + r.id_mutation;
  const keys = new Set(inScope.filter(r => r.id_mutation).map(mutationKey));
  const byMutation = new Map<string, RawDVFRow[]>();
  for (const row of rows) {
    if (!row.id_mutation) continue;
    const key = mutationKey(row);
    if (!keys.has(key)) continue;
    if (!byMutation.has(key)) byMutation.set(key, []);
    byMutation.get(key)!.push(row);
  }

  const inScopeByMutation = new Map<string, RawDVFRow[]>();
  for (const r of inScope) {
    const k = mutationKey(r);
    const group = inScopeByMutation.get(k) || [];
    group.push(r);
    inScopeByMutation.set(k, group);
  }
  const transactions: DVFTransaction[] = [];

  for (const [key, rawRows] of byMutation) {
    const mutRows = [...new Map(rawRows.map(r => [JSON.stringify(r), r])).values()];
    // Quand l'identifiant local existe, éviter les répétitions d'un local sur plusieurs lignes.
    const distinctLocals = [...new Map(mutRows.map((r, i) => [r.identifiant_local ? 'local:' + r.identifiant_local : 'row:' + i, r])).values()];
    const scoped = inScopeByMutation.get(key) || [];
    const first = scoped.find(r => r.type_local === 'Appartement') || scoped[0] || mutRows[0];
    const valeurFonciere = parseFloat2(first.valeur_fonciere);
    const nombreLots = mutRows.reduce((n, r) => Math.max(n, parseInt2(r.nombre_lots) ?? 0), 0);
    const lat2 = parseFloat2(first.latitude);
    const lon2 = parseFloat2(first.longitude);
    const distance = lat2 !== null && lon2 !== null
      ? haversineMeters(lat, lon, lat2, lon2)
      : null;

    const typeLocaux = [...new Set(mutRows.map((r) => r.type_local).filter(Boolean))];
    const appartementsRows          = distinctLocals.filter((r) => r.type_local === 'Appartement');
    const dependancesRows           = distinctLocals.filter((r) => r.type_local === 'Dépendance');
    const locauxProblematiquesRows  = distinctLocals.filter(
      (r) => !!r.type_local && r.type_local !== 'Appartement' && r.type_local !== 'Dépendance'
    );

    const raisons_flag: string[] = [];
    let statut: TransactionStatut = 'retenue';

    if (first.nature_mutation !== 'Vente') {
      raisons_flag.push(`Nature mutation non standard : ${first.nature_mutation}`);
      statut = 'exclue';
    }

    if (appartementsRows.length === 0) {
      // Pas d'appartement dans cette mutation dans ce périmètre
      // On l'inclut quand même dans les brutes mais on l'exclut
      const typeLabel = typeLocaux.join(', ') || 'inconnu';
      raisons_flag.push(`Type de local : ${typeLabel} (non appartement)`);
      statut = 'exclue';
    }

    // Vente mixte avec locaux problématiques (maison, commercial, bureau…)
    if (locauxProblematiquesRows.length > 0 && appartementsRows.length > 0) {
      const types = [...new Set(locauxProblematiquesRows.map((r) => r.type_local))].join(', ');
      raisons_flag.push(`Vente mixte : appartement + ${types}`);
      if (statut === 'retenue') statut = 'a_verifier';
    }

    if (appartementsRows.length && !scoped.some(r => r.type_local === 'Appartement')) {
      raisons_flag.push('Appartement hors périmètre ; seule une autre ligne de la mutation est dans le périmètre');
      statut = 'exclue';
    }
    if (new Set(mutRows.map(r => parseFloat2(r.valeur_fonciere)).filter(v => v !== null)).size > 1) {
      raisons_flag.push('Valeurs foncières divergentes dans la mutation');
      if (statut === 'retenue') statut = 'a_verifier';
    }
    if (rawRows.filter(r => r.type_local === 'Appartement' && !r.identifiant_local).length >
        mutRows.filter(r => r.type_local === 'Appartement' && !r.identifiant_local).length) {
      raisons_flag.push('Lignes appartement identiques sans identifiant local : doublon probable, à contrôler');
      if (statut === 'retenue') statut = 'a_verifier';
    }
    if (appartementsRows.length > 1) {
      raisons_flag.push(`Plusieurs appartements dans la même mutation (${appartementsRows.length})`);
      if (statut === 'retenue') statut = 'a_verifier';
    }

    // Appartement + dépendance(s) uniquement, sans local problématique
    const isSimpleWithAnnexe = appartementsRows.length === 1 && locauxProblematiquesRows.length === 0;

    if (dependancesRows.length > 0 && isSimpleWithAnnexe) {
      raisons_flag.push('Appartement + dépendance — prix global rapporté à la surface de l’appartement');
      // statut reste 'retenue' (sauf si prix aberrant plus bas)
    }

    // Multi-lots
    if (nombreLots === 2 && isSimpleWithAnnexe) {
      if (dependancesRows.length === 0) {
        raisons_flag.push('Multi-lots standard (2 lots) — probablement appartement + annexe');
      }
      // statut reste 'retenue'
    } else if (nombreLots > 1) {
      raisons_flag.push(`Mutation multi-lots (${nombreLots} lots)`);
      if (statut === 'retenue') statut = 'a_verifier';
    }

    // Surface et prix/m²
    const surfaceTotale = appartementsRows.reduce((sum, r) => {
      const s = parseFloat2(r.surface_reelle_bati);
      return sum + (s ?? 0);
    }, 0) || null;

    const representatifRow = appartementsRows.length > 0 ? appartementsRows[0] : first;
    const piecesValue = parseInt2(representatifRow.nombre_pieces_principales);

    if (!surfaceTotale || surfaceTotale <= 0) {
      raisons_flag.push('Surface réelle bâtie manquante ou nulle');
      if (statut === 'retenue') statut = 'exclue';
    }

    if (valeurFonciere === null || valeurFonciere <= 0) {
      raisons_flag.push('Valeur foncière manquante ou nulle');
      if (statut === 'retenue') statut = 'exclue';
    }

    if (surfaceTotale !== null && (surfaceTotale < surfaceMin || surfaceTotale > surfaceMax)) {
      raisons_flag.push('Surface hors limites sélectionnées');
      statut = 'exclue';
    }
    let prixM2: number | null = null;
    if (surfaceTotale && surfaceTotale > 0 && valeurFonciere && valeurFonciere > 0) {
      prixM2 = valeurFonciere / surfaceTotale;
      if (prixM2 < prixMin) {
        raisons_flag.push(`Prix/m² aberrant bas : ${Math.round(prixM2)} €/m²`);
        statut = 'exclue';
      } else if (prixM2 > prixMax) {
        raisons_flag.push(`Prix/m² aberrant haut : ${Math.round(prixM2)} €/m²`);
        statut = 'exclue';
      }
    }

    // id_parcelle = commune(5) + section_complete(5) + numero(4)
    const sectionCadastrale =
      first.id_parcelle && first.id_parcelle.length >= 10
        ? first.id_parcelle.slice(5, 10)
        : '';

    transactions.push({
      id_mutation: first.id_mutation,
      cle_mutation: key,
      date_mutation: first.date_mutation,
      nature_mutation: first.nature_mutation,
      valeur_fonciere: valeurFonciere,
      adresse_numero: first.adresse_numero,
      adresse_nom_voie: first.adresse_nom_voie,
      code_postal: first.code_postal,
      code_commune: first.code_commune,
      nom_commune: first.nom_commune,
      code_departement: first.code_departement,
      id_parcelle: first.id_parcelle,
      code_section_cadastrale: sectionCadastrale,
      type_local: typeLocaux.join(' + '),
      surface_reelle_bati: surfaceTotale,
      nombre_pieces_principales: piecesValue,
      nombre_lots: nombreLots,
      longitude: lon2,
      latitude: lat2,
      adresse_complete: buildAdresseComplete(first),
      distance_m: distance,
      prix_m2: prixM2,
      typologie: getTypologie(piecesValue),
      statut,
      raisons_flag,
    });
  }

  transactions.sort((a, b) => {
    if (a.distance_m === null && b.distance_m === null) return 0;
    if (a.distance_m === null) return 1;
    if (b.distance_m === null) return -1;
    return a.distance_m - b.distance_m;
  });

  return transactions;
}
