import type { Empresa } from './empresaService';
import { competenciaDe, obterOuCriarPagamento, type PagamentoAssinatura } from './pagamentoService';

/**
 * Cortesia (período de teste), vencimento e bloqueio.
 *
 * - teste: competência atual anterior ao primeiro mês pago;
 * - em_dia: mensalidade do mês confirmada;
 * - aguardando_confirmacao: comprovante enviado (não bloqueia);
 * - pendente: dentro do prazo (vencimento = 7 dias do início da
 *   cobrança; no primeiro mês sem cortesia, 7 dias do cadastro);
 * - bloqueada: passou do vencimento sem pagamento/comprovante.
 *   Empresa bloqueada perde agenda e agendamentos novos, mas
 *   continua acessando Pagamento e Suporte para regularizar.
 */

/** Soma meses a um YYYY-MM. */
export function somarMeses(anoMes: string, meses: number): string {
  const [ano, mes] = anoMes.split('-').map(Number);
  const d = new Date(Date.UTC(ano, mes - 1 + meses, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Primeiro mês cobrado (YYYY-MM): o do cadastro + meses de cortesia. */
export function primeiroMesPagoDe(empresa: Empresa): string {
  if (empresa.primeiro_mes_pago) return empresa.primeiro_mes_pago;
  return somarMeses(competenciaDe(new Date(empresa.criado_em)).slice(0, 7), empresa.teste_meses ?? 0);
}

export type SituacaoAssinatura = 'teste' | 'em_dia' | 'pendente' | 'aguardando_confirmacao' | 'bloqueada';

export interface AssinaturaInfo {
  situacao: SituacaoAssinatura;
  bloqueada: boolean;
  teste_meses: number;
  primeiro_mes_pago: string;
  /** Último dia da cortesia (YYYY-MM-DD), quando em teste. */
  teste_ate: string | null;
  competencia_atual: string;
  /** Pague até esta data (YYYY-MM-DD) para não bloquear. */
  vencimento: string | null;
  pagamento: PagamentoAssinatura | null;
}

export async function situacaoAssinatura(empresa: Empresa, agora = new Date()): Promise<AssinaturaInfo> {
  const competencia = competenciaDe(agora);
  const mesAtual = competencia.slice(0, 7);
  const primeiroMesPago = primeiroMesPagoDe(empresa);
  const base = {
    teste_meses: empresa.teste_meses ?? 0,
    primeiro_mes_pago: primeiroMesPago,
    competencia_atual: competencia,
  };
  if (mesAtual < primeiroMesPago) {
    const [ano, mes] = primeiroMesPago.split('-').map(Number);
    const ultimoDiaTeste = new Date(Date.UTC(ano, mes - 1, 0));
    return {
      ...base,
      situacao: 'teste',
      bloqueada: false,
      teste_ate: ultimoDiaTeste.toISOString().slice(0, 10),
      vencimento: null,
      pagamento: null,
    };
  }
  const pagamento = await obterOuCriarPagamento(empresa, competencia);
  const inicioCobranca =
    mesAtual === primeiroMesPago && (empresa.teste_meses ?? 0) === 0
      ? new Date(empresa.criado_em)
      : new Date(`${competencia}T00:00:00`);
  const limite = new Date(inicioCobranca.getTime() + 7 * 24 * 60 * 60 * 1000);
  const vencimento = new Date(limite.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (pagamento.status === 'confirmado') {
    return { ...base, situacao: 'em_dia', bloqueada: false, teste_ate: null, vencimento, pagamento };
  }
  if (pagamento.status === 'aguardando_confirmacao') {
    return { ...base, situacao: 'aguardando_confirmacao', bloqueada: false, teste_ate: null, vencimento, pagamento };
  }
  const bloqueada = agora.getTime() >= limite.getTime();
  return { ...base, situacao: bloqueada ? 'bloqueada' : 'pendente', bloqueada, teste_ate: null, vencimento, pagamento };
}
