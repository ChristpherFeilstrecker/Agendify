import { env } from '../config/env';
import { planoDe, WHATSAPP_CUSTOS } from '../config/planos';
import { db, type Empresa } from './empresaService';
import { normalizarWhatsapp } from '../utils/phoneDates';
import { unavailable } from '../utils/errors';

/**
 * WhatsApp de cada empresa.
 *
 * Regra do Agendify: toda mensagem sai pelo número da própria
 * empresa (empresas.whatsapp_telefone + whatsapp_conexoes), nunca
 * por um número central da plataforma.
 *
 * Caminho implementado: API oficial da Meta (Cloud API), com
 * templates de utilidade aprovados. Fora da janela de atendimento
 * de 24h só template aprovado pode iniciar a conversa.
 */

export interface ConexaoWhatsapp {
  id: string;
  empresa_id: string;
  provedor: 'meta_cloud' | 'evolution' | 'zapi';
  meta_phone_number_id: string | null;
  meta_waba_id: string | null;
  instancia_id: string | null;
  token_ref: string | null;
  status: string;
  conectado_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

export async function buscarConexao(empresaId: string): Promise<ConexaoWhatsapp | null> {
  const { data, error } = await db()
    .from('whatsapp_conexoes')
    .select('*')
    .eq('empresa_id', empresaId)
    .maybeSingle();
  if (error) throw error;
  return (data as ConexaoWhatsapp | null) ?? null;
}

/**
 * Registra uma mensagem recebida do cliente (webhook da Meta) e
 * abre/renova a janela de 24h dele. Só mensagem DO CLIENTE abre
 * a janela; mensagem da empresa não abre nem estica.
 */
export async function registrarMensagemCliente(empresaId: string, telefoneCliente: string): Promise<void> {
  const agora = new Date();
  const { error } = await db()
    .from('whatsapp_conversas')
    .upsert(
      {
        empresa_id: empresaId,
        telefone_cliente: telefoneCliente,
        ultima_mensagem_cliente_em: agora.toISOString(),
        janela_ate: new Date(agora.getTime() + 24 * 60 * 60_000).toISOString(),
        atualizado_em: agora.toISOString(),
      },
      { onConflict: 'empresa_id,telefone_cliente' },
    );
  if (error) throw error;
}

/** A janela de 24h desse cliente está aberta agora? */
export async function janelaAberta(empresaId: string, telefoneCliente: string): Promise<boolean> {
  try {
    const { data, error } = await db()
      .from('whatsapp_conversas')
      .select('janela_ate')
      .eq('empresa_id', empresaId)
      .eq('telefone_cliente', telefoneCliente)
      .maybeSingle();
    if (error || !data) return false;
    return new Date(data.janela_ate) > new Date();
  } catch {
    return false; // sem registro da janela, usa template (caminho seguro)
  }
}

function montarTextoServico(tipo: string, p: Record<string, string>): string {
  if (tipo === 'link_agendamento') {
    return `Oi! Para agendar seu horário, é só acessar: ${p.link ?? ''}`;
  }
  if (tipo === 'confirmacao') {
    return `Agendamento confirmado! ${p.servico ?? 'Seu serviço'} com ${p.profissional ?? ''}, ${p.data_hora ?? ''}. Te esperamos! — ${p.empresa ?? ''}`.trim();
  }
  return `Lembrete: ${p.servico ?? 'seu serviço'} com ${p.profissional ?? ''}, ${p.data_hora ?? ''}. — ${p.empresa ?? ''}`.trim();
}

/**
 * Envia texto livre (mensagem de serviço) pela Cloud API.
 * Só pode ser usado com a janela de 24h aberta; é o caminho
 * grátis (até 1.000/mês por número) da confirmação.
 */
export async function enviarTextoServicoMetaCloud(
  conexao: ConexaoWhatsapp,
  destino: string,
  texto: string,
): Promise<string> {
  if (!env.whatsappMetaAccessToken) {
    throw unavailable('WhatsApp oficial não configurado no servidor (WHATSAPP_META_ACCESS_TOKEN)');
  }
  if (!conexao.meta_phone_number_id) {
    throw unavailable('Empresa sem número conectado na API oficial (meta_phone_number_id)');
  }
  const resp = await fetch(
    `https://graph.facebook.com/${env.whatsappGraphVersion}/${conexao.meta_phone_number_id}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.whatsappMetaAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destino,
        type: 'text',
        text: { body: texto },
      }),
    },
  );
  const corpo = (await resp.json().catch(() => ({}))) as {
    messages?: { id: string }[];
    error?: { message?: string };
  };
  if (!resp.ok) {
    throw new Error(corpo.error?.message ?? `Meta respondeu ${resp.status}`);
  }
  return corpo.messages?.[0]?.id ?? '';
}

function formatarDataHoraBR(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** Manhã do dia do agendamento, 08:00 em Brasília (UTC-03:00). */
function manhaDoDia(inicio: Date): Date {
  const dataBR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(inicio);
  return new Date(`${dataBR}T08:00:00-03:00`);
}

interface DadosAgendamento {
  agendamentoId: string;
  clienteId: string;
  clienteNome: string;
  clienteTelefone: string; // só dígitos, sem DDI (como está em clientes)
  servicoNome: string;
  profissionalNome: string;
  inicioISO: string;
}

/**
 * Enfileira a confirmação (todos os planos) e os lembretes em
 * whatsapp_mensagens.
 *
 * Lembretes só existem no Intermediário/Completo E com o toggle
 * correspondente ligado na empresa (lembrete_1_dia_ativo /
 * lembrete_manha_ativo). O Básico nunca enfileira lembrete.
 *
 * Categoria/custo estimado (contador do admin):
 * - confirmação = 'servico', custo 0 (resposta dentro da janela
 *   de 24h; as 1.000 primeiras do mês são grátis por número);
 * - lembretes = 'utilidade', R$ 0,035 por mensagem entregue.
 *
 * Nunca derruba o agendamento: se a fila falhar, registra no log.
 */
export async function enfileirarMensagensAgendamento(empresa: Empresa, dados: DadosAgendamento): Promise<void> {
  try {
    const destino = normalizarWhatsapp(dados.clienteTelefone);
    if (!destino) return;
    const inicio = new Date(dados.inicioISO);
    const agora = new Date();
    const parametros = {
      cliente: dados.clienteNome,
      servico: dados.servicoNome,
      profissional: dados.profissionalNome,
      empresa: empresa.nome_exibicao,
      data_hora: formatarDataHoraBR(dados.inicioISO),
    };
    const linhas: Record<string, unknown>[] = [
      {
        empresa_id: empresa.id,
        agendamento_id: dados.agendamentoId,
        cliente_id: dados.clienteId,
        telefone_destino: destino,
        tipo: 'confirmacao',
        template_nome: 'confirmacao_agendamento',
        categoria: 'servico',
        custo_estimado: 0,
        parametros,
        agendado_para: agora.toISOString(),
      },
    ];
    if (planoDe(empresa.plano).lembretesWhatsapp) {
      const umDiaAntes = new Date(inicio.getTime() - 24 * 60 * 60_000);
      if (empresa.lembrete_1_dia_ativo && umDiaAntes > agora) {
        linhas.push({
          empresa_id: empresa.id,
          agendamento_id: dados.agendamentoId,
          cliente_id: dados.clienteId,
          telefone_destino: destino,
          tipo: 'lembrete_1_dia',
          template_nome: 'lembrete_agendamento',
          categoria: 'utilidade',
          custo_estimado: WHATSAPP_CUSTOS.precoUtilidade,
          parametros,
          agendado_para: umDiaAntes.toISOString(),
        });
      }
      const manha = manhaDoDia(inicio);
      if (empresa.lembrete_manha_ativo && manha > agora && manha < inicio) {
        linhas.push({
          empresa_id: empresa.id,
          agendamento_id: dados.agendamentoId,
          cliente_id: dados.clienteId,
          telefone_destino: destino,
          tipo: 'lembrete_manha',
          template_nome: 'lembrete_agendamento',
          categoria: 'utilidade',
          custo_estimado: WHATSAPP_CUSTOS.precoUtilidade,
          parametros,
          agendado_para: manha.toISOString(),
        });
      }
    }
    const { error } = await db().from('whatsapp_mensagens').insert(linhas);
    if (error) throw error;
  } catch (err) {
    // Agendar é o essencial; a mensagem pode ser reenfileirada depois.
    console.error('[whatsapp] falha ao enfileirar mensagens do agendamento', err);
  }
}

/**
 * Envia um template pela Cloud API oficial da Meta, a partir do
 * número da empresa (meta_phone_number_id da conexão dela).
 */
export async function enviarTemplateMetaCloud(
  conexao: ConexaoWhatsapp,
  destino: string,
  templateNome: string,
  parametros: Record<string, string>,
): Promise<string> {
  if (!env.whatsappMetaAccessToken) {
    throw unavailable('WhatsApp oficial não configurado no servidor (WHATSAPP_META_ACCESS_TOKEN)');
  }
  if (!conexao.meta_phone_number_id) {
    throw unavailable('Empresa sem número conectado na API oficial (meta_phone_number_id)');
  }
  const valores = [parametros.cliente, parametros.servico, parametros.profissional, parametros.data_hora, parametros.empresa]
    .filter((v): v is string => Boolean(v))
    .map((text) => ({ type: 'text', text }));
  const resp = await fetch(
    `https://graph.facebook.com/${env.whatsappGraphVersion}/${conexao.meta_phone_number_id}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.whatsappMetaAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destino,
        type: 'template',
        template: {
          name: templateNome,
          language: { code: 'pt_BR' },
          components: valores.length ? [{ type: 'body', parameters: valores }] : undefined,
        },
      }),
    },
  );
  const corpo = (await resp.json().catch(() => ({}))) as {
    messages?: { id: string }[];
    error?: { message?: string };
  };
  if (!resp.ok) {
    throw new Error(corpo.error?.message ?? `Meta respondeu ${resp.status}`);
  }
  return corpo.messages?.[0]?.id ?? '';
}

/**
 * Processa a fila vencida de uma empresa: envia as pendentes e
 * marca enviada/falhou. Chamado pelo admin (ou por um cron depois).
 */
export async function processarFilaEmpresa(empresaId: string): Promise<{ enviadas: number; falhas: number }> {
  const conexao = await buscarConexao(empresaId);
  if (!conexao || conexao.provedor !== 'meta_cloud' || conexao.status !== 'conectado') {
    throw unavailable('WhatsApp da empresa não está conectado na API oficial');
  }
  const { data: pendentes, error } = await db()
    .from('whatsapp_mensagens')
    .select('*')
    .eq('empresa_id', empresaId)
    .eq('status', 'pendente')
    .lte('agendado_para', new Date().toISOString())
    .order('agendado_para')
    .limit(50);
  if (error) throw error;
  let enviadas = 0;
  let falhas = 0;
  for (const msg of pendentes ?? []) {
    try {
      const destino = String(msg.telefone_destino);
      const parametros = (msg.parametros ?? {}) as Record<string, string>;
      // Dentro da janela de 24h: texto livre (serviço, grátis até
      // 1.000/mês). Fora dela: template de utilidade (R$ 0,035).
      // É isso que faz, na prática, só o lembrete custar.
      const naJanela = await janelaAberta(empresaId, destino);
      const provedorId = naJanela
        ? await enviarTextoServicoMetaCloud(conexao, destino, montarTextoServico(String(msg.tipo), parametros))
        : await enviarTemplateMetaCloud(
            conexao,
            destino,
            String(msg.template_nome ?? 'confirmacao_agendamento'),
            parametros,
          );
      await db()
        .from('whatsapp_mensagens')
        .update({
          status: 'enviada',
          categoria: naJanela ? 'servico' : 'utilidade',
          custo_estimado: naJanela ? 0 : WHATSAPP_CUSTOS.precoUtilidade,
          provedor_mensagem_id: provedorId,
          enviado_em: new Date().toISOString(),
          erro: null,
        })
        .eq('id', msg.id);
      enviadas++;
    } catch (err) {
      await db()
        .from('whatsapp_mensagens')
        .update({ status: 'falhou', erro: err instanceof Error ? err.message : 'erro desconhecido' })
        .eq('id', msg.id);
      falhas++;
    }
  }
  return { enviadas, falhas };
}

export interface UsoWhatsapp {
  mes: string;
  total_enviadas: number;
  por_tipo: Record<string, number>;
  servico_enviadas: number;
  utilidade_enviadas: number;
  gratuitas_estimadas: number;
  pagas_estimadas: number;
  custo_estimado_total: number;
  limite_gratis: number;
  preco_utilidade: number;
  preco_servico: number;
}

/**
 * Contador do mês para a aba WhatsApp do admin.
 * Conta só mensagens enviadas/entregues no mês (enviado_em).
 * Estimativa: serviço grátis até 1.000/mês por número; utilidade
 * sempre paga (R$ 0,035). Serviço acima de 1.000 também paga.
 */
export async function usoWhatsappMes(empresaId: string, mes: string): Promise<UsoWhatsapp> {
  const [ano, mesNum] = mes.split('-').map(Number);
  const inicio = new Date(Date.UTC(ano, mesNum - 1, 1));
  const fim = new Date(Date.UTC(ano, mesNum, 1));
  const { data, error } = await db()
    .from('whatsapp_mensagens')
    .select('tipo, categoria, custo_estimado, status, enviado_em')
    .eq('empresa_id', empresaId)
    .in('status', ['enviada', 'entregue'])
    .gte('enviado_em', inicio.toISOString())
    .lt('enviado_em', fim.toISOString());
  if (error) throw error;
  const porTipo: Record<string, number> = {};
  let servico = 0;
  let utilidade = 0;
  for (const m of data ?? []) {
    porTipo[m.tipo] = (porTipo[m.tipo] ?? 0) + 1;
    if (m.categoria === 'utilidade') utilidade++;
    else servico++; // sem categoria (linhas antigas): trata como serviço
  }
  const limite = WHATSAPP_CUSTOS.limiteGratisServicoMes;
  const servicoGratis = Math.min(servico, limite);
  const servicoPagas = Math.max(0, servico - limite);
  const pagas = utilidade + servicoPagas;
  const custo = utilidade * WHATSAPP_CUSTOS.precoUtilidade + servicoPagas * WHATSAPP_CUSTOS.precoServico;
  return {
    mes,
    total_enviadas: servico + utilidade,
    por_tipo: porTipo,
    servico_enviadas: servico,
    utilidade_enviadas: utilidade,
    gratuitas_estimadas: servicoGratis,
    pagas_estimadas: pagas,
    custo_estimado_total: Number(custo.toFixed(4)),
    limite_gratis: limite,
    preco_utilidade: WHATSAPP_CUSTOS.precoUtilidade,
    preco_servico: WHATSAPP_CUSTOS.precoServico,
  };
}
