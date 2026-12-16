'use client';
import { useEffect, useRef } from 'react';
import type { AnalysisResult, DVFTransaction } from '@/lib/types';
import 'leaflet/dist/leaflet.css';

export default function TransactionMap({result, onSelect}: {result:AnalysisResult; onSelect:(t:DVFTransaction)=>void}) {
  const el = useRef<HTMLDivElement>(null);
  const callback = useRef(onSelect);
  callback.current = onSelect;
  const mapRef = useRef<import('leaflet').Map|null>(null);
  const layerRef = useRef<import('leaflet').LayerGroup|null>(null);
  useEffect(()=>{
    let cancelled = false;
    import('leaflet').then(L=>{
      if(cancelled || !el.current) return;
      const map = L.map(el.current).setView([result.geocode.lat,result.geocode.lon], 15);
      mapRef.current=map;
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
      layerRef.current=L.layerGroup().addTo(map);
      update(L);
    });
    function update(L:typeof import('leaflet')) { draw(L,layerRef.current,result, t=>callback.current(t)); }
    return ()=>{cancelled=true;mapRef.current?.remove();mapRef.current=null;layerRef.current=null;};
  },[result.adresse_analysee, result.perimetre_m]);
  useEffect(()=>{let cancelled=false;import('leaflet').then(L=>{if(!cancelled) draw(L,layerRef.current,result,t=>callback.current(t));});return()=>{cancelled=true};},[result]);
  return <section className="bg-white border rounded-xl p-4 space-y-2"><h3 className="font-semibold">Carte des transactions et du périmètre</h3>
    <div className="flex gap-4 text-xs flex-wrap"><span className="text-green-700">● Retenue</span><span className="text-amber-700">● À vérifier</span><span className="text-red-700">● Exclue</span><span className="text-blue-700">◯ Adresse / rayon</span></div>
    <div ref={el} className="w-full h-[450px] rounded-lg relative z-0 bg-slate-100"/>
    <p className="text-xs text-gray-500">Cliquez sur une transaction pour consulter ou modifier son statut. Contours cadastraux IGN disponibles : {result.sections_geo?.length || 0}. Les points correspondent à la géolocalisation DVF.</p>
  </section>;
}
function draw(L:typeof import('leaflet'), layer:import('leaflet').LayerGroup|null, r:AnalysisResult, select:(t:DVFTransaction)=>void){
  if(!layer)return;layer.clearLayers();
  const allowed=new Set(r.perimetre_cadastral?.sections_autorisees.map(s=>s.cle)||[]);
  for(const s of r.sections_geo||[]) L.geoJSON({type:'Feature',properties:{},geometry:s.geometry} as GeoJSON.Feature, {style:{color:allowed.has(s.cle)?'#2563eb':'#64748b',weight:2,fillOpacity:0.06}}).bindTooltip(s.cle).addTo(layer);
  L.circle([r.geocode.lat,r.geocode.lon],{radius:r.perimetre_m,color:'#2563eb',fillOpacity:0.02,dashArray:'5 5'}).addTo(layer);
  L.circleMarker([r.geocode.lat,r.geocode.lon],{radius:8,color:'#1d4ed8',fillColor:'#fff',fillOpacity:1,weight:3}).bindTooltip('Adresse analysée').addTo(layer);
  for(const t of r.transactions_brutes) {
    if(t.latitude===null||t.longitude===null)continue;
    const c=t.statut==='retenue'?'#15803d':t.statut==='a_verifier'?'#d97706':'#dc2626';
    const tip=document.createElement('span');tip.textContent=t.adresse_complete+' · '+(t.prix_m2?Math.round(t.prix_m2).toLocaleString('fr-FR')+' €/m²':'sans prix');
    L.circleMarker([t.latitude,t.longitude],{radius:4,color:c,fillColor:c,weight:1,fillOpacity:.65}).bindTooltip(tip).on('click',()=>select(t)).addTo(layer);
  }
}
