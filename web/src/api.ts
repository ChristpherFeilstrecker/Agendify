const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

export interface Empresa {
  id: string;
  slug: string;
  nome_exibicao: string;
  imagem_url: string | null;
  cor_primaria: string | null;
  cor_secundaria: string | null;
  plano: string;
  whatsapp_telefone?: string | null;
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

export function formatarDataHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function formatarHora(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function chaveCliente(slug: string): string {
  return `agendify:${slug}:cliente`;
}
export function chaveSelecao(slug: string): string {
  return `agendify:${slug}:selecao`;
}
export function chaveAdmin(slug: string): string {
  return `agendify:admin:${slug}`;
}

export function aplicarCores(empresa: Empresa | null): void {
  if (empresa?.cor_primaria) document.documentElement.style.setProperty('--cor-primaria', empresa.cor_primaria);
  if (empresa?.cor_secundaria) document.documentElement.style.setProperty('--cor-secundaria', empresa.cor_secundaria);
}
