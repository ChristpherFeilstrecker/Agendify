import { env } from '../config/env';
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
 * Enfileira confirmação (todos os planos) e lembretes
 * (Intermediário/Completo) em whatsapp_mensagens.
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
        parametros,
        agendado_para: agora.toISOString(),
      },
    ];
    if (empresa.plano === 'intermediario' || empresa.plano === 'completo') {
      const umDiaAntes = new Date(inicio.getTime() - 24 * 60 * 60_000);
      if (umDiaAntes > agora) {
        linhas.push({
          empresa_id: empresa.id,
          agendamento_id: dados.agendamentoId,
          cliente_id: dados.clienteId,
          telefone_destino: destino,
          tipo: 'lembrete_1_dia',
          template_nome: 'lembrete_agendamento',
          parametros,
          agendado_para: umDiaAntes.toISOString(),
        });
      }
      const manha = manhaDoDia(inicio);
      if (manha > agora && manha < inicio) {
        linhas.push({
          empresa_id: empresa.id,
          agendamento_id: dados.agendamentoId,
          cliente_id: dados.clienteId,
          telefone_destino: destino,
          tipo: 'lembrete_manha',
          template_nome: 'lembrete_agendamento',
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
      const provedorId = await enviarTemplateMetaCloud(
        conexao,
        String(msg.telefone_destino),
        String(msg.template_nome ?? 'confirmacao_agendamento'),
        (msg.parametros ?? {}) as Record<string, string>,
      );
      await db()
        .from('whatsapp_mensagens')
        .update({ status: 'enviada', provedor_mensagem_id: provedorId, enviado_em: new Date().toISOString(), erro: null })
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
