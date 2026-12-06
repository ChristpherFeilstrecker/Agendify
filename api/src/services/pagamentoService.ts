import { planoDe } from '../config/planos';
import { db, type Empresa } from './empresaService';

export interface PlataformaConfig {
  id: number;
  nome_recebedor: string | null;
  email: string | null;
  whatsapp_telefone: string | null;
  pix_qr_code_url: string | null;
  pix_copia_cola: string | null;
  atualizado_em: string;
}

export interface PagamentoAssinatura {
  id: string;
  empresa_id: string;
  competencia: string;
  valor: number;
  status: 'aguardando_pagamento' | 'aguardando_confirmacao' | 'confirmado' | 'recusado';
  comprovante_path: string | null;
  pago_em: string | null;
  confirmado_em: string | null;
  confirmado_por: string | null;
  observacao: string | null;
  criado_em: string;
}

/** Competência (1º dia do mês) de uma data, em YYYY-MM-DD. */
export function competenciaDe(data = new Date()): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  return `${ano}-${mes}-01`;
}

export async function buscarConfigPlataforma(): Promise<PlataformaConfig> {
  const { data, error } = await db().from('plataforma_config').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  if (data) return data as PlataformaConfig;
  // Singleton ainda não criado (script 03 não rodado): cria vazio.
  const { data: criado, error: insertError } = await db()
    .from('plataforma_config')
    .insert({ id: 1 })
    .select('*')
    .single();
  if (insertError) throw insertError;
  return criado as PlataformaConfig;
}

/**
 * Pagamento da competência da empresa. Cria a linha do mês (com o
 * valor do plano atual) se ela ainda não existir.
 */
export async function obterOuCriarPagamento(empresa: Empresa, competencia = competenciaDe()): Promise<PagamentoAssinatura> {
  const { data: existente, error } = await db()
    .from('pagamentos_assinatura')
    .select('*')
    .eq('empresa_id', empresa.id)
    .eq('competencia', competencia)
    .maybeSingle();
  if (error) throw error;
  if (existente) return existente as PagamentoAssinatura;
  const { data, error: insertError } = await db()
    .from('pagamentos_assinatura')
    .insert({ empresa_id: empresa.id, competencia, valor: planoDe(empresa.plano).precoMensal })
    .select('*')
    .single();
  if (insertError) throw insertError;
  return data as PagamentoAssinatura;
}

export async function criarNotificacao(empresaId: string, tipo: string, titulo: string, mensagem: string): Promise<void> {
  const { error } = await db().from('notificacoes').insert({ empresa_id: empresaId, tipo, titulo, mensagem });
  if (error) throw error;
}
