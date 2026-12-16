import * as fs from 'fs';
import * as path from 'path';
import Papa from 'papaparse';
import { randomUUID } from 'crypto';

const CACHE_DIR = process.env.DVF_CACHE_DIR || '/tmp/dvf-cache';
const DATASET_URL = 'https://www.data.gouv.fr/api/1/datasets/demandes-de-valeurs-foncieres-geolocalisees/';
const TABULAR = 'https://tabular-api.data.gouv.fr/api/resources';
const FALLBACK_IDS:Record<number,string> = {
  2021:'57ec266f-be5f-4daf-a9ce-b3af60391708',
  2022:'8e32f824-9382-40b3-b0f5-3997aa4c4351',
  2023:'c7cc1608-2e27-4754-8f59-54391ef363c6',
  2024:'e7421d40-c719-459c-a942-38d3a0a23fdf',
  2025:'b3a0c6d2-2a5a-45a3-81a8-9e860caf5e14',
  2026:'4fa87df4-ac08-447f-8460-2daed16c2cfb',
};
let catalog: {at:number; ids:Record<number,string>}|undefined;
let catalogPending: Promise<Record<number,string>>|undefined;
async function resourceIds() {
  if(catalog && Date.now()-catalog.at<3600000)return catalog.ids;
  if(catalogPending)return catalogPending;
  catalogPending=(async()=>{
    try {
      const r=await fetch(DATASET_URL,{signal:AbortSignal.timeout(10000),cache:'no-store'});
      if(!r.ok)throw Error('Catalogue DVF indisponible');
      const data=await r.json() as {resources?:{title:string;id:string;format?:string}[]};
      const ids:Record<number,string>={};
      for(const row of data.resources||[]){
        const m=row.title.match(/^DVF (20\d{2})(?:\s*\([^)]*\))?$/i);
        if(m&&/^[a-f0-9-]{36}$/.test(row.id))ids[Number(m[1])]=row.id;
      }
      if(!Object.keys(ids).length)throw Error('Aucun millésime trouvé dans le catalogue');
      catalog={at:Date.now(),ids};
      return ids;
    } catch {return FALLBACK_IDS;}
  })();
  try{return await catalogPending;}finally{catalogPending=undefined;}
}
export interface RawDVFRow {
  id_mutation: string;
  date_mutation: string;
  numero_disposition: string;
  nature_mutation: string;
  valeur_fonciere: string;
  adresse_numero: string;
  adresse_suffixe: string;
  adresse_nom_voie: string;
  adresse_code_voie: string;
  code_postal: string;
  code_commune: string;
  nom_commune: string;
  code_departement: string;
  id_parcelle: string;
  numero_volume: string;
  lot1_numero: string;
  lot1_surface_carrez: string;
  lot2_numero: string;
  lot2_surface_carrez: string;
  lot3_numero: string;
  lot3_surface_carrez: string;
  lot4_numero: string;
  lot4_surface_carrez: string;
  lot5_numero: string;
  lot5_surface_carrez: string;
  nombre_lots: string;
  code_type_local: string;
  type_local: string;
  identifiant_local: string;
  surface_reelle_bati: string;
  nombre_pieces_principales: string;
  code_nature_culture: string;
  nature_culture: string;
  code_nature_culture_speciale: string;
  nature_culture_speciale: string;
  surface_terrain: string;
  longitude: string;
  latitude: string;
}


// Depuis octobre 2026, le découpage départemental historique a été archivé.
// L'API tabulaire officielle permet d'exporter directement le CSV filtré par département.
function parseCsv(csv:string):RawDVFRow[] {
  const result=Papa.parse<RawDVFRow & {__id?:string}>(csv,{header:true,skipEmptyLines:'greedy',delimiter:','});
  const required=['id_mutation','date_mutation','id_parcelle','code_departement','valeur_fonciere','type_local','surface_reelle_bati'];
  if(required.some(k=>!result.meta.fields?.includes(k))||result.errors.length)throw Error('CSV DVF invalide ou incomplet');
  return result.data.map(({__id,...row})=>row);
}
const pending=new Map<string,Promise<{rows:RawDVFRow[];missing:boolean}>>();
export async function fetchDVFRows(dept:string,year:number):Promise<{rows:RawDVFRow[];missing:boolean}> {
  if(!/^(?:[0-9]{2}|2[AB]|97[1-6])$/.test(dept)||!Number.isInteger(year))throw Error('Département ou année invalide');
  const id=(await resourceIds())[year];
  if(!id)return {rows:[],missing:true};
  fs.mkdirSync(CACHE_DIR,{recursive:true});
  const cachePath=path.join(CACHE_DIR,`geo-dvf-tabular_${id}_${dept}.csv`);
  if(pending.has(cachePath))return pending.get(cachePath)!;
  const task=(async()=>{
    if(fs.existsSync(cachePath)&&Date.now()-fs.statSync(cachePath).mtimeMs<7*86400000) {
      try {return {rows:parseCsv(fs.readFileSync(cachePath,'utf8')),missing:false};}
      catch {fs.rmSync(cachePath,{force:true});}
    }
    const query=new URLSearchParams({code_departement__exact:dept});
    const base=`${TABULAR}/${id}/data/`;
    const head=await fetch(base+'?'+new URLSearchParams({...Object.fromEntries(query),page_size:'1'}),{signal:AbortSignal.timeout(30000)});
    if(!head.ok)throw Error(`API tabulaire DVF : HTTP ${head.status}`);
    const info=await head.json() as {meta?:{total:number}};
    const count=info.meta?.total;
    if(typeof count!=='number')throw Error('Nombre de lignes DVF inconnu');
    // Export CSV en une requête, puis contrôle de l'exhaustivité via le total API.
    const r=await fetch(base+'csv/?'+query,{signal:AbortSignal.timeout(120000)});
    if(!r.ok)throw Error(`Export DVF : HTTP ${r.status}`);
    const csv=await r.text();
    const rows=parseCsv(csv);
    if(rows.length!==count)throw Error(`Export DVF incomplet (${rows.length}/${count} lignes)`);
    const temp=cachePath+'.'+randomUUID()+'.tmp';
    try{fs.writeFileSync(temp,csv);fs.renameSync(temp,cachePath);}finally{fs.rmSync(temp,{force:true});}
    return {rows,missing:false};
  })();
  pending.set(cachePath,task);
  try{return await task;}finally{pending.delete(cachePath);}
}
