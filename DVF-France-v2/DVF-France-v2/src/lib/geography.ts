import type { AnalysisResult, GeocodeResult, CadastrePerimetre } from './types';

export async function discoverDepartments(g: GeocodeResult, radius: number): Promise<{codes: string[]; incomplete: boolean}> {
  // Probe eight radial directions at two distances via the official commune lookup.
  // This is a practical approximation, not an exhaustive polygon intersection.
  const codes = new Set([g.departement]);
  const points = [0.5, 1].flatMap(f => Array.from({length: 8}, (_, i) => {
    const theta = i * Math.PI / 4;
    return [g.lat + Math.cos(theta) * radius * f / 111320, g.lon + Math.sin(theta) * radius * f / (111320 * Math.cos(g.lat * Math.PI / 180))];
  }));
  let incomplete = false;
  await Promise.all(points.map(async ([lat, lon]) => {
    try {
      const r = await fetch(`https://geo.api.gouv.fr/communes?lat=${lat}&lon=${lon}&fields=codeDepartement`, {signal: AbortSignal.timeout(6000)});
      if (!r.ok) throw Error();
      const data = await r.json() as {codeDepartement?: string}[];
      for (const c of data) if (c.codeDepartement) codes.add(c.codeDepartement);
    } catch { incomplete = true; }
  }));
  return {codes: [...codes], incomplete};
}

export async function getSectionGeometries(p: CadastrePerimetre | null): Promise<NonNullable<AnalysisResult['sections_geo']>> {
  if (!p) return [];
  const keys = new Set([...p.sections_autorisees, ...p.sections_candidates_exclues].map(s => s.cle));
  const communes = [...new Set([...keys].map(k => k.slice(0,5)))];
  const output: NonNullable<AnalysisResult['sections_geo']> = [];
  await Promise.all(communes.map(async code => {
    try {
      const special = /^(751|6938|132)/.test(code);
      const parent = code.startsWith('751') ? '75056' : code.startsWith('6938') ? '69123' : '13055';
      const query = special ? `code_insee=${parent}&code_arr=${code.slice(2)}` : `code_insee=${code}`;
      const r = await fetch('https://apicarto.ign.fr/api/cadastre/division?' + query + '&_limit=1000', {signal: AbortSignal.timeout(8000)});
      if (!r.ok) return;
      const data = await r.json() as {features?: {properties: Record<string,string>; geometry: NonNullable<AnalysisResult['sections_geo']>[number]['geometry']}[]};
      for (const f of data.features || []) {
        const prop = f.properties;
        const id = prop.idu || prop.id || '';
        const key = id.length >= 10 ? id.slice(0,10) : code + (prop.prefixesection || '000') + (prop.section || '');
        if (keys.has(key) && ['Polygon','MultiPolygon'].includes(f.geometry?.type)) output.push({cle:key, geometry:f.geometry});
      }
    } catch { /* the transactions map remains available without the optional contours */ }
  }));
  return output;
}
