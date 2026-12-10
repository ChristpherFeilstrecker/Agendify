import { ATENDENTE_IA_PRECO, planoDe, SITE_ADICIONAL_PRECO } from '../config/planos';
import { db, siteInfo, type Empresa } from './empresaService';
import { fecharUsoWhatsapp } from './whatsappService';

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
  limite_absorcao_whatsapp_teste: number | null;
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
  valor_site?: number;
  valor_ia?: number;
  valor_dominio?: number;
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

/** Soma meses a um YYYY-MM. */
export function somarMesesStr(mes: string, quantidade: number): string {
  const [ano, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(ano, m - 1 + quantidade, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Primeiro mês cobrado (YYYY-MM) a partir dos campos da empresa. */
function primeiroMesPagoLocal(empresa: Empresa): string {
  if (empresa.primeiro_mes_pago) return empresa.primeiro_mes_pago;
  return somarMesesStr(competenciaDe(new Date(empresa.criado_em)).slice(0, 7), empresa.teste_meses ?? 0);
}

/** Meses de fechamento de WhatsApp já cobrados em pagamentos travados. */
async function mesesWhatsappJaCobrados(empresaId: string, excetoCompetencia?: string): Promise<Set<string>> {
  const { data, error } = await db()
    .from('pagamentos_assinatura')
    .select('competencia, whatsapp_detalhes')
    .eq('empresa_id', empresaId)
    .in('status', ['aguardando_confirmacao', 'confirmado']);
  if (error) throw error;
  const cobrados = new Set<string>();
  for (const p of (data ?? []) as Array<{ competencia: string; whatsapp_detalhes: Record<string, unknown> }>) {
    if (excetoCompetencia && p.competencia === excetoCompetencia) continue;
    const meses = p.whatsapp_detalhes?.meses_cobrados;
    if (Array.isArray(meses)) for (const m of meses) if (typeof m === 'string') cobrados.add(m);
    const legado = p.whatsapp_detalhes?.mes_referencia;
    if (typeof legado === 'string') cobrados.add(legado);
  }
  return cobrados;
}

/**
 * Fechamentos de WhatsApp ainda não cobrados que entram na
 * mensalidade da competência: meses já encerrados, anteriores
 * à competência, que nenhum pagamento confirmado/aguardando
 * incluiu. É o que permite pagar adiantado: o mês futuro entra
 * só com o plano e o WhatsApp dos meses seguintes é cobrado na
 * primeira mensalidade em aberto depois que eles fecham.
 */
async function fechamentosPendentes(
  empresa: Empresa,
  competencia: string,
  cobrados: Set<string>,
): Promise<{ meses: string[]; total: number; mensagensPagas: number; detalhes: Record<string, number> }> {
  const mesCompetencia = competencia.slice(0, 7);
  const inicio = competenciaDe(new Date(empresa.criado_em)).slice(0, 7);
  const ultimoFechado = mesAnteriorDe(competenciaDe());
  const fim = mesAnteriorDe(competencia) < ultimoFechado ? mesAnteriorDe(competencia) : ultimoFechado;
  const meses: string[] = [];
  const detalhes: Record<string, number> = {};
  let total = 0;
  let mensagensPagas = 0;
  if (fim >= inicio && mesCompetencia > inicio) {
    for (let mes = inicio; mes <= fim; mes = somarMesesStr(mes, 1)) {
      if (cobrados.has(mes)) continue;
      try {
        const fechamento = await fecharUsoWhatsapp(empresa.id, mes);
        meses.push(mes);
        detalhes[mes] = arredondarCentavos(fechamento.custo_total);
        total += fechamento.custo_total;
        mensagensPagas += fechamento.total_pagas;
      } catch {
        // Fechamento indisponível: entra no próximo mês em aberto.
      }
    }
  }
  return { meses, total: arredondarCentavos(total), mensagensPagas, detalhes };
}

/**
 * Monta os valores da mensalidade: plano + repasse do WhatsApp
 * dos fechamentos ainda não cobrados (normalmente só o mês
 * anterior). A fatura do mês só existe a partir do dia 1º,
 * quando o fechamento do mês anterior está completo — não há
 * pagamento adiantado.
 *
 * Na cortesia o plano é R$ 0, mas o WhatsApp é cobrado todo
 * mês (quem paga a Meta é a plataforma). Uso de até R$ 5 no
 * mês é absorvido pela plataforma durante o teste; acima
 * disso, cobra o uso integral do mês.
 */
export const LIMITE_ABSORCAO_WHATSAPP_TESTE = 5;

/** Limite vigente: o que o dono configurou no master (padrão R$ 5). */
export async function limiteAbsorcaoWhatsappTeste(): Promise<number> {
  try {
    const config = await buscarConfigPlataforma();
    const valor = Number(config.limite_absorcao_whatsapp_teste);
    return Number.isFinite(valor) && valor >= 0 ? valor : LIMITE_ABSORCAO_WHATSAPP_TESTE;
  } catch {
    return LIMITE_ABSORCAO_WHATSAPP_TESTE;
  }
}


/**
 * O site é cobrável na competência? Regras:
 * - fora do teste: cobra se o adicional está ligado;
 * - no teste: só cobra se o master marcou "cobrar site no teste"
 *   (cliente com domínio próprio apontando para o site);
 * - a primeira cobrança cai no primeiro dia 10 a partir da
 *   ativação: contratou dia 15, só paga no dia 10 do mês seguinte;
 *   contratou entre dia 1 e 10, já paga nesse dia 10.
 */
async function valorSiteDaCompetencia(empresa: Empresa, competencia: string, emTeste: boolean): Promise<number> {
  const info = await siteInfo(empresa.id);
  if (!info.ativo) return 0;
  if (emTeste && !info.cobrarNoTeste) return 0;
  if (info.ativadoEm) {
    const [ano, mes] = competencia.split('-').map(Number);
    const dia10 = new Date(Date.UTC(ano, mes - 1, 10, 23, 59, 59));
    if (info.ativadoEm.getTime() > dia10.getTime()) return 0;
  }
  return SITE_ADICIONAL_PRECO;
}

/** Excedente de uso da IA do mês anterior à competência (acima do incluso no adicional). */
async function excedenteIaDaCompetencia(empresaId: string, competencia: string): Promise<number> {
  const mesAnterior = somarMesesStr(competencia.slice(0, 7), -1);
  const { usoIaMes } = await import('./atendenteIaService');
  return (await usoIaMes(empresaId, mesAnterior)).excedente;
}

async function montarValores(
  empresa: Empresa,
  competencia: string,
): Promise<{
  valor_plano: number;
  valor_whatsapp: number;
  valor_site: number;
  valor_ia: number;
  valor_dominio: number;
  valor: number;
  whatsapp_detalhes: Record<string, unknown>;
  fechado_em: string;
}> {
  const emTeste = competencia.slice(0, 7) < primeiroMesPagoLocal(empresa);
  const valorPlano = emTeste ? 0 : planoDe(empresa.plano).precoMensal;
  const cobrados = await mesesWhatsappJaCobrados(empresa.id, competencia);
  const pendentes = await fechamentosPendentes(empresa, competencia, cobrados);
  const limiteAbsorcao = emTeste ? await limiteAbsorcaoWhatsappTeste() : 0;
  const absorvido = emTeste && pendentes.total <= limiteAbsorcao;
  const valorWhatsapp = absorvido ? 0 : pendentes.total;
  const valorSite = await valorSiteDaCompetencia(empresa, competencia, emTeste);
  // Atendente IA não tem cortesia: cobra desde o primeiro mês,
  // mesmo durante o teste do plano e do site.
  const valorIa = (empresa as Empresa & { atendente_ia_ativo?: boolean }).atendente_ia_ativo
    ? ATENDENTE_IA_PRECO + (await excedenteIaDaCompetencia(empresa.id, competencia))
    : 0;
  const { valorDominioDaCompetencia } = await import('./dominioService');
  const valorDominio = valorDominioDaCompetencia(empresa as never, competencia);
  return {
    valor_plano: valorPlano,
    valor_whatsapp: valorWhatsapp,
    valor_site: valorSite,
    valor_ia: valorIa,
    valor_dominio: valorDominio,
    valor: arredondarCentavos(valorPlano + valorWhatsapp + valorSite + valorIa + valorDominio),
    whatsapp_detalhes: {
      meses_cobrados: pendentes.meses,
      fechamentos: pendentes.detalhes,
      mes_referencia: pendentes.meses[pendentes.meses.length - 1] ?? null,
      mensagens_pagas: pendentes.mensagensPagas,
      ...(absorvido && pendentes.total > 0 ? { absorvido_teste: pendentes.total } : {}),
      ...(emTeste ? { cortesia: true } : {}),
    },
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
    let { data, error: updateError } = await db()
      .from('pagamentos_assinatura')
      .update(valores)
      .eq('id', atual.id)
      .select('*')
      .single();
    if (updateError) {
      const { valor_ia: _omitidoIa, valor_dominio: _omitidoDominio, ...semIa } = valores;
      const retry = await db().from('pagamentos_assinatura').update(semIa).eq('id', atual.id).select('*').single();
      data = retry.data; updateError = retry.error;
    }
    if (updateError) throw updateError;
    return data as PagamentoAssinatura;
  }
  const valores = await montarValores(empresa, competencia);
  let { data, error: insertError } = await db()
    .from('pagamentos_assinatura')
    .insert({ empresa_id: empresa.id, competencia, ...valores })
    .select('*')
    .single();
  if (insertError) {
    const { valor_ia: _omitidoIa, valor_dominio: _omitidoDominio, ...semIa } = valores;
    const retry = await db().from('pagamentos_assinatura').insert({ empresa_id: empresa.id, competencia, ...semIa }).select('*').single();
    data = retry.data; insertError = retry.error;
  }
  if (insertError) throw insertError;
  return data as PagamentoAssinatura;
}

export async function criarNotificacao(empresaId: string, tipo: string, titulo: string, mensagem: string): Promise<void> {
  const { error } = await db().from('notificacoes').insert({ empresa_id: empresaId, tipo, titulo, mensagem });
  if (error) throw error;
}

export interface MesAssinatura {
  competencia: string;
  mes: string;
  status: 'aguardando_pagamento' | 'aguardando_confirmacao' | 'confirmado' | 'recusado' | 'a_vencer';
  valor: number;
  valor_plano: number;
  valor_whatsapp: number;
  valor_site: number;
  valor_ia: number;
  valor_dominio: number;
  pago_em: string | null;
  observacao: string | null;
  adiantado: boolean;
}

/**
 * Histórico de meses da assinatura (para a empresa ver o que
 * já pagou e o que está em aberto, incluindo os meses de
 * cortesia com cobrança de WhatsApp). Sem meses futuros:
 * não há pagamento adiantado, a fatura abre no dia 1º.
 */
export async function listarMesesAssinatura(empresa: Empresa): Promise<MesAssinatura[]> {
  const mesAtual = competenciaDe().slice(0, 7);
  const mesCadastro = competenciaDe(new Date(empresa.criado_em)).slice(0, 7);
  const inicioHistorico = somarMesesStr(mesAtual, -11);
  const inicio = mesCadastro > inicioHistorico ? mesCadastro : inicioHistorico;
  const fim = mesAtual;
  const { data, error } = await db().from('pagamentos_assinatura').select('*').eq('empresa_id', empresa.id);
  if (error) throw error;
  const porCompetencia = new Map<string, PagamentoAssinatura>();
  for (const p of (data ?? []) as PagamentoAssinatura[]) porCompetencia.set(p.competencia, p);
  const cobrados = await mesesWhatsappJaCobrados(empresa.id);
  const valorPlano = planoDe(empresa.plano).precoMensal;
  const limiteAbsorcao = await limiteAbsorcaoWhatsappTeste();
  const meses: MesAssinatura[] = [];
  for (let mes = inicio; mes <= fim; mes = somarMesesStr(mes, 1)) {
    const competencia = `${mes}-01`;
    const existente = porCompetencia.get(competencia);
    if (existente && (existente.status === 'confirmado' || existente.status === 'aguardando_confirmacao')) {
      meses.push({
        competencia,
        mes,
        status: existente.status,
        valor: Number(existente.valor),
        valor_plano: Number(existente.valor_plano ?? valorPlano),
        valor_whatsapp: Number(existente.valor_whatsapp ?? 0),
        valor_site: Number(existente.valor_site ?? 0),
        valor_ia: Number(existente.valor_ia ?? 0),
        valor_dominio: Number(existente.valor_dominio ?? 0),
        pago_em: existente.pago_em,
        observacao: existente.observacao,
        adiantado: mes > mesAtual,
      });
      continue;
    }
    const pendentes = await fechamentosPendentes(empresa, competencia, cobrados);
    for (const m of pendentes.meses) cobrados.add(m);
    const emTeste = mes < primeiroMesPagoLocal(empresa);
    const planoMes = emTeste ? 0 : valorPlano;
    const whatsappMes = emTeste && pendentes.total <= limiteAbsorcao ? 0 : pendentes.total;
    const siteMes = await valorSiteDaCompetencia(empresa, competencia, emTeste);
    const iaMes = (empresa as Empresa & { atendente_ia_ativo?: boolean }).atendente_ia_ativo
      ? ATENDENTE_IA_PRECO + (await excedenteIaDaCompetencia(empresa.id, competencia))
      : 0;
    const { valorDominioDaCompetencia } = await import('./dominioService');
    const dominioMes = valorDominioDaCompetencia(empresa as never, competencia);
    meses.push({
      competencia,
      mes,
      status: existente?.status === 'recusado' ? 'recusado' : 'aguardando_pagamento',
      valor: arredondarCentavos(planoMes + whatsappMes + siteMes + iaMes + dominioMes),
      valor_plano: planoMes,
      valor_whatsapp: whatsappMes,
      valor_site: siteMes,
      valor_ia: iaMes,
      valor_dominio: dominioMes,
      pago_em: existente?.pago_em ?? null,
      observacao: existente?.observacao ?? null,
      adiantado: false,
    });
  }
  return meses;
}

