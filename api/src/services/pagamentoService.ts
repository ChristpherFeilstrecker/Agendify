import { planoDe } from '../config/planos';
import { db, type Empresa } from './empresaService';
import { fecharUsoWhatsapp, type FechamentoWhatsapp } from './whatsappService';

export interface PlataformaConfig {
  id: number;
  nome_recebedor: string | null;
  email: string | null;
  whatsapp_telefone: string | null;
  pix_qr_code_url: string | null;
  pix_copia_cola: string | null;
  pix_chave: string | null;
  pix_nome_recebedor: string | null;
  pix_cidade: string | null;
  atualizado_em: string;
}

export interface PagamentoAssinatura {
  id: string;
  empresa_id: string;
  competencia: string;
  /** TOTAL da mensalidade: valor_plano + valor_whatsapp. */
  valor: number;
  valor_plano: number | null;
  /** Repasse do WhatsApp do mês anterior (sem margem). */
  valor_whatsapp: number;
  whatsapp_detalhes: Record<string, unknown>;
  fechado_em: string | null;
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

/** Mês anterior a uma competência, em YYYY-MM (o mês do fechamento). */
export function mesAnteriorDe(competencia: string): string {
  const [ano, mes] = competencia.split('-').map(Number);
  const anterior = new Date(Date.UTC(ano, mes - 2, 1));
  return `${anterior.getUTCFullYear()}-${String(anterior.getUTCMonth() + 1).padStart(2, '0')}`;
}

function arredondarCentavos(valor: number): number {
  return Math.round(valor * 100) / 100;
}

/**
 * Monta os valores da mensalidade: plano + repasse do WhatsApp
 * do mês anterior. Quem paga a Meta é a plataforma; a empresa
 * reembolsa o custo real (só mensagens entregues), sem margem.
 * Se o fechamento ainda não estiver disponível (script 05 não
 * rodado), o repasse entra como 0 e fica marcado como pendente
 * nos detalhes, sem travar a cobrança do plano.
 */
async function montarValores(
  empresa: Empresa,
  competencia: string,
): Promise<{
  valor_plano: number;
  valor_whatsapp: number;
  valor: number;
  whatsapp_detalhes: Record<string, unknown>;
  fechado_em: string;
}> {
  const valorPlano = planoDe(empresa.plano).precoMensal;
  const mesReferencia = mesAnteriorDe(competencia);
  let fechamento: FechamentoWhatsapp | null = null;
  try {
    fechamento = await fecharUsoWhatsapp(empresa.id, mesReferencia);
  } catch {
    fechamento = null;
  }
  const valorWhatsapp = fechamento ? arredondarCentavos(fechamento.custo_total) : 0;
  const { itens: _itens, ...resumo } = fechamento ?? {};
  return {
    valor_plano: valorPlano,
    valor_whatsapp: valorWhatsapp,
    valor: arredondarCentavos(valorPlano + valorWhatsapp),
    whatsapp_detalhes: fechamento
      ? { ...resumo, mes_referencia: mesReferencia, mensagens_pagas: fechamento.total_pagas }
      : { mes_referencia: mesReferencia, fechamento_pendente: true },
    fechado_em: new Date().toISOString(),
  };
}

/**
 * Pagamento da competência da empresa. Cria a linha do mês se
 * ela ainda não existir; se já existir aguardando pagamento (ou
 * recusado), atualiza os valores com o fechamento mais recente.
 * Pagamento aguardando confirmação ou confirmado NUNCA muda de
 * valor: o comprovante já enviado vale pelo total combinado.
 */
export async function obterOuCriarPagamento(empresa: Empresa, competencia = competenciaDe()): Promise<PagamentoAssinatura> {
  const { data: existente, error } = await db()
    .from('pagamentos_assinatura')
    .select('*')
    .eq('empresa_id', empresa.id)
    .eq('competencia', competencia)
    .maybeSingle();
  if (error) throw error;
  if (existente) {
    const atual = existente as PagamentoAssinatura;
    if (atual.status === 'aguardando_confirmacao' || atual.status === 'confirmado') return atual;
    const valores = await montarValores(empresa, competencia);
    const { data, error: updateError } = await db()
      .from('pagamentos_assinatura')
      .update(valores)
      .eq('id', atual.id)
      .select('*')
      .single();
    if (updateError) throw updateError;
    return data as PagamentoAssinatura;
  }
  const valores = await montarValores(empresa, competencia);
  const { data, error: insertError } = await db()
    .from('pagamentos_assinatura')
    .insert({ empresa_id: empresa.id, competencia, ...valores })
    .select('*')
    .single();
  if (insertError) throw insertError;
  return data as PagamentoAssinatura;
}

export async function criarNotificacao(empresaId: string, tipo: string, titulo: string, mensagem: string): Promise<void> {
  const { error } = await db().from('notificacoes').insert({ empresa_id: empresaId, tipo, titulo, mensagem });
  if (error) throw error;
}

