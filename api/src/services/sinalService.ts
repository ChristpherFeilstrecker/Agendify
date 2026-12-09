/**
 * Sinal via Pix com confirmação automática (Woovi).
 *
 * Fluxo: agendamento nasce 'agendado' com sinal_status='aguardando'
 * (a trava de sobreposição segura o horário) → cobrança Woovi →
 * webhook/polling confirma → WhatsApp de confirmação sai. Sem
 * pagamento no prazo: expira, cancela, libera e oferece à lista de
 * espera. Cancelamento com sinal pago segue a política do salão
 * (devolve integral se cancelar com a antecedência configurada;
 * salão cancelando devolve sempre).
 */
import { db, type Empresa } from './empresaService';
import { planoDe } from '../config/planos';
import {
  consultarCobranca,
  criarCobrancaSinal,
  devolverCobranca,
  garantirSubcontaWoovi,
  sacarSubconta,
  saldoSubconta,
  wooviConfigurada,
} from './wooviService';
import { enfileirarMensagensAgendamento } from './whatsappService';
import { adicionarMinutos } from '../utils/phoneDates';

export interface EmpresaSinal extends Empresa {
  sinal_ativo?: boolean;
  sinal_tipo?: 'fixo' | 'percentual';
  sinal_valor?: number;
  sinal_prazo_min?: number;
  sinal_devolucao_horas?: number;
  woovi_subconta_criada?: boolean;
}

export function sinalHabilitado(empresa: EmpresaSinal): boolean {
  return Boolean(
    wooviConfigurada() &&
      empresa.sinal_ativo &&
      planoDe(empresa.plano).sinalPix &&
      empresa.pix_chave,
  );
}

/** Valor do sinal para um preço de serviço (mínimo R$ 5,00). */
export function calcularSinal(empresa: EmpresaSinal, precoServico: number): number {
  const bruto =
    empresa.sinal_tipo === 'percentual'
      ? (precoServico * Number(empresa.sinal_valor ?? 30)) / 100
      : Number(empresa.sinal_valor ?? 15);
  return Math.max(5, Math.round(bruto * 100) / 100);
}

export interface SinalIniciado {
  valor: number;
  br_code: string;
  qr_code_image: string | null;
  expira_em: string;
  prazo_min: number;
}

/**
 * Cria a cobrança do sinal para um agendamento recém-criado.
 * Lança erro se a Woovi falhar — quem chama desfaz o agendamento.
 */
export async function iniciarSinal(
  empresa: EmpresaSinal,
  agendamentoId: string,
  precoServico: number,
  descricao: string,
): Promise<SinalIniciado> {
  const valor = calcularSinal(empresa, precoServico);
  const prazoMin = Number(empresa.sinal_prazo_min ?? 15);
  const expiraEm = adicionarMinutos(new Date(), prazoMin);
  const pixKey = String(empresa.pix_chave);

  if (!empresa.woovi_subconta_criada) {
    await garantirSubcontaWoovi(empresa.nome_exibicao, pixKey);
    await db().from('empresas').update({ woovi_subconta_criada: true }).eq('id', empresa.id);
  }

  const cobranca = await criarCobrancaSinal({
    correlationID: agendamentoId,
    valorReais: valor,
    pixKeySalao: pixKey,
    expiraSegundos: prazoMin * 60,
    comentario: `Sinal ${descricao} - ${empresa.nome_exibicao}`,
  });

  const { error } = await db().from('pagamentos_pix').insert({
    empresa_id: empresa.id,
    agendamento_id: agendamentoId,
    correlation_id: agendamentoId,
    valor,
    br_code: cobranca.brCode,
    qr_code_image: cobranca.qrCodeImage ?? null,
    expira_em: expiraEm.toISOString(),
  });
  if (error) throw error;

  const { error: aError } = await db()
    .from('agendamentos')
    .update({ sinal_valor: valor, sinal_status: 'aguardando', sinal_expira_em: expiraEm.toISOString() })
    .eq('id', agendamentoId);
  if (aError) throw aError;

  return {
    valor,
    br_code: cobranca.brCode,
    qr_code_image: cobranca.qrCodeImage ?? null,
    expira_em: expiraEm.toISOString(),
    prazo_min: prazoMin,
  };
}

/**
 * Confirma o pagamento do sinal (idempotente): só a transição
 * aguardando → pago dispara a confirmação no WhatsApp.
 * Retorna true se confirmou agora.
 */
export async function confirmarSinalPago(correlationID: string): Promise<boolean> {
  const supabase = db();
  const { data: pagamento } = await supabase
    .from('pagamentos_pix')
    .select('*')
    .eq('correlation_id', correlationID)
    .maybeSingle();
  if (!pagamento || pagamento.status === 'pago') return false;

  // Fonte da verdade é a Woovi, não o corpo do webhook.
  const cobranca = await consultarCobranca(correlationID);
  if (!cobranca || cobranca.status !== 'COMPLETED') return false;
  if (Math.round(Number(pagamento.valor) * 100) !== cobranca.value) {
    console.error(`[sinal] valor divergente na cobrança ${correlationID}`);
    return false;
  }

  const agora = new Date().toISOString();
  const { data: atualizado } = await supabase
    .from('pagamentos_pix')
    .update({
      status: 'pago',
      pago_em: agora,
      e2e_id: cobranca.pix?.endToEndId ?? null,
      taxa: cobranca.pix?.fee ? cobranca.pix.fee / 100 : null,
      atualizado_em: agora,
    })
    .eq('id', pagamento.id)
    .eq('status', 'aguardando')
    .select('id')
    .maybeSingle();
  if (!atualizado) return false;

  const { data: ag } = await supabase
    .from('agendamentos')
    .update({ sinal_status: 'pago', sinal_pago_em: agora })
    .eq('id', pagamento.agendamento_id)
    .eq('sinal_status', 'aguardando')
    .eq('status', 'agendado')
    .select('id, empresa_id, cliente_id, data_hora_inicio, data_hora_fim, profissional_id, clientes(nome, telefone), profissionais(nome), servicos(nome)')
    .maybeSingle();

  if (!ag) {
    // Pagou depois de expirar e o horário já foi ocupado: devolve.
    await devolverSinal(pagamento.id, correlationID, Number(pagamento.valor)).catch((e) =>
      console.error('[sinal] falha ao devolver pagamento tardio', e),
    );
    return false;
  }

  const { data: empresa } = await supabase.from('empresas').select('*').eq('id', ag.empresa_id).maybeSingle();
  if (empresa) {
    const cliente = ag.clientes as unknown as { nome: string; telefone: string } | null;
    await enfileirarMensagensAgendamento(empresa as Empresa, {
      agendamentoId: ag.id,
      clienteId: ag.cliente_id,
      clienteNome: cliente?.nome ?? 'Cliente',
      clienteTelefone: cliente?.telefone ?? '',
      servicoNome: (ag.servicos as unknown as { nome: string } | null)?.nome ?? 'Serviço',
      profissionalNome: (ag.profissionais as unknown as { nome: string } | null)?.nome ?? '',
      inicioISO: ag.data_hora_inicio,
    });
  }
  return true;
}

async function devolverSinal(pagamentoId: string, correlationID: string, valor: number): Promise<void> {
  await devolverCobranca(correlationID, valor);
  const agora = new Date().toISOString();
  await db().from('pagamentos_pix').update({ status: 'devolvido', devolvido_em: agora, atualizado_em: agora }).eq('id', pagamentoId);
}

/**
 * Trata o sinal num cancelamento. quemCancelou:
 * - 'salao': devolve integral sempre.
 * - 'cliente': devolve se faltar >= sinal_devolucao_horas; senão retém.
 * - 'telefone_incorreto': devolve (a pessoa nem agendou).
 */
export async function tratarSinalNoCancelamento(
  agendamentoId: string,
  quemCancelou: 'salao' | 'cliente' | 'telefone_incorreto',
): Promise<void> {
  try {
    const supabase = db();
    const { data: ag } = await supabase
      .from('agendamentos')
      .select('id, empresa_id, data_hora_inicio, sinal_status, sinal_valor')
      .eq('id', agendamentoId)
      .maybeSingle();
    if (!ag || ag.sinal_status !== 'pago') return;
    const { data: empresa } = await supabase
      .from('empresas')
      .select('sinal_devolucao_horas')
      .eq('id', ag.empresa_id)
      .maybeSingle();
    const horasRestantes = (new Date(ag.data_hora_inicio).getTime() - Date.now()) / 3_600_000;
    const devolver =
      quemCancelou !== 'cliente' || horasRestantes >= Number(empresa?.sinal_devolucao_horas ?? 24);
    if (!devolver) {
      await supabase.from('agendamentos').update({ sinal_status: 'retido' }).eq('id', ag.id);
      return;
    }
    const { data: pagamento } = await supabase
      .from('pagamentos_pix')
      .select('id, correlation_id, valor')
      .eq('agendamento_id', ag.id)
      .eq('status', 'pago')
      .maybeSingle();
    if (!pagamento) return;
    await devolverSinal(pagamento.id, pagamento.correlation_id, Number(pagamento.valor));
    await supabase
      .from('agendamentos')
      .update({ sinal_status: 'devolvido', sinal_devolvido_em: new Date().toISOString() })
      .eq('id', ag.id);
  } catch (err) {
    console.error('[sinal] falha ao tratar cancelamento', err);
  }
}

/** Devolução manual pelo salão (botão na agenda). */
export async function devolverSinalManual(agendamentoId: string): Promise<void> {
  const supabase = db();
  const { data: pagamento } = await supabase
    .from('pagamentos_pix')
    .select('id, correlation_id, valor')
    .eq('agendamento_id', agendamentoId)
    .eq('status', 'pago')
    .maybeSingle();
  if (!pagamento) throw new Error('Nenhum sinal pago para devolver neste agendamento.');
  await devolverSinal(pagamento.id, pagamento.correlation_id, Number(pagamento.valor));
  await supabase
    .from('agendamentos')
    .update({ sinal_status: 'devolvido', sinal_devolvido_em: new Date().toISOString() })
    .eq('id', agendamentoId);
}

/**
 * Varredura do scheduler: sinais vencidos sem pagamento expiram —
 * cancela o agendamento, libera o horário, oferece à lista de
 * espera e avisa a cliente no WhatsApp.
 */
export async function expirarSinaisVencidos(): Promise<void> {
  if (!wooviConfigurada()) return;
  const supabase = db();
  const { data: vencidos } = await supabase
    .from('agendamentos')
    .select('id, empresa_id, cliente_id, profissional_id, data_hora_inicio, data_hora_fim, clientes(nome, telefone), servicos(nome)')
    .eq('sinal_status', 'aguardando')
    .eq('status', 'agendado')
    .lte('sinal_expira_em', new Date().toISOString())
    .limit(50);
  for (const ag of vencidos ?? []) {
    // Última chance: o webhook pode ter se perdido.
    if (await confirmarSinalPago(ag.id).catch(() => false)) continue;
    const agora = new Date().toISOString();
    const { data: cancelado } = await supabase
      .from('agendamentos')
      .update({ status: 'cancelado', cancelado_motivo: 'sinal_expirado', cancelado_em: agora, sinal_status: 'expirado' })
      .eq('id', ag.id)
      .eq('sinal_status', 'aguardando')
      .select('id')
      .maybeSingle();
    if (!cancelado) continue;
    await supabase
      .from('pagamentos_pix')
      .update({ status: 'expirado', atualizado_em: agora })
      .eq('agendamento_id', ag.id)
      .eq('status', 'aguardando');
    const { data: empresa } = await supabase.from('empresas').select('*').eq('id', ag.empresa_id).maybeSingle();
    if (!empresa) continue;
    const cliente = ag.clientes as unknown as { nome: string; telefone: string } | null;
    if (cliente) {
      const destino = cliente.telefone.startsWith('55') ? cliente.telefone : `55${cliente.telefone}`;
      await supabase.from('whatsapp_mensagens').insert({
        empresa_id: ag.empresa_id,
        agendamento_id: ag.id,
        cliente_id: ag.cliente_id,
        telefone_destino: destino,
        tipo: 'resposta',
        template_nome: null,
        categoria: 'servico',
        custo_estimado: 0,
        parametros: {
          texto: `Oi, ${cliente.nome}! Como o sinal do seu horário não foi pago no prazo, o agendamento foi liberado. Se quiser, é só agendar de novo pelo link. — ${empresa.nome_exibicao}`,
        },
        agendado_para: agora,
      });
    }
    const { ofertarVagaLiberada } = await import('./listaEsperaService');
    await ofertarVagaLiberada(empresa as Empresa, {
      profissionalId: ag.profissional_id,
      inicio: new Date(ag.data_hora_inicio),
      fim: new Date(ag.data_hora_fim),
    });
  }
}

export interface ResumoSinais {
  saldo_a_sacar: number;
  itens: Array<{
    id: string;
    agendamento_id: string | null;
    valor: number;
    taxa: number | null;
    status: string;
    pago_em: string | null;
    criado_em: string;
    cliente_nome: string | null;
    servico_nome: string | null;
  }>;
}

/** Extrato de sinais do salão + saldo na subconta Woovi. */
export async function resumoSinais(empresa: EmpresaSinal): Promise<ResumoSinais> {
  const { data } = await db()
    .from('pagamentos_pix')
    .select('id, agendamento_id, valor, taxa, status, pago_em, criado_em, agendamentos(clientes(nome), servicos(nome))')
    .eq('empresa_id', empresa.id)
    .order('criado_em', { ascending: false })
    .limit(100);
  let saldo = 0;
  if (wooviConfigurada() && empresa.pix_chave) {
    saldo = (await saldoSubconta(String(empresa.pix_chave)).catch(() => 0)) / 100;
  }
  return {
    saldo_a_sacar: saldo,
    itens: (data ?? []).map((p) => {
      const ag = p.agendamentos as { clientes?: { nome: string }; servicos?: { nome: string } } | null;
      return {
        id: p.id,
        agendamento_id: p.agendamento_id,
        valor: Number(p.valor),
        taxa: p.taxa === null ? null : Number(p.taxa),
        status: p.status,
        pago_em: p.pago_em,
        criado_em: p.criado_em,
        cliente_nome: ag?.clientes?.nome ?? null,
        servico_nome: ag?.servicos?.nome ?? null,
      };
    }),
  };
}

/** Saque manual do saldo da subconta para a chave Pix do salão. */
export async function sacarSinais(empresa: EmpresaSinal): Promise<number> {
  if (!empresa.pix_chave) throw new Error('Cadastre a chave Pix no Perfil para sacar.');
  const saldoCentavos = await saldoSubconta(String(empresa.pix_chave));
  if (saldoCentavos <= 0) return 0;
  await sacarSubconta(String(empresa.pix_chave), saldoCentavos / 100);
  return saldoCentavos / 100;
}

/** Saque automático semanal (segundas): saldos acima de R$ 1,00. */
export async function processarSaquesSemanais(): Promise<void> {
  if (!wooviConfigurada()) return;
  const hoje = new Date();
  if (hoje.getDay() !== 1) return; // só segunda-feira
  const { data: empresas } = await db()
    .from('empresas')
    .select('id, nome_exibicao, pix_chave, plano, sinal_ativo')
    .eq('woovi_subconta_criada', true)
    .not('pix_chave', 'is', null);
  for (const e of empresas ?? []) {
    try {
      const saldo = await saldoSubconta(String(e.pix_chave)).catch(() => 0);
      if (saldo >= 100) await sacarSubconta(String(e.pix_chave), saldo / 100);
    } catch (err) {
      console.error('[sinal] falha no saque semanal', e.id, err);
    }
  }
}
