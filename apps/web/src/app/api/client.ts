// Cliente HTTP escrito à mão sobre os tipos gerados em src/lib/api/schema.ts.
// Base vazia = mesma origem: em dev/preview o Vite repassa /api e /health para a API.
import type {
  AccountOut,
  AlertOut,
  BudgetReportOut,
  FinanceGetBudgetsQuery,
  FinanceGetSummaryQuery,
  ImportBatchCreatedOut,
  PageAlertOut,
  ProjectionOut,
  SummaryOut,
  AccountUpdate,
  ErrorResponse,
  ExplainRequest,
  ExplainResponse,
  FinanceListTransactionsQuery,
  HealthResponse,
  ImportBatchOut,
  PageAccountOut,
  PageCategoryOut,
  PageImportBatchSummaryOut,
  PageTransactionOut,
  RadarOut,
  ForecastsOut,
  WeeklyNewsOut,
  TransactionOut,
} from '../../lib/api/schema';
import { t } from '../i18n';

const BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/** Erro no envelope do backend: {"error": {"code", "message", "details"}}. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// boolean entra desde o filtro is_recurring da #44; String(false) vira "false", que o FastAPI aceita.
type Query = Record<string, string | number | boolean | null | undefined>;

function buildUrl(path: string, query?: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    // Filtro vazio é omitido: a API trata ausência como "sem filtro".
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return `${BASE_URL}${path}${qs ? `?${qs}` : ''}`;
}

/*
 * Perfil da demonstração: cada perfil é um cliente fictício com histórico próprio na API
 * (core/demo_profiles.py). Sem perfil, a API usa o usuário demo padrão, o da importação ao vivo.
 */
const PROFILE_HEADER = 'X-Valyra-Profile';
let demoProfile: string | null = null;

/** Troca o cliente da demo; o cache é limpo para nenhuma tela mostrar dado do perfil anterior. */
export function setApiProfile(profileId: string | null) {
  if (profileId === demoProfile) return;
  demoProfile = profileId;
  clearApiCache();
}

async function send<T>(method: string, url: string, init: { json?: unknown; body?: BodyInit; signal?: AbortSignal }): Promise<T> {
  let response: Response;
  const headers: Record<string, string> = {};
  if (init.json !== undefined) headers['Content-Type'] = 'application/json';
  if (demoProfile && !url.endsWith('/health')) headers[PROFILE_HEADER] = demoProfile;
  try {
    response = await fetch(url, {
      method,
      signal: init.signal,
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK_ERROR', t('Não foi possível falar com a API. Ela está rodando?'));
  }
  const text = await response.text();
  const data: unknown = text ? safeJson(text) : null;
  if (!response.ok) {
    const envelope = data as Partial<ErrorResponse> | null;
    const err = envelope?.error;
    throw new ApiError(response.status, err?.code ?? 'HTTP_ERROR', err?.message ?? t('Erro HTTP {status}', { status: response.status }), err?.details ?? {});
  }
  return data as T;
}

/*
 * Leituras repetidas viram uma só requisição. Várias peças da Central pedem o mesmo dado
 * ao mesmo tempo (orçamento, alertas, resumo); com a API gratuita acordando devagar, cada
 * GET a menos conta. Regras: GET idêntico em andamento é compartilhado; resposta de sucesso
 * vale por alguns segundos; erro nunca fica guardado; qualquer escrita limpa tudo, para a
 * tela nunca mostrar dado anterior a uma alteração feita pela própria pessoa.
 */
const FRESH_MS = 4_000;
const inflight = new Map<string, Promise<unknown>>();
const fresh = new Map<string, { at: number; data: unknown }>();

export function clearApiCache() {
  inflight.clear();
  fresh.clear();
}

/** Espera a promessa compartilhada, mas respeita o cancelamento de quem chamou. */
function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (v) => { signal.removeEventListener('abort', onAbort); resolve(v); },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e); },
    );
  });
}

async function request<T>(method: string, path: string, init: { query?: Query; json?: unknown; body?: BodyInit; signal?: AbortSignal } = {}): Promise<T> {
  const url = buildUrl(path, init.query);
  if (method !== 'GET') {
    clearApiCache();
    try {
      return await send<T>(method, url, init);
    } finally {
      // Limpa de novo: uma leitura iniciada durante a escrita pode ter trazido o dado antigo.
      clearApiCache();
    }
  }
  // O indicador da API precisa de uma checagem real a cada vez: só compartilha o que está em voo.
  const cacheable = path !== '/health';
  // A chave inclui o perfil: a mesma URL devolve dados de clientes diferentes.
  const key = `${demoProfile ?? ''} ${url}`;
  const hit = cacheable ? fresh.get(key) : undefined;
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.data as T;
  let shared = inflight.get(key) as Promise<T> | undefined;
  if (!shared) {
    shared = send<T>('GET', url, {});
    inflight.set(key, shared);
    shared.then(
      (data) => { if (inflight.get(key) === shared) { inflight.delete(key); if (cacheable) fresh.set(key, { at: Date.now(), data }); } },
      () => { if (inflight.get(key) === shared) inflight.delete(key); },
    );
  }
  return withAbort(shared, init.signal);
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

const id = encodeURIComponent;

export const api = {
  health: (signal?: AbortSignal) => request<HealthResponse>('GET', '/health', { signal }),

  listAccounts: (signal?: AbortSignal) =>
    request<PageAccountOut>('GET', '/api/v1/finance/accounts', { query: { limit: 200 }, signal }),

  updateAccount: (accountId: string, body: AccountUpdate) =>
    request<AccountOut>('PATCH', `/api/v1/finance/accounts/${id(accountId)}`, { json: body }),

  listCategories: (signal?: AbortSignal) =>
    request<PageCategoryOut>('GET', '/api/v1/finance/categories', { query: { limit: 200 }, signal }),

  listTransactions: (query: FinanceListTransactionsQuery, signal?: AbortSignal) =>
    request<PageTransactionOut>('GET', '/api/v1/finance/transactions', { query, signal }),

  updateTransactionCategory: (transactionId: string, categoryId: string) =>
    request<TransactionOut>('PATCH', `/api/v1/finance/transactions/${id(transactionId)}`, { json: { category_id: categoryId } }),

  listImportBatches: (query: { limit?: number; offset?: number } = {}, signal?: AbortSignal) =>
    request<PageImportBatchSummaryOut>('GET', '/api/v1/finance/import-batches', { query, signal }),

  getImportBatch: (batchId: string, signal?: AbortSignal) =>
    request<ImportBatchOut>('GET', `/api/v1/finance/import-batches/${id(batchId)}`, { signal }),

  importCsv: (accountId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<ImportBatchCreatedOut>('POST', `/api/v1/finance/accounts/${id(accountId)}/import-batches`, { body: form });
  },

  getSummary: (query: FinanceGetSummaryQuery, signal?: AbortSignal) =>
    request<SummaryOut>('GET', '/api/v1/finance/summary', { query, signal }),

  getProjection: (accountId: string, days: number, signal?: AbortSignal) =>
    request<ProjectionOut>('GET', `/api/v1/finance/accounts/${id(accountId)}/projection`, { query: { days }, signal }),

  getBudgets: (query: FinanceGetBudgetsQuery, signal?: AbortSignal) =>
    request<BudgetReportOut>('GET', '/api/v1/finance/budgets', { query, signal }),

  setBudget: (categoryId: string, limitCents: number) =>
    request<BudgetReportOut>('PUT', `/api/v1/finance/budgets/${id(categoryId)}`, { json: { limit_cents: limitCents } }),

  deleteBudget: (categoryId: string) =>
    request<null>('DELETE', `/api/v1/finance/budgets/${id(categoryId)}`),

  listAlerts: (signal?: AbortSignal) =>
    request<PageAlertOut>('GET', '/api/v1/alerts', { query: { limit: 200 }, signal }),

  explain: (body: ExplainRequest, signal?: AbortSignal) =>
    request<ExplainResponse>('POST', '/api/v1/ai/explain', { json: body, signal }),

  // Sem as_of a API usa o instante atual; com as_of, só o publicado até ele (ADR-0012).
  getAlphaRadar: (asOf?: string, signal?: AbortSignal) =>
    request<RadarOut>('GET', '/api/v1/alpha/radar', { query: { as_of: asOf }, signal }),

  // Previsões por perfil (ADR-0016): calculadas em código na API; sem perfil, o conjunto padrão.
  getForecasts: (profile?: ForecastsOut['profile'], asOf?: string, signal?: AbortSignal) =>
    request<ForecastsOut>('GET', '/api/v1/alpha/forecasts', { query: { profile, as_of: asOf }, signal }),

  // Relatório semanal de notícias (proposta da ADR-0013): 7 dias até o corte.
  getWeeklyNews: (asOf?: string, signal?: AbortSignal) =>
    request<WeeklyNewsOut>('GET', '/api/v1/alpha/news/weekly', { query: { as_of: asOf }, signal }),

  markAlertRead: (alertId: string) =>
    request<AlertOut>('PATCH', `/api/v1/alerts/${id(alertId)}`, { json: { status: 'read' } }),
};

/** Mensagens para códigos conhecidos do backend (traduzidas por t); demais usam a mensagem da API. */
const MESSAGES: Record<string, string> = {
  FILE_TOO_LARGE: 'O arquivo passa do limite de 1 MiB.',
  CSV_ENCODING: 'O arquivo precisa estar em UTF-8.',
  CSV_MISSING_COLUMNS: 'O cabeçalho deve ter as colunas date, description e amount.',
  CSV_TOO_MANY_ROWS: 'O arquivo tem mais de 5000 linhas de dados.',
  ACCOUNT_NOT_FOUND: 'Conta não encontrada.',
  CATEGORY_KIND_MISMATCH: 'Essa categoria não combina com o tipo da transação (entrada ou saída).',
  TRANSACTION_NOT_FOUND: 'Transação não encontrada.',
  CATEGORY_NOT_FOUND: 'Categoria não encontrada.',
  ALERT_NOT_FOUND: 'Alerta não encontrado.',
  BUDGET_NOT_FOUND: 'Essa categoria não tem limite definido.',
  BALANCE_UNAVAILABLE: 'O saldo de referência da conta é posterior a hoje. Ajuste a data do saldo na visão geral para calcular a projeção.',
};

export function describeError(error: unknown): string {
  if (error instanceof ApiError) return t(MESSAGES[error.code] ?? error.message);
  return t('Algo deu errado. Tente novamente.');
}
