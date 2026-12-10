/**
 * Planos do Agendify — referência atual discutida com o Christopher
 * em 2026-12-05. Os preços/regras podem mudar; por isso ficam
 * centralizados aqui, e não espalhados pelo código nem no banco.
 *
 * - Básico: só agendamento + confirmação no WhatsApp após agendar.
 *   Sem lembretes, 1 profissional.
 * - Intermediário: + lembretes de WhatsApp (1 dia antes e na manhã
 *   do dia, cada um com toggle ligar/desligar no admin) e financeiro.
 * - Completo: + produtos/custos, vários profissionais e lista de espera
 *   com oferta automática da vaga cancelada (decisão 2026-12-08).
 * (Financeiro no Intermediário: decisão do Christopher em 2026-12-08.)
 */

export type PlanoId = 'basico' | 'intermediario' | 'completo';

export interface Plano {
  id: PlanoId;
  nome: string;
  precoMensal: number;
  lembretesWhatsapp: boolean;
  financeiro: boolean;
  listaEspera: boolean;
  /** Sinal via Pix com confirmação automática (Woovi). Intermediário+ (decisão 2026-12-08). */
  sinalPix: boolean;
  /** Controle de estoque de produtos. Intermediário e Completo (decisão 2026-12-09). */
  estoqueProdutos: boolean;
  maxProfissionais: number | null; // null = sem limite definido
}

export const PLANOS: Record<PlanoId, Plano> = {
  basico: {
    id: 'basico',
    nome: 'Básico',
    precoMensal: 19.9,
    lembretesWhatsapp: false,
    financeiro: false,
    listaEspera: false,
    sinalPix: false,
    estoqueProdutos: false,
    maxProfissionais: 1,
  },
  intermediario: {
    id: 'intermediario',
    nome: 'Intermediário',
    precoMensal: 29.9,
    lembretesWhatsapp: true,
    financeiro: true,
    listaEspera: false,
    sinalPix: true,
    maxProfissionais: 3,
    estoqueProdutos: true,
  },
  completo: {
    id: 'completo',
    nome: 'Completo',
    precoMensal: 49.0,
    lembretesWhatsapp: true,
    financeiro: true,
    listaEspera: true,
    sinalPix: true,
    estoqueProdutos: true,
    maxProfissionais: null,
  },
};

export function planoDe(plano: string): Plano {
  return PLANOS[plano as PlanoId] ?? PLANOS.basico;
}

/** Custos do WhatsApp oficial cobrados das empresas. A Meta
 * cobra R$ 0,035 (Brasil, tabela de 01/10/2026); a plataforma
 * arredonda para R$ 0,04 por mensagem paga. */
/** Adicional de site da empresa (pw.tec.br/<empresa>/site), em qualquer plano. */
export const SITE_ADICIONAL_PRECO = 9.9;
export const ATENDENTE_IA_PRECO = 49.9;
/** Uso de IA incluso no adicional (R$/mês); acima, só o excedente é cobrado na fatura seguinte. */
export const IA_USO_INCLUSO_MES = 20;
/** Teto de segurança: acima disso a IA volta ao modo simples até o mês virar. */
export const IA_TETO_SEGURANCA_MES = 200;
export const DOMINIO_PRECO_ANUAL = 40;

export const WHATSAPP_CUSTOS = {
  /** Mensagens de serviço grátis por mês em cada número (janela de 24h). */
  limiteGratisServicoMes: 1000,
  /** R$ por mensagem de utilidade entregue (lembretes fora da janela). */
  precoUtilidade: 0.04,
  /** R$ por mensagem de serviço após as 1.000 grátis do mês. */
  precoServico: 0.04,
} as const;
