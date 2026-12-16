import { NextRequest, NextResponse } from 'next/server';
import { POST as analyze } from '../analyze/route';
import { generateExcel } from '@/lib/excel';
import { refreshStats } from '@/lib/stats';
import type { AnalysisResult } from '@/lib/types';

export async function POST(req: NextRequest) {
  try {
    const data = await req.clone().json();
    let result: AnalysisResult;
    if (data.result) {
      result = data.result;
      if (!Array.isArray(result.transactions_brutes) || result.transactions_brutes.length > 100000 || !result.geocode || typeof result.commune !== 'string')
        return NextResponse.json({error:'Résultat invalide'}, {status:400});
      result = refreshStats(result);
    } else {
      const response = await analyze(req);
      if (!response.ok) return response;
      result = (await response.json()).result;
    }
    const buffer = await generateExcel(result);
    const filename = 'dvf_' + result.commune.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]/g,'_') + '.xlsx';
    return new NextResponse(new Uint8Array(buffer), {headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    }});
  } catch (err) {
    return NextResponse.json({error:err instanceof Error ? err.message : 'Erreur export'}, {status:500});
  }
}
