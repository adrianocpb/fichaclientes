import ExcelJS from 'exceljs';
import type { Color } from './colors.js';
import type { ClientSummary, IndicatorDef } from './summary.js';

/** Mesmas cores do painel: fundo claro com texto escuro da mesma cor. */
const FILL: Record<Color, [bg: string, fg: string]> = {
  verde: ['E2F4E8', '136B34'],
  amarelo: ['FDF0D2', '6E4700'],
  vermelho: ['FDE6E3', '9E1C13'],
  azul: ['E5EDFB', '1D4396'],
  neutro: ['EEF1F4', '56606B'],
};
const HEALTH: Record<Color, string> = { vermelho: 'Agir agora', amarelo: 'Atenção', verde: 'Tranquilo', azul: '—', neutro: 'Sem dados' };

type Cell = { value: string | number | null; color?: Color; link?: string };

/** Planilha da carteira, na ordem recebida (a mesma do painel filtrado). */
export async function carteiraWorkbook(clients: ClientSummary[], indicators: IndicatorDef[], baseUrl: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Carteira', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  const inds = indicators.filter((i) => i.active);

  // Uma coluna por empresa que tem pesquisa (NPS RC, NPS DPI, Pós-venda RC…), na ordem das empresas.
  const codesOf = (pick: (c: ClientSummary) => { company_code: string | null }[]) => [...new Set(clients.flatMap((c) => pick(c).map((x) => x.company_code ?? '—')))];
  const npsCodes = codesOf((c) => c.nps_by_company);
  const posCodes = codesOf((c) => c.pos_by_company);
  const header = [
    'Cliente',
    'Código PAM',
    'Saúde',
    'Sinais de saída',
    'Empresas',
    ...npsCodes.map((code) => `NPS ${code} (média)`),
    ...posCodes.map((code) => `Pós-venda ${code} (última)`),
    ...inds.map((i) => i.name),
    'Ficha preenchida',
    'Razões sociais',
    'Link da ficha',
  ];
  ws.addRow(header);
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).alignment = { vertical: 'middle', wrapText: true };

  for (const c of clients) {
    const pct = c.completeness.total ? c.completeness.filled / c.completeness.total : 1;
    const link = `${baseUrl}/ficha/${c.id}`;
    const cells: Cell[] = [
      { value: c.name },
      { value: c.pam_code },
      { value: HEALTH[c.health], color: c.health },
      { value: c.signals_count, color: c.signals_color },
      { value: c.companies.map((co) => co.code).join(' · ') || null },
      ...npsCodes.map((code): Cell => {
        const x = c.nps_by_company.find((n) => (n.company_code ?? '—') === code);
        return { value: x?.average ?? null, color: x?.color ?? 'neutro' };
      }),
      ...posCodes.map((code): Cell => {
        const x = c.pos_by_company.find((n) => (n.company_code ?? '—') === code);
        return { value: x?.last_score ?? null, color: x?.color ?? 'neutro' };
      }),
      ...inds.map((i): Cell => {
        const v = c.values[String(i.id)];
        if (i.kind === 'text') return { value: v?.text ?? null };
        const label = v?.label ? (v.text ? `${v.label}: ${v.text}` : v.label) : null;
        return { value: label, color: v?.color ?? 'neutro' };
      }),
      { value: pct, color: pct >= 1 ? 'verde' : pct >= 0.6 ? 'amarelo' : 'vermelho' },
      { value: c.aliases.map((a) => a.name).join('; ') || null },
      { value: link, link },
    ];
    const row = ws.addRow(cells.map((x) => (x.link ? { text: x.value as string, hyperlink: x.link } : x.value)));
    cells.forEach((x, i) => {
      const cell = row.getCell(i + 1);
      if (x.color) {
        const [bg, fg] = FILL[x.color];
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${bg}` } };
        cell.font = { color: { argb: `FF${fg}` }, bold: x.color !== 'azul' && x.color !== 'neutro' };
      }
      if (x.link) cell.font = { color: { argb: 'FF1F5FD1' }, underline: true };
    });
  }

  const pctCol = header.indexOf('Ficha preenchida') + 1;
  ws.getColumn(pctCol).numFmt = '0%';
  header.forEach((h, i) => h.startsWith('NPS ') && (ws.getColumn(i + 1).numFmt = '0.0'));
  ws.columns.forEach((col, i) => {
    col.width = i === 0 ? 34 : header[i] === 'Razões sociais' ? 50 : header[i] === 'Link da ficha' ? 40 : Math.max(12, Math.min(28, header[i].length + 2));
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
