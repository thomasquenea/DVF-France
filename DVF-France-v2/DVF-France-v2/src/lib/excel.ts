import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type { AnalysisResult, DVFTransaction, Typologie } from './types';
import { yearSeries, surfaceSeries } from './stats';

function headerStyle(ws: ExcelJS.Worksheet, row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FFAAAAAA' } },
    };
  });
  row.height = 30;
  void ws;
}

function autoWidth(ws: ExcelJS.Worksheet) {
  ws.columns.forEach((col) => {
    if (!col) return;
    let maxLen = 10;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? '').length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(maxLen + 2, 40);
  });
}

function fillTransactionRows(ws: ExcelJS.Worksheet, transactions: DVFTransaction[], avecStatut: boolean) {
  const headers = [
    'Date mutation',
    'Valeur foncière (€)',
    'Adresse',
    'Commune',
    'Code postal',
    'Code dept',
    'Section cadastrale',
    'Parcelle',
    'Type local',
    'Surface bâtie (m²)',
    'Pièces princ.',
    'Nb lots',
    'Prix/m² (€)',
    'Typologie',
    'Distance (m)',
    'Nature mutation',
    'ID mutation',
    ...(avecStatut ? ['Statut', 'Raisons / flags'] : []),
  ];

  const headerRow = ws.addRow(headers);
  headerStyle(ws, headerRow);

  for (const t of transactions) {
    const row = ws.addRow([
      t.date_mutation,
      t.valeur_fonciere,
      t.adresse_complete,
      t.nom_commune,
      t.code_postal,
      t.code_departement,
      t.code_section_cadastrale,
      t.id_parcelle,
      t.type_local,
      t.surface_reelle_bati,
      t.nombre_pieces_principales,
      t.nombre_lots,
      t.prix_m2 ? Math.round(t.prix_m2) : null,
      t.typologie,
      t.distance_m !== null ? Math.round(t.distance_m) : null,
      t.nature_mutation,
      t.cle_mutation || t.id_mutation,
      ...(avecStatut ? [t.statut, t.raisons_flag.join(' | ')] : []),
    ]);

    if (avecStatut) {
      const statut = t.statut;
      const color = statut === 'exclue' ? 'FFFFDCDC' : statut === 'a_verifier' ? 'FFFFF3CD' : 'FFEBF7EB';
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
      });
    }

    row.height = 16;
  }

  autoWidth(ws);
}

// ── Onglet Comparatif 2024-2025 ───────────────────────────────────────────────

const comparisonName = 'Comparatif S1';
function colName(n:number):string {let name='';while(n){n--;name=String.fromCharCode(65+n%26)+name;n=Math.floor(n/26);}return name;}
function addComparatifSheet(wb: ExcelJS.Workbook, result:AnalysisResult, s1:boolean) {
  const years=yearSeries(result,s1);
  const ws=wb.addWorksheet(s1?comparisonName:'Comparatif annuel');
  const headers=['Typologie',...years.flatMap(y=>[`Nb ${y.year}`,`Prix moy. ${y.year} €/m²`]),...years.slice(1).map((y,i)=>`Évol. ${years[i].year}–${y.year}`)];
  headerStyle(ws,ws.addRow(headers));
  for (const [i,t] of (['T1','T2','T3','T4','T5+','Inconnu','TOTAL'] as (Typologie|'TOTAL')[]).entries()) {
    const rowIndex=i+2;
    const values=years.flatMap(y=>{
      const v=y.typologies.find(x=>x.typologie===t);
      return t==='TOTAL'?[y.total.count_retenues,y.total.count_retenues?y.total.prix_moyen_m2:null]:[v?.count??0,v?.prix_moyen_m2??null];
    });
    const row=ws.addRow([t,...values,...years.slice(1).map((_,j)=>{const a=colName(3+j*2)+rowIndex,b=colName(5+j*2)+rowIndex;return {formula:`IF(AND(ISNUMBER(${a}),ISNUMBER(${b}),${a}<>0),${b}/${a}-1,"")`};})]);
    for(let j=0;j<years.length;j++)row.getCell(3+2*j).numFmt='#,##0 "€/m²"';
    for(let j=0;j<years.length-1;j++)row.getCell(2+2*years.length+j).numFmt='0.0%';
    if(t==='TOTAL')row.font={bold:true};
  }
  ws.addRow([]);
  ws.addRow([s1?'S1 : janvier–juin de chaque année, dans les dates demandées.':'Période demandée entière ; 2026 est partielle (livraison au 30/06/2026).']);
  ws.addRow(['Source : DVF — data.gouv.fr']);
  autoWidth(ws);ws.views=[{state:'frozen',xSplit:1,ySplit:1}];
}

// ── Injection Open XML du graphique via JSZip ─────────────────────────────────

function buildChartXml(result:AnalysisResult): string {
  const years = yearSeries(result,true);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace
  xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:date1904 val="0"/>
  <c:lang val="fr-FR"/>
  <c:roundedCorners val="0"/>
  <c:chart>
    <c:title>
      <c:tx><c:rich>
        <a:bodyPr/><a:lstStyle/>
        <a:p>
          <a:pPr><a:defRPr b="1"/></a:pPr>
          <a:r>
            <a:rPr lang="fr-FR" b="1" sz="1100"/>
            <a:t>Prix moyen €/m² par typologie — premier semestre</a:t>
          </a:r>
        </a:p>
      </c:rich></c:tx>
      <c:overlay val="0"/>
    </c:title>
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      <c:barChart>
        <c:barDir val="col"/>
        <c:grouping val="clustered"/>
        <c:varyColors val="0"/>

        ${years.map((y,i)=>{
          const col=colName(3+i*2);
          const labels=['T1','T2','T3','T4','T5+','Inconnu','TOTAL'];
          const colors=['1E3A5F','C9A227','16866F','7C3AED','EA580C','64748B'];
          const cache=labels.map((t,j)=>{const v=t==='TOTAL'?(y.total.count_retenues?y.total.prix_moyen_m2:null):y.typologies.find(v=>v.typologie===t)?.prix_moyen_m2;return v==null?'':`<c:pt idx="${j}"><c:v>${v}</c:v></c:pt>`;}).join('');
          return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>
          <c:tx><c:strRef><c:f>'${comparisonName}'!$${col}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${y.year}</c:v></c:pt></c:strCache></c:strRef></c:tx>
          <c:spPr><a:solidFill><a:srgbClr val="${colors[i%colors.length]}"/></a:solidFill></c:spPr>
          <c:cat><c:strRef><c:f>'${comparisonName}'!$A$2:$A$8</c:f><c:strCache><c:ptCount val="7"/>${labels.map((t,j)=>`<c:pt idx="${j}"><c:v>${t}</c:v></c:pt>`).join('')}</c:strCache></c:strRef></c:cat>
          <c:val><c:numRef><c:f>'${comparisonName}'!$${col}$2:$${col}$8</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="7"/>${cache}</c:numCache></c:numRef></c:val></c:ser>`;
        }).join('')}
        <c:axId val="3141592"/>
        <c:axId val="3141593"/>
      </c:barChart>

      <c:catAx>
        <c:axId val="3141592"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="b"/>
        <c:numFmt formatCode="General" sourceLinked="0"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:spPr><a:ln><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr>
        <c:txPr><a:bodyPr/><a:lstStyle/>
          <a:p><a:pPr><a:defRPr lang="fr-FR" sz="900"/></a:pPr></a:p>
        </c:txPr>
        <c:crossAx val="3141593"/>
        <c:auto val="1"/>
        <c:lblAlgn val="ctr"/>
        <c:lblOffset val="100"/>
        <c:noMultiLvlLbl val="0"/>
      </c:catAx>

      <c:valAx>
        <c:axId val="3141593"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="l"/>
        <c:numFmt formatCode="#,##0" sourceLinked="0"/>
        <c:majorTickMark val="out"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:spPr><a:ln><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr>
        <c:txPr><a:bodyPr/><a:lstStyle/>
          <a:p><a:pPr><a:defRPr lang="fr-FR" sz="900"/></a:pPr></a:p>
        </c:txPr>
        <c:crossAx val="3141592"/>
        <c:crossBetween val="between"/>
      </c:valAx>
    </c:plotArea>

    <c:legend>
      <c:legendPos val="b"/>
      <c:overlay val="0"/>
      <c:txPr><a:bodyPr/><a:lstStyle/>
        <a:p><a:pPr><a:defRPr lang="fr-FR" sz="900"/></a:pPr></a:p>
      </c:txPr>
    </c:legend>
    <c:plotVisOnly val="1"/>
    <c:dispBlanksAs val="gap"/>
    <c:showDLblsOverMax val="0"/>
  </c:chart>
  <c:spPr>
    <a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>
    <a:ln w="9525"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln>
  </c:spPr>
</c:chartSpace>`;
}

function buildDrawingXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr
  xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart">
  <xdr:twoCellAnchor editAs="oneCell">
    <xdr:from>
      <xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff>
      <xdr:row>12</xdr:row><xdr:rowOff>0</xdr:rowOff>
    </xdr:from>
    <xdr:to>
      <xdr:col>11</xdr:col><xdr:colOff>0</xdr:colOff>
      <xdr:row>32</xdr:row><xdr:rowOff>0</xdr:rowOff>
    </xdr:to>
    <xdr:graphicFrame macro="">
      <xdr:nvGraphicFramePr>
        <xdr:cNvPr id="2" name="Graphique 1"/>
        <xdr:cNvGraphicFramePr/>
      </xdr:nvGraphicFramePr>
      <xdr:xfrm>
        <a:off x="0" y="0"/>
        <a:ext cx="0" cy="0"/>
      </xdr:xfrm>
      <a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
          <c:chart r:id="rId1"/>
        </a:graphicData>
      </a:graphic>
    </xdr:graphicFrame>
    <xdr:clientData/>
  </xdr:twoCellAnchor>
</xdr:wsDr>`;
}

const DRAWING_CHART_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1"
    Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart"
    Target="../charts/chart1.xml"/>
</Relationships>`;

const SHEET_DRAWING_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1"
    Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing"
    Target="../drawings/drawing1.xml"/>
</Relationships>`;

async function injectNativeChart(buffer: Buffer, result:AnalysisResult): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);

  // ── 1. Trouver le fichier worksheet de "Comparatif 2024-2025" ────────────────
  const wbXml = await zip.file('xl/workbook.xml')?.async('text') ?? '';
  // Extraire r:id de la feuille cible
  const sheetElt = wbXml.split('<sheet ').find((s) => s.includes('name="Comparatif S1"'));
  const rId = sheetElt?.match(/r:id="([^"]+)"/)?.[1];

  const relsXml = await zip.file('xl/_rels/workbook.xml.rels')?.async('text') ?? '';
  const target = rId
    ? relsXml.match(new RegExp(`Id="${rId}"[^>]*Target="([^"]+)"`))?.[1]
    : undefined;

  const sheetFile = target ? (target.startsWith('/') ? target.slice(1) : `xl/${target}`) : 'xl/worksheets/sheet7.xml';
  const sheetFileName = sheetFile.split('/').pop()!;

  // ── 2. Modifier le XML de la feuille : ajouter <drawing r:id="rId1"/> ────────
  let sheetXml = await zip.file(sheetFile)?.async('text') ?? '';

  // S'assurer que le namespace r: est déclaré
  if (!sheetXml.includes('xmlns:r=')) {
    sheetXml = sheetXml.replace(
      '<worksheet ',
      '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    );
  }
  // Injecter la référence au drawing juste avant </worksheet>
  sheetXml = sheetXml.replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>');
  zip.file(sheetFile, sheetXml);

  // ── 3. Ajouter les fichiers XML du graphique ──────────────────────────────────
  zip.file(`xl/worksheets/_rels/${sheetFileName}.rels`, SHEET_DRAWING_RELS);
  zip.file('xl/drawings/drawing1.xml', buildDrawingXml());
  zip.file('xl/drawings/_rels/drawing1.xml.rels', DRAWING_CHART_RELS);
  zip.file('xl/charts/chart1.xml', buildChartXml(result));

  // ── 4. Mettre à jour [Content_Types].xml ────────────────────────────────────
  let ct = await zip.file('[Content_Types].xml')?.async('text') ?? '';
  const insertBefore = '</Types>';
  const additions: string[] = [];
  if (!ct.includes('chart1.xml')) {
    additions.push(
      '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>'
    );
  }
  if (!ct.includes('drawing1.xml')) {
    additions.push(
      '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>'
    );
  }
  if (additions.length > 0) {
    ct = ct.replace(insertBefore, additions.join('\n') + '\n' + insertBefore);
    zip.file('[Content_Types].xml', ct);
  }

  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return Buffer.from(buf);
}

// ── Export principal ──────────────────────────────────────────────────────────

export async function generateExcel(result: AnalysisResult): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Analyse DVF';
  wb.created = new Date();

  // ── Onglet 1 : Transactions brutes ──────────────────────────────────────────
  const wsBrutes = wb.addWorksheet('Transactions brutes');
  fillTransactionRows(wsBrutes, result.transactions_brutes, true);

  // ── Onglet 2 : Transactions retenues ────────────────────────────────────────
  const wsRetenues = wb.addWorksheet('Transactions retenues');
  fillTransactionRows(wsRetenues, result.transactions_retenues, false);

  // ── Onglet 3 : Exclues & à vérifier ─────────────────────────────────────────
  const wsExclues = wb.addWorksheet('Exclues & à vérifier');
  fillTransactionRows(wsExclues, result.transactions_exclues_ou_a_verifier, true);

  // ── Onglet 4 : Synthèse globale ──────────────────────────────────────────────
  const wsSynthese = wb.addWorksheet('Synthèse globale');
  const s = result.stats;
  const synthRows: [string, string | number][] = [
    ['Adresse analysée', result.adresse_analysee],
    ['Commune', result.commune],
    ['Département', result.departement],
    ['Rayon retenu (m)', result.perimetre_m],
    ['Période analysée', `${result.date_debut} → ${result.date_fin}`],
    ['', ''],
    ['Transactions brutes', s.count_brutes],
    ['Transactions retenues', s.count_retenues],
    ['Transactions exclues', s.count_exclues],
    ['Transactions à vérifier', s.count_a_verifier],
    ['', ''],
    ['Prix moyen/m² (€)', s.prix_moyen_m2],
    ['Prix médian/m² (€)', s.prix_median_m2],
    ['Prix min/m² (€)', s.prix_min_m2],
    ['Prix max/m² (€)', s.prix_max_m2],
    ['Quartile bas (Q1) €/m²', s.quartile_bas],
    ['Quartile haut (Q3) €/m²', s.quartile_haut],
  ];
  if (result.avertissements.length > 0) {
    synthRows.push(['', '']);
    synthRows.push(['Avertissements', result.avertissements.join('\n')]);
  }
  for (const [label, val] of synthRows) {
    const row = wsSynthese.addRow([label, val]);
    if (label) row.getCell(1).font = { bold: true };
    row.height = 18;
  }
  wsSynthese.getColumn(1).width = 32;
  wsSynthese.getColumn(2).width = 50;

  // ── Onglet 5 : Prix par typologie ────────────────────────────────────────────
  const wsTypo = wb.addWorksheet('Prix par typologie');
  const typoHeaders = wsTypo.addRow([
    'Typologie', 'Nb transactions', 'Surface moy. (m²)',
    'Prix moy. €/m²', 'P10 €/m²', 'Q1 €/m²', 'Médiane €/m²', 'Q3 €/m²', 'P90 €/m²',
    'Min retenu €/m²', 'Max retenu €/m²',
  ]);
  headerStyle(wsTypo, typoHeaders);

  for (const t of result.stats_par_typologie) {
    wsTypo.addRow([
      t.typologie, t.count, t.surface_moyenne,
      t.prix_moyen_m2, t.p10_m2, t.q1_m2, t.prix_median_m2, t.q3_m2, t.p90_m2,
      t.min_m2, t.max_m2,
    ]).height = 16;
  }

  wsTypo.addRow([]);
  const noteRow = wsTypo.addRow([
    'Note méthodologique',
    'Les min/max retenus sont sensibles aux valeurs extrêmes. Les percentiles P10/P90 sont à privilégier pour lire la fourchette de marché.',
  ]);
  noteRow.height = 22;
  noteRow.getCell(1).font = { bold: true, italic: true, color: { argb: 'FF555555' }, size: 9 };
  noteRow.getCell(2).font = { italic: true, color: { argb: 'FF555555' }, size: 9 };

  autoWidth(wsTypo);

  // ── Onglet 6 : Périmètre & méthodologie ─────────────────────────────────────
  const wsMeta = wb.addWorksheet('Périmètre & méthodologie');
  const pc = result.perimetre_cadastral;
  const metaRows: [string, string | number][] = [
    ['Adresse analysée', result.adresse_analysee],
    ['Latitude', result.geocode.lat],
    ['Longitude', result.geocode.lon],
    ['Score géocodage', result.geocode.score],
    ['Source géocodage', 'Géoplateforme IGN / BAN (fallback)'],
    ['', ''],
    ['Parcelle cible', pc?.parcelle_cible?.id || result.cadastre?.id || 'Non disponible'],
    ['N° parcelle', pc?.parcelle_cible?.numero || result.cadastre?.numero || 'Non disponible'],
    ['Section cible (code)', pc?.section_cible_code || result.cadastre?.section || 'Non disponible'],
    ['Section cible (complète)', pc?.section_cible_complete || 'Non disponible'],
    ['Commune cible (INSEE)', pc?.code_commune_cible || 'Non disponible'],
    ['', ''],
  ];

  if (pc && !pc.fallback_haversine) {
    metaRows.push(['Méthode périmètre', 'Filtre cadastral — sections les plus proches détectées via DVF (rayon initial)']);
    metaRows.push(['Rayon de détection', `${result.perimetre_m} m — détection des sections candidates`]);
    metaRows.push(['Distance max section', `${pc.distance_max_section_m} m — seuil d'inclusion automatique des voisines`]);
    metaRows.push(['Filtre final', result.parametres?.mode_perimetre==='mixte' ? 'Sections retenues ET rayon strict' : 'id_parcelle.slice(0,10) dans la liste des sections retenues']);
    metaRows.push(['', '']);

    const communesIncluesSet = new Set(pc.communes_incluses.map((c) => c.code));
    metaRows.push(['Communes candidates (rayon)', `${pc.communes_candidates.length} commune(s) détectée(s)`]);
    for (const c of pc.communes_candidates) {
      const incluse = communesIncluesSet.has(c.code);
      const label = c.nom !== c.code ? `${c.nom} (${c.code})` : c.code;
      metaRows.push([`  ${incluse ? '✓' : '✗'} ${label}`, incluse ? 'Incluse' : 'Non retenue']);
    }
    metaRows.push(['Communes incluses', pc.communes_incluses.map((c) => c.nom !== c.code ? `${c.nom} (${c.code})` : c.code).join(', ')]);
    if (pc.communes_exclues_du_rayon.length > 0) {
      metaRows.push(['Communes non retenues (dans rayon)', pc.communes_exclues_du_rayon.join(', ')]);
    }
    metaRows.push(['', '']);

    metaRows.push(['Sections retenues', pc.sections_autorisees.length.toString()]);
    for (const sec of pc.sections_autorisees) {
      const commune = sec.nom_commune !== sec.code_commune ? `${sec.nom_commune} (${sec.code_commune})` : sec.code_commune;
      metaRows.push([
        `  ✓ Section ${sec.section_complete}`,
        `${sec.raison} — ${commune} — dist. min ${sec.distance_min_m} m — ${sec.nb_transactions} tx DVF`,
      ]);
    }
    if (pc.sections_candidates_exclues.length > 0) {
      metaRows.push(['', '']);
      metaRows.push(['Sections candidates non retenues', pc.sections_candidates_exclues.length.toString()]);
      for (const sec of pc.sections_candidates_exclues) {
        const commune = sec.nom_commune !== sec.code_commune ? `${sec.nom_commune} (${sec.code_commune})` : sec.code_commune;
        metaRows.push([
          `  ✗ Section ${sec.section_complete}`,
          `${sec.raison_exclusion} — ${commune} — dist. min ${sec.distance_min_m} m — ${sec.nb_transactions} tx DVF`,
        ]);
      }
    }
  } else {
    metaRows.push(['Méthode périmètre', `Rayon géographique ${result.perimetre_m} m (Haversine)`]);
  }

  metaRows.push(['', '']);
  metaRows.push(['Source DVF', 'data.gouv.fr – Geo-DVF par millésime, export tabulaire filtré par département']);
  metaRows.push(['URL source', 'https://tabular-api.data.gouv.fr/api/resources/{ressource}/data/csv/?code_departement__exact={dept}']);
  metaRows.push(['Filtrage appartements', 'type_local = "Appartement"']);
  metaRows.push(['Seuil prix aberrant bas', `${result.parametres?.prix_min_m2 ?? 4000} €/m²`]);
  metaRows.push(['Seuil prix aberrant haut', `${result.parametres?.prix_max_m2 ?? 22000} €/m²`]);

  metaRows.push(['Mode demandé',result.parametres?.mode_perimetre||'cadastre']);
  metaRows.push(['Départements analysés',result.departements_analyses?.join(', ')||result.departement]);
  metaRows.push(['Surface min/max',`${result.parametres?.surface_min??0} / ${result.parametres?.surface_max??10000} m²`]);
  for(const w of result.avertissements)metaRows.push(['Avertissement',w]);
  if (result.annees_manquantes.length > 0) {
    metaRows.push(['Années sans données', result.annees_manquantes.join(', ')]);
  }
  for (const [label, val] of metaRows) {
    const row = wsMeta.addRow([label, val]);
    if (label) row.getCell(1).font = { bold: true };
    row.height = 18;
  }
  wsMeta.getColumn(1).width = 35;
  wsMeta.getColumn(2).width = 80;

  // ── Onglet 7 : Comparatif 2024-2025 ─────────────────────────────────────────
  addComparatifSheet(wb,result,true);
  addComparatifSheet(wb,result,false);
  const wsSurface=wb.addWorksheet('Tranches de surface');
  headerStyle(wsSurface,wsSurface.addRow(['Surface','Nb transactions','Moy. €/m²','Médiane €/m²','Q1','Q3']));
  for(const s of surfaceSeries(result.transactions_retenues))wsSurface.addRow([s.label,s.count_retenues,s.count_retenues?s.prix_moyen_m2:null,s.count_retenues?s.prix_median_m2:null,s.count_retenues?s.quartile_bas:null,s.count_retenues?s.quartile_haut:null]);
  autoWidth(wsSurface);

  // ── Génération du buffer ExcelJS puis injection du graphique natif ───────────
  const rawBuf = Buffer.from(await wb.xlsx.writeBuffer());
  return injectNativeChart(rawBuf,result);
}

