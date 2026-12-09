import { planoDe, WHATSAPP_CUSTOS } from '../config/planos';
import { db, type Empresa } from './empresaService';
import { adicionarMinutos, normalizarWhatsapp, telefoneCanonicoMeta } from '../utils/phoneDates';
import { garantirSemColisao } from './disponibilidadeService';
import { enfileirarMensagensAgendamento, processarFilaEmpresa } from './whatsappService';

/**
 * Lista de espera (plano Completo).
 *
 * O cliente entra na lista para um dia/profissional/serviço. Quando um
 * agendamento é cancelado, a vaga liberada é oferecida pelo WhatsApp ao
 * primeiro da fila que cabe nela (botões "Quero esse horário" /
 * "Não quero"). Sem resposta em 30 minutos, a oferta passa ao próximo.
 */

const OFERTA_MINUTOS = 30;

interface EntradaEspera {
  id: string;
  empresa_id: string;
  cliente_id: string;
  profissional_id: string;
  servico_id: string;
  data_desejada: string;
  status: string;
  oferta_inicio: string | null;
  oferta_fim: string | null;
  oferta_expira_em: string | null;
  ultima_oferta_inicio: string | null;
}

function dataLocalISO(instante: Date): string {
  const local = new Date(instante.getTime() - 3 * 60 * 60_000); // America/Sao_Paulo (UTC-3)
  return local.toISOString().slice(0, 10);
}

function formatarDataHoraBR(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

async function duracaoDoServico(profissionalId: string, servicoId: string): Promise<{ duracao: number; preco: number; nome: string; vagas: number } | null> {
  const [{ data: servico }, { data: vinculo }] = await Promise.all([
    db().from('servicos').select('nome, preco, duracao_minutos, vagas').eq('id', servicoId).maybeSingle(),
    db().from('profissional_servicos').select('preco, duracao_minutos').eq('profissional_id', profissionalId).eq('servico_id', servicoId).maybeSingle(),
  ]);
  if (!servico) return null;
  return {
    duracao: vinculo?.duracao_minutos ?? servico.duracao_minutos,
    preco: vinculo?.preco ?? servico.preco,
    nome: servico.nome,
    vagas: Number((servico as { vagas?: number }).vagas ?? 1),
  };
}

/**
 * Oferece uma vaga liberada ao primeiro da lista que cabe nela.
 * Chamado após qualquer cancelamento. Nunca derruba o cancelamento:
 * falhas aqui só são registradas no log.
 */
export async function ofertarVagaLiberada(
  empresa: Empresa,
  vaga: { profissionalId: string; inicio: Date; fim: Date },
): Promise<void> {
  try {
    if (!planoDe(empresa.plano).listaEspera) return;
    if (vaga.inicio <= new Date()) return;
    const duracaoVaga = Math.round((vaga.fim.getTime() - vaga.inicio.getTime()) / 60_000);
    const { data: entradas, error } = await db()
      .from('lista_espera')
      .select('*')
      .eq('empresa_id', empresa.id)
      .eq('profissional_id', vaga.profissionalId)
      .eq('data_desejada', dataLocalISO(vaga.inicio))
      .eq('status', 'aguardando')
      .order('criado_em');
    if (error) throw error;
    for (const entrada of (entradas ?? []) as EntradaEspera[]) {
      if (entrada.ultima_oferta_inicio === vaga.inicio.toISOString()) continue;
      const servico = await duracaoDoServico(entrada.profissional_id, entrada.servico_id);
      if (!servico || servico.duracao > duracaoVaga) continue;
      const [{ data: cliente }, { data: profissional }] = await Promise.all([
        db().from('clientes').select('nome, telefone').eq('id', entrada.cliente_id).maybeSingle(),
        db().from('profissionais').select('nome').eq('id', entrada.profissional_id).maybeSingle(),
      ]);
      if (!cliente || !profissional) continue;
      const destino = telefoneCanonicoMeta(cliente.telefone) ?? normalizarWhatsapp(cliente.telefone);
      if (!destino) continue;
      const expira = adicionarMinutos(new Date(), OFERTA_MINUTOS);
      const { error: uError } = await db()
        .from('lista_espera')
        .update({
          status: 'ofertado',
          oferta_inicio: vaga.inicio.toISOString(),
          oferta_fim: vaga.fim.toISOString(),
          oferta_expira_em: expira.toISOString(),
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', entrada.id)
        .eq('status', 'aguardando');
      if (uError) throw uError;
      const { error: mError } = await db().from('whatsapp_mensagens').insert({
        empresa_id: empresa.id,
        cliente_id: entrada.cliente_id,
        telefone_destino: destino,
        tipo: 'oferta_vaga',
        template_nome: 'oferta_vaga',
        categoria: 'utilidade',
        custo_estimado: WHATSAPP_CUSTOS.precoUtilidade,
        parametros: {
          lista_id: entrada.id,
          cliente: cliente.nome,
          servico: servico.nome,
          profissional: profissional.nome,
          empresa: empresa.nome_exibicao,
          data_hora: formatarDataHoraBR(vaga.inicio.toISOString()),
        },
        agendado_para: new Date().toISOString(),
      });
      if (mError) {
        // Sem mensagem, a oferta não vale: volta para a fila.
        await db()
          .from('lista_espera')
          .update({ status: 'aguardando', oferta_inicio: null, oferta_fim: null, oferta_expira_em: null, atualizado_em: new Date().toISOString() })
          .eq('id', entrada.id);
        throw mError;
      }
      await processarFilaEmpresa(empresa.id).catch(() => undefined);
      return;
    }
  } catch (err) {
    console.error('[lista-espera] falha ao ofertar vaga', err);
  }
}

/** Ofertas sem resposta voltam para a fila e a vaga vai ao próximo. */
export async function processarOfertasExpiradas(): Promise<void> {
  try {
    const { data: expiradas, error } = await db()
      .from('lista_espera')
      .select('*')
      .eq('status', 'ofertado')
      .lte('oferta_expira_em', new Date().toISOString())
      .limit(50);
    if (error) throw error;
    for (const entrada of (expiradas ?? []) as EntradaEspera[]) {
      await db()
        .from('lista_espera')
        .update({
          status: 'aguardando',
          ultima_oferta_inicio: entrada.oferta_inicio,
          oferta_inicio: null,
          oferta_fim: null,
          oferta_expira_em: null,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', entrada.id);
      if (entrada.oferta_inicio && entrada.oferta_fim) {
        const { data: empresa } = await db().from('empresas').select('*').eq('id', entrada.empresa_id).maybeSingle();
        if (empresa) {
          await ofertarVagaLiberada(empresa as Empresa, {
            profissionalId: entrada.profissional_id,
            inicio: new Date(entrada.oferta_inicio),
            fim: new Date(entrada.oferta_fim),
          });
        }
      }
    }
  } catch (err) {
    console.error('[lista-espera] falha ao expirar ofertas', err);
  }
}

async function responderCliente(empresaId: string, clienteId: string, telefone: string, texto: string): Promise<void> {
  await db().from('whatsapp_mensagens').insert({
    empresa_id: empresaId,
    cliente_id: clienteId,
    telefone_destino: telefone,
    tipo: 'resposta',
    template_nome: null,
    categoria: 'servico',
    custo_estimado: 0,
    parametros: { texto },
    agendado_para: new Date().toISOString(),
  });
  await processarFilaEmpresa(empresaId).catch(() => undefined);
}

/** Clique em "Quero esse horário" / "Não quero" da oferta de vaga. */
export async function processarCliqueOferta(
  empresa: Empresa,
  telefoneRemetente: string,
  acao: 'aceitar_vaga' | 'recusar_vaga',
  listaId: string,
): Promise<{ resultado: string }> {
  const { data: entrada } = await db()
    .from('lista_espera')
    .select('*')
    .eq('id', listaId)
    .eq('empresa_id', empresa.id)
    .maybeSingle();
  if (!entrada) return { resultado: 'oferta_nao_encontrada' };
  const e = entrada as EntradaEspera;
  const { data: cliente } = await db().from('clientes').select('id, nome, telefone').eq('id', e.cliente_id).maybeSingle();
  if (!cliente || telefoneCanonicoMeta(cliente.telefone) !== (telefoneCanonicoMeta(telefoneRemetente) ?? telefoneRemetente)) {
    return { resultado: 'telefone_nao_confere' };
  }
  if (e.status !== 'ofertado' || !e.oferta_inicio || !e.oferta_fim) {
    await responderCliente(empresa.id, cliente.id, telefoneRemetente, `Essa oferta já não está mais valendo, ${cliente.nome}. Você continua na lista de espera e te chamamos quando abrir outro horário. — ${empresa.nome_exibicao}`);
    return { resultado: 'oferta_expirada' };
  }
  const inicio = new Date(e.oferta_inicio);
  const fim = new Date(e.oferta_fim);

  if (acao === 'recusar_vaga') {
    await db()
      .from('lista_espera')
      .update({
        status: 'aguardando',
        ultima_oferta_inicio: e.oferta_inicio,
        oferta_inicio: null,
        oferta_fim: null,
        oferta_expira_em: null,
        atualizado_em: new Date().toISOString(),
      })
      .eq('id', e.id);
    await responderCliente(empresa.id, cliente.id, telefoneRemetente, `Sem problema, ${cliente.nome}! Você continua na lista de espera e te chamamos quando abrir outro horário. — ${empresa.nome_exibicao}`);
    await ofertarVagaLiberada(empresa, { profissionalId: e.profissional_id, inicio, fim });
    return { resultado: 'oferta_recusada' };
  }

  const servico = await duracaoDoServico(e.profissional_id, e.servico_id);
  if (!servico) return { resultado: 'servico_nao_encontrado' };
  const fimServico = adicionarMinutos(inicio, servico.duracao);
  try {
    await garantirSemColisao(e.profissional_id, inicio, fimServico, empresa.id, { servicoId: e.servico_id, vagas: servico.vagas });
  } catch {
    await db()
      .from('lista_espera')
      .update({ status: 'aguardando', oferta_inicio: null, oferta_fim: null, oferta_expira_em: null, atualizado_em: new Date().toISOString() })
      .eq('id', e.id);
    await responderCliente(empresa.id, cliente.id, telefoneRemetente, `Poxa, ${cliente.nome}, esse horário acabou de ser preenchido. Você continua na lista de espera e te chamamos no próximo. — ${empresa.nome_exibicao}`);
    return { resultado: 'vaga_ocupada' };
  }
  const { data: criado, error } = await db()
    .from('agendamentos')
    .insert({
      empresa_id: empresa.id,
      cliente_id: e.cliente_id,
      profissional_id: e.profissional_id,
      servico_id: e.servico_id,
      data_hora_inicio: inicio.toISOString(),
      data_hora_fim: fimServico.toISOString(),
      status: 'agendado',
      preco_cobrado: servico.preco,
    })
    .select('id')
    .single();
  if (error) throw error;
  await db()
    .from('lista_espera')
    .update({ status: 'aceito', agendamento_id: criado.id, atualizado_em: new Date().toISOString() })
    .eq('id', e.id);
  const { data: profissional } = await db().from('profissionais').select('nome').eq('id', e.profissional_id).maybeSingle();
  await db().from('notificacoes').insert({
    empresa_id: empresa.id,
    tipo: 'lista_espera_aceita',
    titulo: 'Vaga da lista de espera preenchida',
    mensagem: `${cliente.nome} aceitou o horário liberado: ${servico.nome} com ${profissional?.nome ?? ''}, ${formatarDataHoraBR(inicio.toISOString())}.`,
  });
  await enfileirarMensagensAgendamento(empresa, {
    agendamentoId: criado.id,
    clienteId: cliente.id,
    clienteNome: cliente.nome,
    clienteTelefone: cliente.telefone,
    servicoNome: servico.nome,
    profissionalNome: profissional?.nome ?? '',
    inicioISO: inicio.toISOString(),
  });
  await processarFilaEmpresa(empresa.id).catch(() => undefined);
  return { resultado: 'vaga_aceita' };
}
