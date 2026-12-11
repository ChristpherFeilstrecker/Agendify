/**
 * Mensagens automáticas de relacionamento (Intermediário+Completo):
 * - Aniversário: no dia, às 9h (1x por ano por cliente).
 * - Retorno: cliente sem agendamento futuro cujo último atendimento
 *   concluído foi há X dias (configurável, padrão 45; 1x a cada 30 dias).
 * - Avaliação no Google: X horas após concluir o atendimento
 *   (1x a cada 90 dias por cliente), com o link do salão.
 *
 * Saem pela fila de WhatsApp existente como templates de utilidade
 * (aniversario_cliente, retorno_cliente, avaliacao_google).
 * Custo: R$ 0,04 por mensagem entregue fora da janela de 24h.
 */
import { db, type Empresa } from './empresaService';
import { planoDe, WHATSAPP_CUSTOS } from '../config/planos';
import { normalizarWhatsapp, telefoneCanonicoMeta } from '../utils/phoneDates';

interface EmpresaAuto extends Empresa {
  aniversario_ativo?: boolean;
  retorno_ativo?: boolean;
  retorno_dias?: number;
  avaliacao_ativo?: boolean;
  avaliacao_horas_apos?: number;
  google_avaliacao_url?: string | null;
  aniversario_frase?: string | null;
  retorno_frase?: string | null;
}

const FRASE_ANIVERSARIO_PADRAO = 'Desejamos muita saúde e alegria neste novo ano.';
const FRASE_RETORNO_PADRAO = 'Estamos à disposição quando você quiser voltar.';

function horaLocalSP(): number {
  return Number(
    new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' }).format(new Date()),
  );
}

function hojeSP(): { mes: number; dia: number } {
  const partes = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }).formatToParts(new Date());
  return {
    dia: Number(partes.find((p) => p.type === 'day')?.value ?? 0),
    mes: Number(partes.find((p) => p.type === 'month')?.value ?? 0),
  };
}

async function jaEnviou(empresaId: string, clienteId: string, tipo: string, dias: number): Promise<boolean> {
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
  const { data } = await db()
    .from('mensagens_automaticas_log')
    .select('id')
    .eq('empresa_id', empresaId)
    .eq('cliente_id', clienteId)
    .eq('tipo', tipo)
    .gte('enviado_em', desde)
    .limit(1);
  return Boolean(data?.length);
}

async function enfileirar(
  empresa: EmpresaAuto,
  cliente: { id: string; nome: string; telefone: string },
  tipo: 'aniversario' | 'retorno' | 'avaliacao',
  template: string,
  parametros: Record<string, string>,
  agendamentoId?: string,
): Promise<void> {
  const destino = telefoneCanonicoMeta(cliente.telefone) ?? normalizarWhatsapp(cliente.telefone);
  if (!destino) return;
  const agora = new Date().toISOString();
  const { error } = await db().from('whatsapp_mensagens').insert({
    empresa_id: empresa.id,
    cliente_id: cliente.id,
    agendamento_id: agendamentoId ?? null,
    telefone_destino: destino,
    tipo,
    template_nome: template,
    categoria: 'utilidade',
    custo_estimado: WHATSAPP_CUSTOS.precoUtilidade,
    parametros,
    agendado_para: agora,
  });
  if (error) throw error;
  await db().from('mensagens_automaticas_log').insert({
    empresa_id: empresa.id,
    cliente_id: cliente.id,
    agendamento_id: agendamentoId ?? null,
    tipo,
  });
}

async function processarAniversarios(empresa: EmpresaAuto): Promise<void> {
  const { mes, dia } = hojeSP();
  const { data: clientes } = await db()
    .from('clientes')
    .select('id, nome, telefone, data_nascimento')
    .eq('empresa_id', empresa.id)
    .not('data_nascimento', 'is', null);
  for (const c of clientes ?? []) {
    const nasc = new Date(`${c.data_nascimento}T12:00:00`);
    if (nasc.getMonth() + 1 !== mes || nasc.getDate() !== dia) continue;
    if (await jaEnviou(empresa.id, c.id, 'aniversario', 300)) continue;
    await enfileirar(empresa, c, 'aniversario', 'aniversario_cliente', {
      cliente: c.nome.split(' ')[0],
      empresa: empresa.nome_exibicao,
      frase: empresa.aniversario_frase?.trim() || FRASE_ANIVERSARIO_PADRAO,
    });
  }
}

async function processarRetornos(empresa: EmpresaAuto): Promise<void> {
  const dias = Number(empresa.retorno_dias ?? 45);
  const limite = new Date(Date.now() - dias * 86_400_000).toISOString();
  // Último atendimento concluído de cada cliente, sem agendamento futuro.
  const { data: concluidos } = await db()
    .from('agendamentos')
    .select('cliente_id, data_hora_inicio, servicos(nome), clientes(id, nome, telefone)')
    .eq('empresa_id', empresa.id)
    .eq('status', 'concluido')
    .order('data_hora_inicio', { ascending: false })
    .limit(500);
  const ultimoPorCliente = new Map<string, { inicio: string; servico: string; cliente: { id: string; nome: string; telefone: string } }>();
  for (const a of concluidos ?? []) {
    if (ultimoPorCliente.has(a.cliente_id)) continue;
    const cliente = a.clientes as unknown as { id: string; nome: string; telefone: string } | null;
    if (!cliente) continue;
    ultimoPorCliente.set(a.cliente_id, {
      inicio: a.data_hora_inicio,
      servico: (a.servicos as unknown as { nome: string } | null)?.nome ?? 'atendimento',
      cliente,
    });
  }
  for (const [clienteId, info] of ultimoPorCliente) {
    if (info.inicio > limite) continue; // atendeu há pouco
    const { data: futuros } = await db()
      .from('agendamentos')
      .select('id')
      .eq('empresa_id', empresa.id)
      .eq('cliente_id', clienteId)
      .eq('status', 'agendado')
      .gte('data_hora_inicio', new Date().toISOString())
      .limit(1);
    if (futuros?.length) continue;
    if (await jaEnviou(empresa.id, clienteId, 'retorno', 30)) continue;
    await enfileirar(empresa, info.cliente, 'retorno', 'retorno_cliente', {
      cliente: info.cliente.nome.split(' ')[0],
      servico: info.servico,
      empresa: empresa.nome_exibicao,
      frase: empresa.retorno_frase?.trim() || FRASE_RETORNO_PADRAO,
    });
  }
}

async function processarAvaliacoes(empresa: EmpresaAuto): Promise<void> {
  if (!empresa.google_avaliacao_url) return;
  const horas = Number(empresa.avaliacao_horas_apos ?? 3);
  const ate = new Date(Date.now() - horas * 3_600_000).toISOString();
  const desde = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data: concluidos } = await db()
    .from('agendamentos')
    .select('id, cliente_id, data_hora_fim, clientes(id, nome, telefone)')
    .eq('empresa_id', empresa.id)
    .eq('status', 'concluido')
    .lte('data_hora_fim', ate)
    .gte('data_hora_fim', desde)
    .limit(100);
  for (const a of concluidos ?? []) {
    const cliente = a.clientes as unknown as { id: string; nome: string; telefone: string } | null;
    if (!cliente) continue;
    if (await jaEnviou(empresa.id, cliente.id, 'avaliacao', 90)) continue;
    await enfileirar(
      empresa,
      cliente,
      'avaliacao',
      'avaliacao_google',
      {
        cliente: cliente.nome.split(' ')[0],
        servico: String(empresa.google_avaliacao_url),
        empresa: empresa.nome_exibicao,
      },
      a.id,
    );
  }
}

/** Chamado pelo scheduler a cada minuto; cada tipo tem sua janela. */
export async function processarMensagensAutomaticas(): Promise<void> {
  const hora = horaLocalSP();
  const { data: empresas } = await db()
    .from('empresas')
    .select('*')
    .or('aniversario_ativo.eq.true,retorno_ativo.eq.true,avaliacao_ativo.eq.true');
  // Empresas de teste (demo) não enviam mensagens automáticas.
  const empresasReais = (empresas ?? []).filter((e) => !(e as { demo?: boolean }).demo);
  for (const e of empresasReais as EmpresaAuto[]) {
    try {
      if (!planoDe(e.plano).lembretesWhatsapp) continue;
      if (e.aniversario_ativo && hora === 9) await processarAniversarios(e);
      if (e.retorno_ativo && hora === 10) await processarRetornos(e);
      if (e.avaliacao_ativo) await processarAvaliacoes(e);
    } catch (err) {
      console.error('[automaticas] falha', e.id, err);
    }
  }
}
