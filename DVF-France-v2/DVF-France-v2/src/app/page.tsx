'use client';

import { useState } from 'react';
import AddressForm from '@/components/AddressForm';
import AnalysisResults from '@/components/AnalysisResults';
import type { AnalysisResult } from '@/lib/types';

import type { AnalyzeRequest as AnalyzeParams } from '@/lib/types';
import { refreshStats } from '@/lib/stats';

export default function HomePage() {
  const [loading, setLoading] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const [comparisons, setComparisons] = useState<AnalysisResult[]>([]);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastParams, setLastParams] = useState<AnalyzeParams | null>(null);
  const [loadingMessage, setLoadingMessage] = useState('');

  async function handleAnalyze(params: AnalyzeParams) {
    setLoading(true);
    setError(null);
    setResult(null);
    setLastParams(params);
    setLoadingMessage('Géocodage de l\'adresse…');

    const timer = setTimeout(() => setLoadingMessage('Téléchargement des données DVF (peut prendre ~30s à la première analyse)…'), 1500);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });

      clearTimeout(timer);
      const data = await res.json();

      if (!res.ok || !data.success) {
        setError(data.error || 'Erreur lors de l\'analyse.');
        return;
      }

      setResult(data.result as AnalysisResult);
    } catch {
      setError('Impossible de contacter le serveur. Vérifiez votre connexion.');
    } finally {
      clearTimeout(timer);
      setLoading(false);
      setLoadingMessage('');
    }
  }

  async function handleExport() {
    if (!result) return;
    setExportLoading(true);
    try {
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({result}),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || 'Erreur lors de l\'export Excel.');
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const cd = res.headers.get('Content-Disposition') || '';
      const match = cd.match(/filename="([^"]+)"/);
      a.download = match ? match[1] : 'dvf_analyse.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError('Impossible de générer l\'export Excel.');
    } finally {
      setExportLoading(false);
    }
  }

  async function handleReanalyze(communesSelectionnees: string[]) {
    if (!lastParams) return;
    await handleAnalyze({ ...lastParams, communes_selectionnees: communesSelectionnees });
  }

  return (
    <div className="space-y-6">
      <div className="text-sm text-gray-500 bg-blue-50 border border-blue-100 rounded-lg px-4 py-3">
        <strong className="text-blue-800">Comment ça marche :</strong> Saisissez une adresse complète.
        L&apos;agent géocode l&apos;adresse, identifie la parcelle cadastrale, puis récupère
        toutes les ventes d&apos;appartements DVF dans le rayon sélectionné.
        La première analyse d&apos;un département télécharge le fichier DVF (~30–60 s) ; les suivantes
        utilisent le cache local.
      </div>

      <AddressForm onSubmit={handleAnalyze} loading={loading} />

      {loading && (
        <div className="flex flex-col items-center gap-3 py-10">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-gray-600">{loadingMessage || 'Analyse en cours…'}</p>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700">
          <strong>Erreur :</strong> {error}
        </div>
      )}

      {result && <div className="flex justify-end"><button className="rounded-lg border border-blue-700 px-4 py-2 text-sm text-blue-800" onClick={()=>setComparisons(prev=>[...prev, result])}>Ajouter à la comparaison d’adresses</button></div>}
      {comparisons.length > 0 && <section className="bg-white border rounded-xl p-4 space-y-3">
        <h2 className="font-semibold">Comparaison d’adresses</h2>
        <p className="text-xs text-gray-500">Les analyses sont conservées dans cette session. Utilisez les mêmes périodes et paramètres pour comparer.</p>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Adresse','Période','Ventes','Moy. €/m²','Médiane €/m²',''].map((h,i)=><th key={i} className="text-left p-2">{h}</th>)}</tr></thead><tbody>
          {comparisons.map((r,i)=><tr key={i} className="border-t"><td className="p-2">{r.adresse_analysee}</td><td className="p-2 whitespace-nowrap">{r.date_debut} → {r.date_fin}</td><td>{r.stats.count_retenues}</td><td>{Math.round(r.stats.prix_moyen_m2).toLocaleString('fr-FR')}</td><td>{Math.round(r.stats.prix_median_m2).toLocaleString('fr-FR')}</td><td><button className="text-red-700 p-2" onClick={()=>setComparisons(prev=>prev.filter((_,k)=>k!==i))}>Retirer</button></td></tr>)}
        </tbody></table></div>
      </section>}
      {result && (
        <AnalysisResults
          result={result}
          onExport={handleExport}
          exportLoading={exportLoading}
          onReanalyze={handleReanalyze}
          onTransactionChange={(key, retain) => setResult(prev => prev ? refreshStats({...prev, transactions_brutes:prev.transactions_brutes.map(t => (t.cle_mutation || t.id_mutation) === key ? {...t, statut:retain?'retenue':'exclue', raisons_flag:[...t.raisons_flag.filter(r=>!r.startsWith('Décision manuelle :')), 'Décision manuelle : '+(retain?'retenue':'exclue')]} : t)}) : prev)}
          onResetTransactions={() => {if(lastParams) void handleAnalyze(lastParams);}}

        />
      )}
    </div>
  );
}
