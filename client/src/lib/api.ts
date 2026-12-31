export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(`/api${url}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/')) window.dispatchEvent(new Event('auth:expired'));
    throw new ApiError(res.status, data.error ?? `Erro ${res.status}`);
  }
  return data as T;
}

/** Baixa um arquivo gerado pela API (POST com JSON) e dispara o download no navegador. */
async function download(url: string, body: unknown, fallbackName: string) {
  const res = await fetch(`/api${url}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.error ?? `Erro ${res.status}`);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName;
  const href = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  del: <T>(url: string) => request<T>('DELETE', url),
  upload: <T>(url: string, form: FormData) => request<T>('POST', url, form),
  download,
};

// ---------- Tipos ----------
export type Role = 'admin' | 'gestor' | 'colaborador';
export type Color = 'verde' | 'amarelo' | 'vermelho' | 'azul' | 'neutro';

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
}

export interface Option {
  id: number;
  indicator_id: number;
  label: string;
  description: string | null;
  interpretation: string | null;
  color: Color;
  position: number;
  active: number;
}

export interface Indicator {
  id: number;
  key: string;
  name: string;
  kind: 'options' | 'options_text' | 'text';
  source: 'equipe' | 'segmentacao';
  help: string | null;
  counts_for_completeness: number;
  in_health: number;
  position: number;
  active: number;
  options: Option[];
}

export interface Value {
  option_id: number | null;
  label: string | null;
  color: Color;
  text: string | null;
  updated_at: string;
  updated_by_name: string | null;
}

export interface Score {
  year: number;
  average: number;
  count: number;
  color: Color;
  class: 'promotor' | 'neutro' | 'detrator';
}

export interface Company {
  id: number;
  code: string;
  name: string;
  keywords?: string;
  active?: number;
}

export interface CompanyScore extends Score {
  company_id: number | null;
  company_code: string | null;
  company_name: string | null;
}
export interface PosVendaScore extends CompanyScore {
  last_score: number | null;
  last_date: string | null;
}

/** Uma resposta completa de pesquisa, com as perguntas (janela da nota). */
export interface SurveyAnswer {
  kind: 'nota' | 'texto' | 'etiqueta';
  question: string;
  score: number | null;
  answer: string | null;
}
export interface SurveyResponse {
  id: number;
  respondent_company: string;
  respondent_name: string | null;
  responded_at: string;
  year: number;
  score: number | null;
  comment: string | null;
  survey_name: string;
  answers: SurveyAnswer[];
}

export interface ClientSummary {
  id: number;
  name: string;
  pam_code: string | null;
  /** Grupo de empresas (filiais): só para navegar; as notas são de cada ficha. */
  group_id: number | null;
  group_name: string | null;
  active: number;
  origin: 'manual' | 'importacao';
  client_since: string | null;
  companies: Company[];
  aliases: { id: number; name: string }[];
  values: Record<string, Value>;
  /** NPS do ano por empresa; `nps` é a pior (conta na saúde e na ordenação). */
  nps_by_company: CompanyScore[];
  nps: CompanyScore | null;
  /** Última nota de pós-venda por empresa; `pos_venda` é a pior. */
  pos_by_company: PosVendaScore[];
  pos_venda: PosVendaScore | null;
  signals_count: number;
  signals_color: Color;
  health: Color;
  completeness: { filled: number; total: number; missing: string[] };
}

export interface ClientList {
  nps_year: number;
  portfolio_nps: { nps: number | null; responses: number };
  clients: ClientSummary[];
}

export interface ResponseRow {
  id: number;
  respondent_company: string;
  respondent_name: string | null;
  responded_at: string;
  year: number;
  score: number | null;
  scale_max: number;
  comment: string | null;
  survey_name: string;
  kind: 'nps' | 'pos_venda';
  company_code: string | null;
}

export interface SignalRow {
  id: number;
  label: string;
  interpretation: string | null;
  note: string | null;
  marked_at: string | null;
  marked_by_name: string | null;
  marked: number;
}

export interface LogRow {
  id: number;
  field: string;
  from_value: string | null;
  to_value: string | null;
  reason: string | null;
  user_name: string | null;
  created_at: string;
}

/** Outra empresa do mesmo grupo, com a sua saúde e as suas notas (card na ficha). */
export interface GroupMember {
  id: number;
  name: string;
  active: number;
  health: Color;
  nps: CompanyScore | null;
  nps_by_company: CompanyScore[];
  pos_venda: PosVendaScore | null;
  pos_by_company: PosVendaScore[];
  signals_count: number;
  signals_color: Color;
}

export interface Group {
  id: number;
  name: string;
  clients: number;
}

export interface ClientDetail extends ClientSummary {
  group_members: GroupMember[];
  responses: ResponseRow[];
  signals: SignalRow[];
  log: LogRow[];
  indicators: Indicator[];
  can_edit: boolean;
}

export interface Settings {
  score_green_min: string;
  score_amber_min: string;
  signals_amber: string;
  signals_red: string;
}

// ---------- Particularidades (checklist) ----------
export type ChecklistKind = 'texto' | 'longo' | 'opcao' | 'acesso';
export interface ChecklistItem {
  key: string;
  label: string;
  kind: ChecklistKind;
  options?: string[];
  hint?: string;
}
export interface ChecklistSection {
  key: string;
  title: string;
  description?: string;
  items: ChecklistItem[];
}
export interface ChecklistAnswer {
  value: string | null;
  note: string | null;
  not_applicable: boolean;
  updated_by_name: string | null;
  updated_at: string;
}
export interface Particularidades {
  sections: ChecklistSection[];
  answers: Record<string, ChecklistAnswer>;
}
