const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

// Acorda a API (plano gratuito dorme apos 15 min) enquanto a pessoa esta na
// tela de login: quando ela entra, o servidor ja respondeu e o painel carrega rapido.
let apiAcordada = false;
export function acordarApi() {
  if (apiAcordada) return;
  apiAcordada = true;
  fetch(`${API_URL}/health`).catch(() => undefined);
}

export interface Empresa {
  demo?: boolean;
  tipo?: string;
  id: string;
  slug: string;
  nome_exibicao: string;
  imagem_url: string | null;
  cor_primaria: string | null;
  cor_secundaria: string | null;
  plano: string;
  whatsapp_telefone?: string | null;
  bloqueada?: boolean;
  lembrete_1_dia_ativo?: boolean;
  lembrete_manha_ativo?: boolean;
}

export interface UsoWhatsapp {
  mes: string;
  total_enviadas: number;
  por_tipo: Record<string, number>;
  servico_enviadas: number;
  utilidade_enviadas: number;
  gratuitas_estimadas: number;
  pagas_estimadas: number;
  custo_estimado_total: number;
  limite_gratis: number;
  preco_utilidade: number;
  preco_servico: number;
  /** Custo real do mês (só entregues confirmadas pela Meta). */
  custo_real_total: number | null;
  entregues_total: number;
  fechamento: {
    mes: string;
    servico_total: number;
    servico_gratis: number;
    servico_pagas: number;
    utilidade_total: number;
    total_pagas: number;
    custo_total: number;
  } | null;
}

export interface WhatsappInfo {
  whatsapp_telefone: string | null;
  plano: string;
  plano_nome: string;
  lembretes_permitidos: boolean;
  lembrete_1_dia_ativo: boolean;
  lembrete_manha_ativo: boolean;
  whatsapp_modo?: string;
  conexao: { status: string; provedor: string } | null;
}

export type StatusPagamento = 'aguardando_pagamento' | 'aguardando_confirmacao' | 'confirmado' | 'recusado';

export interface MesAssinatura {
  competencia: string;
  mes: string;
  status: 'aguardando_pagamento' | 'aguardando_confirmacao' | 'confirmado' | 'recusado' | 'a_vencer';
  valor: number;
  valor_plano: number;
  valor_whatsapp: number;
  pago_em: string | null;
  observacao: string | null;
  adiantado: boolean;
}

export interface PagamentoInfo {
  situacao?: 'teste' | 'em_dia' | 'pendente' | 'aguardando_confirmacao' | 'bloqueada';
  bloqueada?: boolean;
  bloqueio_manual?: boolean;
  teste_meses?: number;
  teste_ate?: string | null;
  primeiro_mes_pago?: string;
  vencimento?: string | null;
  tolerancia_ate?: string | null;
  plano: string;
  plano_nome: string;
  valor_mensal: number;
  valor_plano: number;
  valor_whatsapp: number;
  valor_site?: number;
  valor_ia?: number;
  valor_dominio?: number;
  site_ativo?: boolean;
  valor_total: number;
  whatsapp_detalhes: {
    mes_referencia?: string;
    mensagens_pagas?: number;
    total_pagas?: number;
    servico_total?: number;
    utilidade_total?: number;
    custo_total?: number;
    fechamento_pendente?: boolean;
  };
  pagamento: {
    id: string;
    competencia: string;
    valor: number;
    valor_plano: number | null;
    valor_whatsapp: number;
    status: StatusPagamento;
    comprovante_path: string | null;
    pago_em: string | null;
    confirmado_em: string | null;
    observacao: string | null;
  } | null;
  mes_escolhido?: string;
  meses?: MesAssinatura[];
  limite_absorcao_whatsapp_teste?: number;
  recebedor: {
    nome_recebedor: string | null;
    pix_qr_code_url: string | null;
    pix_copia_cola: string | null;
    valor_fixo?: boolean;
  };
}

export interface Notificacao {
  id: string;
  tipo: string;
  titulo: string;
  mensagem: string;
  lida: boolean;
  criado_em: string;
}

export interface Cliente {
  id: string;
  nome: string;
  telefone: string;
  empresa_id: string;
}

export interface Profissional {
  id: string;
  nome: string;
  foto_url: string | null;
  especialidade: string | null;
  descricao?: string | null;
  ativo?: boolean;
}

export interface Servico {
  id: string;
  nome: string;
  descricao: string | null;
  foto_url: string | null;
  preco: number;
  duracao_minutos: number;
  ativo?: boolean;
  vagas?: number;
  aula_regular?: boolean;
  profissional_servicos?: Array<{ profissional_id: string; preco: number | null; duracao_minutos: number | null }>;
  servico_produtos?: Array<{ produto_id: string; quantidade: number }>;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, 'Não foi possível falar com a API. Verifique se ela está rodando.');
  }
  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  if (!res.ok) throw new ApiError(res.status, String(data?.erro ?? 'Erro inesperado'));
  return data as T;
}

/** Envio de arquivo (FormData) — sem Content-Type JSON. */
export async function apiForm<T>(path: string, form: FormData, token?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: 'POST', body: form, headers });
  } catch {
    throw new ApiError(0, 'Não foi possível falar com a API. Verifique se ela está rodando.');
  }
  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  if (!res.ok) throw new ApiError(res.status, String(data?.erro ?? 'Erro inesperado'));
  return data as T;
}

export function mascaraTelefone(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, '');
}

export function formatarPreco(valor: number | string): string {
  return Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Identidade visual da empresa guardada no aparelho, pra tela já abrir na cor certa sem esperar a API. */
export interface BrandingEmpresa {
  nome_exibicao: string;
  imagem_url: string | null;
  cor_primaria: string | null;
  cor_secundaria: string | null;
}

export function lerBrandingCache(slug: string): BrandingEmpresa | null {
  try {
    const bruto = localStorage.getItem(`plinweb-branding-${slug}`);
    return bruto ? (JSON.parse(bruto) as BrandingEmpresa) : null;
  } catch {
    return null;
  }
}

export function salvarBrandingCache(slug: string, dados: BrandingEmpresa): void {
  try {
    localStorage.setItem(`plinweb-branding-${slug}`, JSON.stringify(dados));
  } catch {
    // sem cache, a tela só espera a API como antes
  }
}

export function formatarDataHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function formatarHora(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function chaveCliente(slug: string): string {
  return `agendify:${slug}:cliente`;
}

// Cache das abas do cliente (Produtos / Agendamentos): depois do login tudo
// pre-carrega e fica salvo no aparelho; trocar de aba abre instantaneo e a
// atualizacao acontece em segundo plano.
export function lerCacheAba<T>(slug: string, aba: string): T | null {
  try {
    const bruto = localStorage.getItem(`plinweb-aba-${slug}-${aba}`);
    return bruto ? (JSON.parse(bruto) as T) : null;
  } catch { return null; }
}

export function salvarCacheAba(slug: string, aba: string, dados: unknown): void {
  try { localStorage.setItem(`plinweb-aba-${slug}-${aba}`, JSON.stringify(dados)); } catch { /* cache opcional */ }
}

export function preCarregarServicos(slug: string, profissionais: Array<{ id: string }>): void {
  for (const p of profissionais) {
    api(`/api/${slug}/servicos?profissional_id=${p.id}`)
      .then((r) => salvarCacheAba(slug, `servicos-${p.id}`, r))
      .catch(() => undefined);
  }
}

export function preCarregarAbasCliente(slug: string): void {
  api(`/api/${slug}/produtos`)
    .then((r) => salvarCacheAba(slug, 'produtos', r))
    .catch(() => undefined);
  try {
    const bruto = localStorage.getItem(chaveCliente(slug));
    if (bruto) {
      const cliente = JSON.parse(bruto) as { telefone?: string };
      const tel = (cliente.telefone ?? '').replace(/\D/g, '');
      if (tel) {
        api(`/api/${slug}/meus-agendamentos?telefone=${encodeURIComponent(tel)}`)
          .then((r) => salvarCacheAba(slug, 'agendamentos', r))
          .catch(() => undefined);
      }
    }
  } catch { /* pre-carga opcional */ }
}
export function chaveSelecao(slug: string): string {
  return `agendify:${slug}:selecao`;
}
export function chaveAdmin(slug: string): string {
  return `agendify:admin:${slug}`;
}
export function chaveMaster(): string {
  return 'agendify:master';
}

export const ROTULO_STATUS_PAGAMENTO: Record<string, string> = {
  aguardando_pagamento: 'Aguardando pagamento',
  aguardando_confirmacao: 'Aguardando confirmação',
  confirmado: 'Pagamento confirmado',
  recusado: 'Pagamento recusado',
};

export function aplicarCores(empresa: { cor_primaria: string | null; cor_secundaria: string | null } | null): void {
  if (empresa?.cor_primaria) document.documentElement.style.setProperty('--cor-primaria', empresa.cor_primaria);
  if (empresa?.cor_secundaria) document.documentElement.style.setProperty('--cor-secundaria', empresa.cor_secundaria);
}
