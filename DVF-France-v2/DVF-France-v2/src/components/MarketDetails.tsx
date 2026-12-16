'use client';
import {useState} from 'react';
import {yearSeries,surfaceSeries} from '@/lib/stats';
import type {AnalysisResult,DVFTransaction} from '@/lib/types';
import TransactionMap from './TransactionMap';
const fmt=(n:number|null)=>n===null?'—':Math.round(n).toLocaleString('fr-FR');
export default function MarketDetails({result,onTransactionChange,onResetTransactions}:{result:AnalysisResult;onTransactionChange:(key:string,retain:boolean)=>void;onResetTransactions:()=>void}){
  const [comparable,setComparable]=useState(true);
  const [status,setStatus]=useState('tous');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(0);
  const [picked,setPicked]=useState<string|null>(null);
  const key=(t:DVFTransaction)=>t.cle_mutation||t.id_mutation;
  const years=yearSeries(result,comparable);
  const filtered=result.transactions_brutes.filter(t=>(status==='tous'||t.statut===status)&&(!query||[t.adresse_complete,t.id_mutation,t.typologie,t.code_section_cadastrale].join(' ').toLowerCase().includes(query.toLowerCase())));
  const selected=result.transactions_brutes.find(t=>key(t)===picked);
  const typos=['T1','T2','T3','T4','T5+','Inconnu','TOTAL'];
  const maxPrice=Math.max(1,...years.map(y=>y.total.prix_moyen_m2));
  function actions(t:DVFTransaction){const canRetain=t.type_local.split(' + ').includes('Appartement')&&t.nature_mutation==='Vente'&&!!t.prix_m2&&t.prix_m2>0;
    return <div className="flex flex-wrap gap-2">
      {t.statut!=='retenue'&&canRetain&&<button className="border border-green-600 text-green-700 rounded px-2 py-1" onClick={()=>{if(window.confirm('Retenir cette mutation malgré ses éventuelles alertes ?'))onTransactionChange(key(t),true)}}>Retenir</button>}
      {t.statut!=='exclue'&&<button className="border border-red-500 text-red-700 rounded px-2 py-1" onClick={()=>onTransactionChange(key(t),false)}>Exclure</button>}
    </div>;
  }
  return <div className="space-y-6">
    <section className="bg-white border rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-3"><h3 className="font-semibold">Évolution des prix par année</h3><select value={comparable?'s1':'all'} onChange={e=>setComparable(e.target.value==='s1')} className="border rounded p-2 text-sm"><option value="s1">Premier semestre de chaque année</option><option value="all">Période analysée entière</option></select></div>
      <p className="text-xs text-gray-500">2026 : publication limitée au 30 juin. Les chiffres respectent aussi les dates de recherche ; choisissez des années commençant au 1er janvier pour comparer des S1 complets.</p>
      <div className="space-y-2">{years.map(y=><div key={y.year} className="grid grid-cols-[48px_1fr_125px] items-center gap-3 text-sm"><strong>{y.year}</strong><div className="bg-slate-100 h-6 rounded overflow-hidden"><div className="bg-blue-700 h-full rounded" style={{width:100*y.total.prix_moyen_m2/maxPrice+'%'}}/></div><span className="text-right">{y.total.count_retenues?fmt(y.total.prix_moyen_m2)+' €/m²':'—'}</span></div>)}</div>
      <div className="overflow-x-auto"><table className="w-full text-xs whitespace-nowrap"><thead className="bg-slate-100"><tr><th className="text-left p-2">Typologie</th>{years.map(y=><th key={y.year} className="p-2 text-right">{y.year} · ventes / moy. €/m²</th>)}</tr></thead><tbody>
      {typos.map(t=><tr key={t} className="border-t"><th className="text-left p-2">{t}</th>{years.map(y=>{const stat=y.typologies.find(x=>x.typologie===t);return <td key={y.year} className="text-right p-2">{t==='TOTAL'?(y.total.count_retenues?y.total.count_retenues+' / '+fmt(y.total.prix_moyen_m2):'—'):stat?stat.count+' / '+fmt(stat.prix_moyen_m2):'—'}</td>})}</tr>)}
      </tbody></table></div>
      {years.length>1&&<div className="grid gap-2 sm:grid-cols-2">{years.slice(1).map((y,i)=>{const prev=years[i];return <div key={y.year} className="rounded border p-2 text-sm">{prev.year} → {y.year} : <strong>{prev.total.prix_moyen_m2&&y.total.prix_moyen_m2?((y.total.prix_moyen_m2/prev.total.prix_moyen_m2-1)*100).toFixed(1)+' %':'—'}</strong> · évolution moyenne</div>})}</div>}
    </section>
    <section className="bg-white border rounded-xl p-4 space-y-2"><h3 className="font-semibold">Prix par tranche de surface</h3><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-100"><tr>{['Surface','Ventes','Moy. €/m²','Médiane €/m²','Q1 – Q3'].map(h=><th key={h} className="text-left p-2">{h}</th>)}</tr></thead><tbody>{surfaceSeries(result.transactions_retenues).map(s=><tr key={s.label} className="border-t"><td className="p-2">{s.label}</td><td>{s.count_retenues}</td><td>{s.count_retenues?fmt(s.prix_moyen_m2):'—'}</td><td>{s.count_retenues?fmt(s.prix_median_m2):'—'}</td><td>{s.count_retenues?fmt(s.quartile_bas)+' – '+fmt(s.quartile_haut):'—'}</td></tr>)}</tbody></table></div></section>
    <TransactionMap result={result} onSelect={t=>setPicked(key(t))}/>
    {selected&&<section className="bg-white border border-blue-300 rounded-lg p-4 space-y-2"><h3 className="font-semibold">{selected.adresse_complete}</h3><p className="text-sm">{selected.date_mutation} · {selected.typologie} · {selected.surface_reelle_bati??'—'} m² · {fmt(selected.prix_m2)} €/m² · {selected.statut}</p><p className="text-xs text-gray-500">{selected.raisons_flag.join(' ; ')||'Aucune alerte'}</p>{actions(selected)}<button className="text-sm text-blue-700" onClick={()=>setPicked(null)}>Fermer</button></section>}
    <section className="bg-white border rounded-xl p-4 space-y-3"><h3 className="font-semibold">Contrôle des transactions</h3><div className="flex flex-wrap gap-2">
      <input placeholder="Adresse, mutation, typologie…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}} className="flex-1 border rounded p-2 text-sm"/>
      <select value={status} onChange={e=>{setStatus(e.target.value);setPage(0)}} className="border rounded p-2 text-sm"><option value="tous">Tous les statuts</option><option value="retenue">Retenues</option><option value="a_verifier">À vérifier</option><option value="exclue">Exclues</option></select>
      <button onClick={onResetTransactions} className="text-sm border rounded p-2">Réinitialiser les décisions</button>
    </div><div className="overflow-x-auto"><table className="w-full text-xs"><thead className="bg-slate-100"><tr>{['Date / adresse','Type / surface','€/m²','Statut / alertes','Décision'].map(h=><th key={h} className="text-left p-2">{h}</th>)}</tr></thead><tbody>{filtered.slice(page*25,page*25+25).map(t=><tr key={key(t)} className="border-t align-top"><td className="p-2">{t.date_mutation}<br/>{t.adresse_complete}</td><td className="p-2">{t.type_local}<br/>{t.surface_reelle_bati??'—'} m²</td><td className="p-2 whitespace-nowrap">{fmt(t.prix_m2)}</td><td className="p-2"><strong>{t.statut}</strong><br/>{t.raisons_flag.join(' ; ')}</td><td className="p-2">{actions(t)}</td></tr>)}</tbody></table></div>
      <div className="flex justify-between items-center text-xs"><button className="border px-3 py-1 rounded disabled:opacity-40" disabled={!page} onClick={()=>setPage(p=>p-1)}>Précédent</button><span>{filtered.length} mutations · page {page+1}/{Math.max(1,Math.ceil(filtered.length/25))}</span><button className="border px-3 py-1 rounded disabled:opacity-40" disabled={(page+1)*25>=filtered.length} onClick={()=>setPage(p=>p+1)}>Suivant</button></div>
    </section>
  </div>;
}
