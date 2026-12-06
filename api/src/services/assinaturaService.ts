import type { Empresa } from './empresaService';
import { competenciaDe, obterOuCriarPagamento, type PagamentoAssinatura } from './pagamentoService';

/**
 * Cortesia (período de teste), vencimento e bloqueio.
 *
 * Calendário único para todas as empresas: a mensalidade vence
 * sempre no dia 10, com tolerância até o dia 17 e bloqueio a
 * partir do dia 18. Assim o dono confere todos os pagamentos
 * numa visita só por mês (perto do dia 10, e os atrasados
 * perto do dia 17).
 *
 * A cortesia conta meses corridos do cadastro (ex.: fechou dia
 * 20/12 com 1 mês -> teste até 20/01), e a primeira mensalidade
 * é a do primeiro dia 10 depois do fim do teste (10/02 no
 * exemplo: a empresa ganha os dias extras para alinhar no
 * calendário). Sem cortesia, vale o mesmo: primeiro vencimento
 * é o próximo dia 10 após o cadastro.
 *
 * - teste: competência atual anterior ao primeiro mês pago;
 * - em_dia: mensalidade do mês confirmada;
 * - aguardando_confirmacao: comprovante enviado (não bloqueia);
 * - pendente: mensalidade em aberto, dentro da tolerância;
 * - bloqueada: passou do dia 17 sem pagamento/comprovante.
 *   Empresa bloqueada perde agenda e agendamentos novos, mas
 *   continua acessando Pagamento e Suporte para regularizar.
 */

export const DIA_VENCIMENTO = 10;
export const DIA_BLOQUEIO = 18; // bloqueia a partir do dia 18 (tolerância até o 17)

/** Soma meses corridos a uma data (aniversário do dia). */
export function somarMesesData(data: Date, meses: number): Date {
  const d = new Date(data);
  d.setMonth(d.getMonth() + meses);
  return d;
}

/** Primeiro vencimento (dia 10) depois de uma data de referência. */
export function primeiroVencimentoApos(referencia: Date): Date {
  const candidato = new Date(referencia.getFullYear(), referencia.getMonth(), DIA_VENCIMENTO, 23, 59, 59);
  if (candidato.getTime() > referencia.getTime()) return candidato;
  return new Date(referencia.getFullYear(), referencia.getMonth() + 1, DIA_VENCIMENTO, 23, 59, 59);
}

/** Primeiro mês cobrado (YYYY-MM) a partir do cadastro + cortesia. */
export function primeiroMesPagoCalculado(criadoEm: string | Date, testeMeses: number): string {
  const fimTeste = somarMesesData(new Date(criadoEm), testeMeses);
  const vencimento = primeiroVencimentoApos(fimTeste);
  return `${vencimento.getFullYear()}-${String(vencimento.getMonth() + 1).padStart(2, '0')}`;
}

/** Soma meses a um YYYY-MM. */
export function somarMeses(anoMes: string, meses: number): string {
  const [ano, mes] = anoMes.split('-').map(Number);
  const d = new Date(Date.UTC(ano, mes - 1 + meses, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Primeiro mês cobrado (YYYY-MM): gravado no cadastro ou calculado. */
export function primeiroMesPagoDe(empresa: Empresa): string {
  if (empresa.primeiro_mes_pago) return empresa.primeiro_mes_pago;
  return primeiroMesPagoCalculado(empresa.criado_em, empresa.teste_meses ?? 0);
}

export type SituacaoAssinatura = 'teste' | 'em_dia' | 'pendente' | 'aguardando_confirmacao' | 'bloqueada';

export interface AssinaturaInfo {
  situacao: SituacaoAssinatura;
  bloqueada: boolean;
  /** Só o site bloqueado (teste com site cobrado e não pago). */
  site_bloqueada?: boolean;
  bloqueio_manual: boolean;
  teste_meses: number;
  primeiro_mes_pago: string;
  /** Último dia da cortesia (YYYY-MM-DD), quando em teste. */
  teste_ate: string | null;
  competencia_atual: string;
  /** Pague até esta data (YYYY-MM-DD): sempre o dia 10. */
  vencimento: string | null;
  /** Último dia da tolerância (dia 17); bloqueia no dia 18. */
  tolerancia_ate: string | null;
  pagamento: PagamentoAssinatura | null;
}

export async function situacaoAssinatura(empresa: Empresa, agora = new Date()): Promise<AssinaturaInfo> {
  const info = await calcularSituacao(empresa, agora);
  // Bloqueio manual do master vale por cima de qualquer situação.
  if (empresa.bloqueio_manual) return { ...info, bloqueada: true, site_bloqueada: true, bloqueio_manual: true };
  return info;
}

async function calcularSituacao(empresa: Empresa, agora: Date): Promise<AssinaturaInfo> {
  const competencia = competenciaDe(agora);
  const mesAtual = competencia.slice(0, 7);
  const primeiroMesPago = primeiroMesPagoDe(empresa);
  const base = {
    teste_meses: empresa.teste_meses ?? 0,
    primeiro_mes_pago: primeiroMesPago,
    competencia_atual: competencia,
  };
  if (mesAtual < primeiroMesPago) {
    // Na cortesia o plano é grátis, mas o WhatsApp é cobrado
    // todo mês (acima de R$ 5; até isso a plataforma absorve).
    // Fatura de WhatsApp do teste em aberto segue o mesmo
    // calendário: vence dia 10, tolerância até 17, bloqueia 18.
    const pagamento = await obterOuCriarPagamento(empresa, competencia);
    const vencimento = `${mesAtual}-${String(DIA_VENCIMENTO).padStart(2, '0')}`;
    const limiteBloqueio = new Date(agora.getFullYear(), agora.getMonth(), DIA_BLOQUEIO, 0, 0, 0);
    let bloqueada = false;
    let siteBloqueada = false;
    let toleranciaAte = `${mesAtual}-17`;
    if (Number(pagamento.valor) > 0 && pagamento.status !== 'confirmado') {
      let limite = limiteBloqueio.getTime();
      if (pagamento.status === 'aguardando_confirmacao') {
        const enviadoEm = pagamento.pago_em ? new Date(pagamento.pago_em).getTime() : agora.getTime();
        limite = Math.max(limiteBloqueio.getTime(), enviadoEm + 7 * 24 * 60 * 60 * 1000);
        toleranciaAte = new Date(limite - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      }
      const passouDoPrazo = agora.getTime() >= limite;
      // No teste: WhatsApp não pago trava tudo; site não pago
      // (cliente com domínio próprio) trava só o site.
      bloqueada = passouDoPrazo && Number(pagamento.valor_whatsapp ?? 0) > 0;
      siteBloqueada = passouDoPrazo && Number(pagamento.valor_site ?? 0) > 0;
    }
    return {
      ...base,
      situacao: 'teste',
      bloqueada,
      site_bloqueada: siteBloqueada,
      bloqueio_manual: false,
      teste_ate: `${primeiroMesPago}-09`,
      vencimento: `${primeiroMesPago}-${String(DIA_VENCIMENTO).padStart(2, '0')}`,
      tolerancia_ate: toleranciaAte,
      pagamento,
    };
  }
  const pagamento = await obterOuCriarPagamento(empresa, competencia);
  const vencimento = `${mesAtual}-${String(DIA_VENCIMENTO).padStart(2, '0')}`;
  const toleranciaAte = `${mesAtual}-17`;
  const limiteBloqueio = new Date(agora.getFullYear(), agora.getMonth(), DIA_BLOQUEIO, 0, 0, 0);
  if (pagamento.status === 'confirmado') {
    return { ...base, situacao: 'em_dia', bloqueada: false, bloqueio_manual: false, teste_ate: null, vencimento, tolerancia_ate: toleranciaAte, pagamento };
  }
  if (pagamento.status === 'aguardando_confirmacao') {
    // Comprovante enviado libera o serviço por mais 7 dias a
    // partir do envio, para o dono conferir sem travar quem já
    // pagou. Passou disso sem confirmação, bloqueia até ele
    // confirmar (ou recusar) no painel.
    const enviadoEm = pagamento.pago_em ? new Date(pagamento.pago_em).getTime() : agora.getTime();
    const limiteConfirmacao = Math.max(limiteBloqueio.getTime(), enviadoEm + 7 * 24 * 60 * 60 * 1000);
    const bloqueada = agora.getTime() >= limiteConfirmacao;
    return {
      ...base,
      situacao: 'aguardando_confirmacao',
      bloqueada,
      site_bloqueada: bloqueada,
      bloqueio_manual: false,
      teste_ate: null,
      vencimento,
      tolerancia_ate: new Date(limiteConfirmacao - 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      pagamento,
    };
  }
  const bloqueada = agora.getTime() >= limiteBloqueio.getTime();
  return { ...base, situacao: bloqueada ? 'bloqueada' : 'pendente', bloqueada, site_bloqueada: bloqueada, bloqueio_manual: false, teste_ate: null, vencimento, tolerancia_ate: toleranciaAte, pagamento };
}
