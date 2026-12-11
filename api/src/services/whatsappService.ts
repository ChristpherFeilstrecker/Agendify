import { env } from '../config/env';
import { planoDe, WHATSAPP_CUSTOS } from '../config/planos';
import { db, type Empresa } from './empresaService';
import { normalizarWhatsapp, telefoneCanonicoMeta } from '../utils/phoneDates';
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

/** Baixa o áudio da Meta e transcreve (Whisper). Retorna texto + duração. */
export async function transcreverAudioMeta(mediaId: string): Promise<{ texto: string; segundos: number } | null> {
  const chaveIa = process.env.IA_API_KEY;
  if (!chaveIa || !mediaId) return null;
  try {
    const tokenMeta = env.whatsappMetaAccessToken;
    const metaResp = await fetch(`https://graph.facebook.com/${env.whatsappGraphVersion}/${mediaId}`, { headers: { Authorization: `Bearer ${tokenMeta}` } });
    if (!metaResp.ok) return null;
    const meta = (await metaResp.json()) as { url?: string };
    if (!meta.url) return null;
    const audioResp = await fetch(meta.url, { headers: { Authorization: `Bearer ${tokenMeta}` } });
    if (!audioResp.ok) return null;
    const buf = Buffer.from(await audioResp.arrayBuffer());
    const form = new FormData();
    form.append('file', new Blob([buf], { type: 'audio/ogg' }), 'audio.ogg');
    form.append('model', process.env.IA_MODELO_AUDIO ?? 'whisper-1');
    form.append('language', 'pt');
    const resp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${chaveIa}` },
      body: form,
    });
    if (!resp.ok) {
      console.error('[audio] transcrição respondeu', resp.status, (await resp.text().catch(() => '')).slice(0, 200));
      return null;
    }
    const corpo = (await resp.json()) as { text?: string; duration?: number };
    const texto = (corpo.text ?? '').trim();
    if (!texto) return null;
    return { texto, segundos: Number(corpo.duration ?? 0) };
  } catch (err) {
    console.error('[audio] falha ao transcrever', err);
    return null;
  }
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
  const telefone = telefoneCanonicoMeta(telefoneCliente) ?? telefoneCliente;
  const agora = new Date();
  const { error } = await db()
    .from('whatsapp_conversas')
    .upsert(
      {
        empresa_id: empresaId,
        telefone_cliente: telefone,
        ultima_mensagem_cliente_em: agora.toISOString(),
        janela_ate: new Date(agora.getTime() + 24 * 60 * 60_000).toISOString(),
        atualizado_em: agora.toISOString(),
      },
      { onConflict: 'empresa_id,telefone_cliente' },
    );
  // Registrar a janela é importante, mas nunca pode derrubar o
  // processamento da mensagem (resposta automática, cliques em botões).
  if (error) console.error('[whatsapp] falha ao registrar conversa', error);
  // Janela acabou de abrir: confirmações/lembretes que aguardavam
  // janela saem agora como texto de serviço (grátis). Agendamento
  // já passado não recebe confirmação atrasada: cancela.
  try {
    const destinos = [...new Set([telefone, telefoneCliente])];
    const { data: aguardando } = await db()
      .from('whatsapp_mensagens')
      .select('id, agendamento_id')
      .eq('empresa_id', empresaId)
      .in('telefone_destino', destinos)
      .eq('status', 'aguardando_janela');
    let reenfileirou = false;
    for (const m of aguardando ?? []) {
      let futuro = true;
      if (m.agendamento_id) {
        const { data: ag } = await db().from('agendamentos').select('data_hora_inicio, status').eq('id', m.agendamento_id).maybeSingle();
        futuro = Boolean(ag && ag.status !== 'cancelado' && new Date(String(ag.data_hora_inicio)) > new Date());
      }
      if (futuro) {
        await db().from('whatsapp_mensagens').update({ status: 'pendente', agendado_para: new Date().toISOString(), tentativas: 0 }).eq('id', m.id);
        reenfileirou = true;
      } else {
        await db().from('whatsapp_mensagens').update({ status: 'cancelada' }).eq('id', m.id);
      }
    }
    if (reenfileirou) await processarFilaEmpresa(empresaId);
  } catch {
    // Sem o script 63 (status aguardando_janela), segue sem retry.
  }
}

/** A janela de 24h desse cliente está aberta agora? */
export async function janelaAberta(empresaId: string, telefoneCliente: string): Promise<boolean> {
  try {
    const { data, error } = await db()
      .from('whatsapp_conversas')
      .select('janela_ate')
      .eq('empresa_id', empresaId)
      .eq('telefone_cliente', telefoneCanonicoMeta(telefoneCliente) ?? telefoneCliente)
      .maybeSingle();
    if (error || !data) return false;
    return new Date(data.janela_ate) > new Date();
  } catch {
    return false; // sem registro da janela, usa template (caminho seguro)
  }
}

function montarTextoServico(tipo: string, p: Record<string, string>): string {
  if (tipo === 'resposta' || tipo === 'atendente_ia') {
    return p.texto ?? 'Obrigado!';
  }
  if (tipo === 'link_agendamento') {
    if (p.texto) return p.texto;
    return `Oi! Para agendar seu horário, é só acessar: ${p.link ?? ''}`;
  }
  if (tipo === 'confirmacao') {
    const base = `Agendamento confirmado! ${p.servico ?? 'Seu serviço'} com ${p.profissional ?? ''}, ${p.data_hora ?? ''}. Te esperamos! — ${p.empresa ?? ''}`.trim();
    return p.mapa ? `${base}\n📍 Como chegar: ${p.mapa}` : base;
  }
  if (tipo === 'oferta_vaga') {
    return `Oi, ${p.cliente ?? ''}! Abriu um horário: ${p.servico ?? 'seu serviço'} com ${p.profissional ?? ''}, ${p.data_hora ?? ''}. Quer ficar com ele? Responda em até 30 minutos. — ${p.empresa ?? ''}`.trim();
  }
  const lembrete = `Lembrete: ${p.servico ?? 'seu serviço'} com ${p.profissional ?? ''}, ${p.data_hora ?? ''}. — ${p.empresa ?? ''}`.trim();
  return p.mapa ? `${lembrete}\n📍 Como chegar: ${p.mapa}` : lembrete;
}

/**
 * Botões de confirmação (ideia do Christopher).
 * - Confirmação: [Confirmar presença] [Não fui eu] — se o
 *   cliente digitou o telefone errado, quem recebeu toca
 *   "Não fui eu" e o sistema cancela e libera o horário.
 * - Lembretes: [Confirmar presença] [Preciso cancelar].
 * Títulos têm no máximo 20 caracteres (limite da Meta), por
 * isso "Não fui eu" em vez de "Não fiz este agendamento".
 * Payload de cada botão: "<acao>:<agendamento_id>".
 */
export type AcaoBotao = 'confirmar_presenca' | 'nao_fui_eu' | 'cancelar_agendamento' | 'aceitar_vaga' | 'recusar_vaga';

export interface BotaoWhatsapp {
  id: string;
  titulo: string;
}

export function botoesParaMensagem(
  tipo: string,
  agendamentoId: string | null | undefined,
  parametros?: Record<string, string>,
): BotaoWhatsapp[] {
  if (tipo === 'oferta_vaga' && parametros?.lista_id) {
    return [
      { id: `aceitar_vaga:${parametros.lista_id}`, titulo: 'Quero esse horário' },
      { id: `recusar_vaga:${parametros.lista_id}`, titulo: 'Não quero' },
    ];
  }
  if (!agendamentoId) return [];
  if (tipo === 'confirmacao') {
    return [
      { id: `confirmar_presenca:${agendamentoId}`, titulo: 'Confirmar presença' },
      { id: `nao_fui_eu:${agendamentoId}`, titulo: 'Não fui eu' },
    ];
  }
  if (tipo === 'lembrete_1_dia' || tipo === 'lembrete_manha') {
    return [
      { id: `confirmar_presenca:${agendamentoId}`, titulo: 'Confirmar presença' },
      { id: `cancelar_agendamento:${agendamentoId}`, titulo: 'Preciso cancelar' },
    ];
  }
  return [];
}

/** Lê o payload de um botão ("<acao>:<agendamento_id>"). */
export function parsePayloadBotao(payload: string): { acao: AcaoBotao; agendamentoId: string } | null {
  const [acao, agendamentoId] = String(payload ?? '').split(':');
  if (acao !== 'confirmar_presenca' && acao !== 'nao_fui_eu' && acao !== 'cancelar_agendamento' && acao !== 'aceitar_vaga' && acao !== 'recusar_vaga') return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(agendamentoId ?? '')) return null;
  return { acao, agendamentoId };
}

/**
 * Decide se um clique muda o agendamento (função pura).
 * Cliques repetidos ou fora de hora são ignorados: confirmar
 * de novo não duplica aviso, e cancelar o que já foi
 * concluído/cancelado não muda nada.
 */
export function avaliarClique(
  estado: { status: string; presenca_confirmada: boolean },
  acao: AcaoBotao,
): { aplicar: boolean; motivo: string } {
  if (estado.status !== 'agendado') return { aplicar: false, motivo: 'agendamento não está mais agendado' };
  if (acao === 'confirmar_presenca' && estado.presenca_confirmada) {
    return { aplicar: false, motivo: 'presença já confirmada' };
  }
  return { aplicar: true, motivo: 'ok' };
}

/**
 * Envia mensagem interativa com botões (serviço, janela aberta).
 */
export async function enviarInterativoMetaCloud(
  conexao: ConexaoWhatsapp,
  destino: string,
  texto: string,
  botoes: BotaoWhatsapp[],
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
        Authorization: `Bearer ${(conexao as { meta_access_token?: string | null }).meta_access_token || env.whatsappMetaAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destino,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: texto },
          action: {
            buttons: botoes.slice(0, 3).map((b) => ({
              type: 'reply',
              reply: { id: b.id, title: b.titulo.slice(0, 20) },
            })),
          },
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
 * Envia lista interativa (até 10 opções) pela Cloud API — para menus
 * com mais de 3 escolhas, onde botões não cabem.
 */
export async function enviarListaMetaCloud(
  conexao: ConexaoWhatsapp,
  destino: string,
  texto: string,
  rotuloBotao: string,
  opcoes: BotaoWhatsapp[],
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
        Authorization: `Bearer ${(conexao as { meta_access_token?: string | null }).meta_access_token || env.whatsappMetaAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destino,
        type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: texto },
          action: {
            button: rotuloBotao.slice(0, 20),
            sections: [{ rows: opcoes.slice(0, 10).map((o) => ({ id: o.id, title: o.titulo.slice(0, 24) })) }],
          },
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
        Authorization: `Bearer ${(conexao as { meta_access_token?: string | null }).meta_access_token || env.whatsappMetaAccessToken}`,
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

/** Envia um vídeo por link público (mensagem de serviço, dentro da janela). */
export async function enviarImagemMetaCloud(
  conexao: ConexaoWhatsapp,
  destino: string,
  imagemUrl: string,
  legenda?: string,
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
        type: 'image',
        image: { link: imagemUrl, ...(legenda ? { caption: legenda } : {}) },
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

export async function enviarVideoMetaCloud(
  conexao: ConexaoWhatsapp,
  destino: string,
  videoUrl: string,
  legenda?: string,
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
        Authorization: `Bearer ${(conexao as { meta_access_token?: string | null }).meta_access_token || env.whatsappMetaAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destino,
        type: 'video',
        video: { link: videoUrl, ...(legenda ? { caption: legenda } : {}) },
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

function formatarDataHoraBR(iso: string): string {  return new Intl.DateTimeFormat('pt-BR', {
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
  /** Retornos futuros: sem confirmação imediata, só os lembretes de cada data. */
  somenteLembretes?: boolean;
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
 * - lembretes = 'utilidade', R$ 0,04 por mensagem entregue.
 *
 * Nunca derruba o agendamento: se a fila falhar, registra no log.
 */
export async function enfileirarMensagensAgendamento(empresa: Empresa, dados: DadosAgendamento): Promise<void> {
  try {
    const destino = telefoneCanonicoMeta(dados.clienteTelefone) ?? normalizarWhatsapp(dados.clienteTelefone);
    if (!destino) return;
    const inicio = new Date(dados.inicioISO);
    const agora = new Date();
    const endereco = (empresa as Empresa & { endereco?: string | null }).endereco?.trim();
    const parametros: Record<string, string> = {
      cliente: dados.clienteNome,
      servico: dados.servicoNome,
      profissional: dados.profissionalNome,
      empresa: empresa.nome_exibicao,
      data_hora: formatarDataHoraBR(dados.inicioISO),
      ...(endereco
        ? { mapa: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${empresa.nome_exibicao}, ${endereco}`)}` }
        : {}),
    };
    const linhas: Record<string, unknown>[] = dados.somenteLembretes
      ? []
      : [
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
    // Empresas de teste (demo) só enviam a confirmação: sem lembretes.
    const ehDemo = Boolean((empresa as { demo?: boolean }).demo);
    if (!ehDemo && planoDe(empresa.plano).lembretesWhatsapp) {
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
    if (linhas.length === 0) return;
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
  botoes: BotaoWhatsapp[] = [],
): Promise<string> {
  if (!env.whatsappMetaAccessToken) {
    throw unavailable('WhatsApp oficial não configurado no servidor (WHATSAPP_META_ACCESS_TOKEN)');
  }
  if (!conexao.meta_phone_number_id) {
    throw unavailable('Empresa sem número conectado na API oficial (meta_phone_number_id)');
  }
  const valores = [parametros.cliente, parametros.servico, parametros.profissional, parametros.data_hora, parametros.empresa, parametros.frase]
    .filter((v): v is string => Boolean(v))
    .map((text) => ({ type: 'text', text }));
  const resp = await fetch(
    `https://graph.facebook.com/${env.whatsappGraphVersion}/${conexao.meta_phone_number_id}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${(conexao as { meta_access_token?: string | null }).meta_access_token || env.whatsappMetaAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destino,
        type: 'template',
        template: {
          name: templateNome,
          language: { code: 'pt_BR' },
          components: [
            ...(valores.length ? [{ type: 'body', parameters: valores }] : []),
            // Botões quick_reply do template aprovado: cada um
            // carrega o payload "<acao>:<agendamento_id>".
            ...botoes.slice(0, 3).map((b, i) => ({
              type: 'button',
              sub_type: 'quick_reply',
              index: String(i),
              parameters: [{ type: 'payload', payload: b.id }],
            })),
          ],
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

export const MAX_TENTATIVAS_WHATSAPP = 2;

/**
 * Aviso no painel (janela que aparece em qualquer aba do admin)
 * quando a confirmação de um agendamento não é entregue mesmo
 * após os retries: cliente, telefone, serviço, profissional e
 * horário, para a dona conferir o número e reenviar.
 */
export async function avisarFalhaConfirmacao(empresaId: string, agendamentoId: string | null): Promise<void> {
  if (!agendamentoId) return;
  try {
    const { data: ag } = await db()
      .from('agendamentos')
      .select('data_hora_inicio, clientes(nome, telefone), servicos(nome), profissionais(nome)')
      .eq('id', agendamentoId)
      .eq('empresa_id', empresaId)
      .maybeSingle();
    if (!ag) return;
    const cliente = (ag as { clientes?: { nome?: string; telefone?: string } }).clientes;
    const servico = (ag as { servicos?: { nome?: string } }).servicos;
    const profissional = (ag as { profissionais?: { nome?: string } }).profissionais;
    const quando = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(String(ag.data_hora_inicio)));
    await db().from('notificacoes').insert({
      empresa_id: empresaId,
      tipo: 'confirmacao_falhou',
      titulo: 'Confirmação de WhatsApp não enviada',
      mensagem: `A confirmação de ${cliente?.nome ?? 'cliente'} (${cliente?.telefone ?? ''}) para ${servico?.nome ?? 'o serviço'} com ${profissional?.nome ?? 'o profissional'} em ${quando} não foi entregue no WhatsApp. Confira o número na Agenda e toque em "Reenviar confirmação".`,
    });
  } catch {
    // Aviso é importante, mas nunca pode derrubar o envio.
  }
}

/**
 * Retry automático de confirmação/lembrete: falha transitória
 * tenta de novo rápido (1min, depois 5min). Esgotadas as
 * tentativas, aguarda a janela (template) ou marca falhou.
 */
export function desfechoFalhaWhatsapp(tipo: string, tentativas: number, viaTemplate: boolean): { status: string; agendado_para?: string; tentativas: number } {
  const recuperavel = ['confirmacao', 'lembrete_1_dia', 'lembrete_manha'].includes(tipo);
  if (recuperavel && tentativas < MAX_TENTATIVAS_WHATSAPP) {
    return {
      status: 'pendente',
      agendado_para: new Date(Date.now() + (tentativas === 0 ? 1 : 5) * 60_000).toISOString(),
      tentativas: tentativas + 1,
    };
  }
  if (recuperavel && viaTemplate) return { status: 'aguardando_janela', tentativas };
  return { status: 'falhou', tentativas };
}

/**
 * Processa a fila vencida de uma empresa: envia as pendentes e
 * marca enviada/falhou. Chamado pelo admin (ou por um cron depois).
 */
export async function processarFilaEmpresa(empresaId: string): Promise<{ enviadas: number; falhas: number }> {
  // Empresa bloqueada por pendência: cancela confirmações e
  // lembretes pendentes; só sai o aviso de indisponibilidade.
  let bloqueada = false;
  const { data: empresaRow } = await db().from('empresas').select('*').eq('id', empresaId).maybeSingle();
  if (empresaRow) {
    const { situacaoAssinatura } = await import('./assinaturaService');
    const assinatura = await situacaoAssinatura(empresaRow as Empresa);
    bloqueada = assinatura.bloqueada;
  }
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
    let naJanelaMsg = true;
    let tipoMsg = '';
    try {
      const destino = String(msg.telefone_destino);
      const parametros = (msg.parametros ?? {}) as Record<string, string>;
      const tipo = String(msg.tipo);
      if (bloqueada && !(tipo === 'link_agendamento' && parametros.texto)) {
        await db().from('whatsapp_mensagens').update({ status: 'cancelada' }).eq('id', msg.id);
        continue;
      }
      const botoes = botoesParaMensagem(tipo, msg.agendamento_id ? String(msg.agendamento_id) : null, parametros);
      // Dentro da janela de 24h: texto livre/interativo (serviço,
      // grátis até 1.000/mês). Fora dela: template de utilidade
      // (R$ 0,04) com os mesmos botões. É isso que faz, na
      // prática, só o lembrete custar.
      // 'resposta' e 'link_agendamento' nascem de uma mensagem do
      // cliente (janela aberta): sempre texto de serviço.
      const naJanela = await janelaAberta(empresaId, destino);
      naJanelaMsg = naJanela;
      tipoMsg = tipo;
      const textoServico = montarTextoServico(tipo, parametros);
      let provedorId: string;
      let categoriaFinal: 'servico' | 'utilidade';
      if (tipo === 'resposta' || tipo === 'link_agendamento' || tipo === 'atendente_ia' || naJanela) {
        provedorId =
          botoes.length > 0
            ? await enviarInterativoMetaCloud(conexao, destino, textoServico, botoes)
            : await enviarTextoServicoMetaCloud(conexao, destino, textoServico);
        categoriaFinal = 'servico';
      } else {
        provedorId = await enviarTemplateMetaCloud(
          conexao,
          destino,
          String(msg.template_nome ?? 'confirmacao_agendamento'),
          parametros,
          botoes,
        );
        categoriaFinal = 'utilidade';
      }
      await db()
        .from('whatsapp_mensagens')
        .update({
          status: 'enviada',
          categoria: categoriaFinal,
          custo_estimado: categoriaFinal === 'servico' ? 0 : WHATSAPP_CUSTOS.precoUtilidade,
          provedor_mensagem_id: provedorId,
          enviado_em: new Date().toISOString(),
          erro: null,
        })
        .eq('id', msg.id);
      enviadas++;
    } catch (err) {
      const erroTexto = err instanceof Error ? err.message : 'erro desconhecido';
      // Retry automático (10min, 20min); esgotadas as tentativas,
      // confirmação/lembrete por template aguarda a janela abrir
      // em vez de morrer em silêncio. Sem os scripts 63/64, cai
      // em falhou (comportamento antigo).
      const tentativas = Number((msg as { tentativas?: number }).tentativas ?? 0);
      const desfecho = desfechoFalhaWhatsapp(tipoMsg, tentativas, !naJanelaMsg);
      const { error: erroStatus } = await db()
        .from('whatsapp_mensagens')
        .update({ ...desfecho, erro: erroTexto })
        .eq('id', msg.id);
      if (erroStatus) {
        await db().from('whatsapp_mensagens').update({ status: 'falhou', erro: erroTexto }).eq('id', msg.id);
        falhas++;
      } else if (desfecho.status === 'falhou') {
        falhas++;
      }
      if (desfecho.status === 'aguardando_janela' || desfecho.status === 'falhou') {
        if (tipoMsg === 'confirmacao') await avisarFalhaConfirmacao(empresaId, msg.agendamento_id ? String(msg.agendamento_id) : null);
      }
    }
  }
  return { enviadas, falhas };
}

/**
 * Reenvia a confirmação de um agendamento (botão Reenviar no admin):
 * reenfileira a confirmação existente ou cria uma nova a partir dela.
 */
export async function reenviarConfirmacao(empresaId: string, agendamentoId: string): Promise<void> {
  const { data: msgs } = await db()
    .from('whatsapp_mensagens')
    .select('*')
    .eq('empresa_id', empresaId)
    .eq('agendamento_id', agendamentoId)
    .eq('tipo', 'confirmacao')
    .order('criado_em', { ascending: false })
    .limit(1);
  const ultima = (msgs ?? [])[0] as Record<string, unknown> | undefined;
  if (!ultima) throw unavailable('Este agendamento não tem confirmação de WhatsApp para reenviar.');
  if (['falhou', 'aguardando_janela', 'pendente'].includes(String(ultima.status))) {
    await db()
      .from('whatsapp_mensagens')
      .update({ status: 'pendente', agendado_para: new Date().toISOString(), erro: null, tentativas: 0 })
      .eq('id', ultima.id);
  } else {
    await db().from('whatsapp_mensagens').insert({
      empresa_id: empresaId,
      agendamento_id: agendamentoId,
      telefone_destino: ultima.telefone_destino,
      tipo: 'confirmacao',
      template_nome: ultima.template_nome,
      parametros: ultima.parametros,
      categoria: 'utilidade',
      status: 'pendente',
      agendado_para: new Date().toISOString(),
    });
  }
  await processarFilaEmpresa(empresaId);
}

/**
 * Processa a fila de todas as empresas com mensagens vencidas.
 * Usado pelo agendador interno da API (ver app.ts): com a API
 * sempre ligada (plano pago), confirmações e lembretes saem
 * sozinhos, sem serviço de cron separado. Empresa sem WhatsApp
 * conectado é pulada em silêncio — a mensagem continua pendente.
 */
export async function processarFilaTodasEmpresas(): Promise<{ empresas: number; enviadas: number; falhas: number }> {
  const { data, error } = await db()
    .from('whatsapp_mensagens')
    .select('empresa_id')
    .eq('status', 'pendente')
    .lte('agendado_para', new Date().toISOString())
    .limit(500);
  if (error) throw error;
  const empresaIds = [...new Set((data ?? []).map((m) => String(m.empresa_id)))];
  let enviadas = 0;
  let falhas = 0;
  for (const empresaId of empresaIds) {
    try {
      const resultado = await processarFilaEmpresa(empresaId);
      enviadas += resultado.enviadas;
      falhas += resultado.falhas;
    } catch {
      // Sem conexão Meta ativa: pula a empresa neste ciclo.
    }
  }
  return { empresas: empresaIds.length, enviadas, falhas };
}

/**
 * Trata o clique num botão de confirmação/lembrete.
 *
 * Segurança: o telefone de quem clicou precisa ser o telefone
 * do cliente do agendamento (normalizado com DDI). Clique de
 * outro número é ignorado — menos no caso "Não fui eu", em que
 * quem clica é justamente o dono do número que recebeu a
 * mensagem por engano: esse número É o telefone gravado no
 * agendamento (o cliente digitou errado e gravou o número de
 * um terceiro), então a validação passa e o cancelamento é o
 * comportamento certo.
 *
 * Idempotente: clique repetido não duplica notificação nem
 * resposta (ver avaliarClique).
 */
export async function processarCliqueBotao(
  empresa: { id: string; nome_exibicao: string },
  telefoneRemetente: string,
  payload: string,
): Promise<{ resultado: string }> {
  const parsed = parsePayloadBotao(payload);
  if (!parsed) return { resultado: 'payload_invalido' };
  if (parsed.acao === 'aceitar_vaga' || parsed.acao === 'recusar_vaga') {
    const { data: empresaCompleta } = await db().from('empresas').select('*').eq('id', empresa.id).maybeSingle();
    if (!empresaCompleta) return { resultado: 'empresa_nao_encontrada' };
    const { processarCliqueOferta } = await import('./listaEsperaService');
    return processarCliqueOferta(empresaCompleta as Empresa, telefoneRemetente, parsed.acao, parsed.agendamentoId);
  }
  const { data: agendamento, error } = await db()
    .from('agendamentos')
    .select(
      'id, status, presenca_confirmada, cliente_id, profissional_id, data_hora_inicio, data_hora_fim, clientes(nome, telefone), servicos(nome), profissionais(nome)',
    )
    .eq('id', parsed.agendamentoId)
    .eq('empresa_id', empresa.id)
    .maybeSingle();
  if (error) throw error;
  if (!agendamento) return { resultado: 'agendamento_nao_encontrado' };
  const ag = agendamento as unknown as {
    id: string;
    status: string;
    presenca_confirmada: boolean;
    cliente_id: string;
    profissional_id: string;
    data_hora_inicio: string;
    data_hora_fim: string;
    clientes: { nome: string; telefone: string } | { nome: string; telefone: string }[] | null;
    servicos: { nome: string } | { nome: string }[] | null;
    profissionais: { nome: string } | { nome: string }[] | null;
  };
  const primeiro = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
  const cliente = primeiro(ag.clientes);
  const servico = primeiro(ag.servicos);
  const profissional = primeiro(ag.profissionais);
  const telefoneCliente = cliente ? telefoneCanonicoMeta(cliente.telefone) : null;
  if (!telefoneCliente || telefoneCliente !== (telefoneCanonicoMeta(telefoneRemetente) ?? telefoneRemetente)) {
    return { resultado: 'telefone_nao_confere' };
  }
  const avaliacao = avaliarClique(
    { status: String(ag.status), presenca_confirmada: Boolean(ag.presenca_confirmada) },
    parsed.acao,
  );
  if (!avaliacao.aplicar) return { resultado: `ignorado: ${avaliacao.motivo}` };

  const agora = new Date().toISOString();
  const descricao = `${servico?.nome ?? 'Serviço'} com ${profissional?.nome ?? ''}, ${formatarDataHoraBR(String(ag.data_hora_inicio))}`.trim();
  const clienteNome = cliente?.nome ?? 'Cliente';

  async function notificar(tipo: string, titulo: string, mensagem: string): Promise<void> {
    const { error: nError } = await db().from('notificacoes').insert({ empresa_id: empresa.id, tipo, titulo, mensagem });
    if (nError) throw nError;
  }
  async function responder(texto: string): Promise<void> {
    const { error: rError } = await db().from('whatsapp_mensagens').insert({
      empresa_id: empresa.id,
      agendamento_id: ag.id,
      cliente_id: ag.cliente_id,
      telefone_destino: telefoneRemetente,
      tipo: 'resposta',
      template_nome: null,
      categoria: 'servico',
      custo_estimado: 0,
      parametros: { texto },
      agendado_para: agora,
    });
    if (rError) throw rError;
  }
  async function cancelarPendentes(): Promise<void> {
    const { error: cError } = await db()
      .from('whatsapp_mensagens')
      .update({ status: 'cancelada' })
      .eq('agendamento_id', ag.id)
      .eq('status', 'pendente');
    if (cError) throw cError;
  }
  async function ofertarVaga(): Promise<void> {
    const { data: empresaCompleta } = await db().from('empresas').select('*').eq('id', empresa.id).maybeSingle();
    if (!empresaCompleta) return;
    const { ofertarVagaLiberada } = await import('./listaEsperaService');
    await ofertarVagaLiberada(empresaCompleta as Empresa, {
      profissionalId: ag.profissional_id,
      inicio: new Date(ag.data_hora_inicio),
      fim: new Date(ag.data_hora_fim),
    });
  }

  if (parsed.acao === 'confirmar_presenca') {
    const { error: uError } = await db()
      .from('agendamentos')
      .update({ presenca_confirmada: true, confirmado_em: agora })
      .eq('id', ag.id);
    if (uError) throw uError;
    await notificar('presenca_confirmada', 'Presença confirmada', `${clienteNome} confirmou presença: ${descricao}.`);
    await responder(`Obrigado, ${clienteNome}! Sua presença está confirmada: ${descricao}. Te esperamos! — ${empresa.nome_exibicao}`);
    return { resultado: 'presenca_confirmada' };
  }

  if (parsed.acao === 'nao_fui_eu') {
    const { error: uError } = await db()
      .from('agendamentos')
      .update({ status: 'cancelado', cancelado_motivo: 'telefone_incorreto', cancelado_em: agora })
      .eq('id', ag.id);
    if (uError) throw uError;
    await cancelarPendentes();
    const { tratarSinalNoCancelamento } = await import('./sinalService');
    await tratarSinalNoCancelamento(ag.id, 'telefone_incorreto');
    await notificar(
      'agendamento_telefone_incorreto',
      'Telefone incorreto no agendamento',
      `O número ${telefoneRemetente} informou que não fez o agendamento de ${clienteNome} (${descricao}). O agendamento foi cancelado e o horário foi liberado. Confira o telefone com o cliente.`,
    );
    await responder(
      `Pedimos desculpas pelo engano! Cancelamos este agendamento e você não receberá mais mensagens sobre ele. — ${empresa.nome_exibicao}`,
    );
    await ofertarVaga();
    return { resultado: 'cancelado_telefone_incorreto' };
  }

  // cancelar_agendamento
  const { error: uError } = await db()
    .from('agendamentos')
    .update({ status: 'cancelado', cancelado_motivo: 'cancelado_pelo_cliente', cancelado_em: agora })
    .eq('id', ag.id);
  if (uError) throw uError;
  await cancelarPendentes();
  const { tratarSinalNoCancelamento } = await import('./sinalService');
  await tratarSinalNoCancelamento(ag.id, 'cliente');
  await notificar(
    'agendamento_cancelado_cliente',
    'Agendamento cancelado pelo cliente',
    `${clienteNome} cancelou pelo WhatsApp: ${descricao}. O horário foi liberado.`,
  );
  await responder(`Seu agendamento foi cancelado: ${descricao}. Quando quiser, é só agendar novamente. — ${empresa.nome_exibicao}`);
  await ofertarVaga();
  return { resultado: 'cancelado_pelo_cliente' };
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
  /** Custo real do mês (só mensagens ENTREGUES confirmadas pela Meta). */
  custo_real_total: number | null;
  entregues_total: number;
  fechamento: FechamentoWhatsapp | null;
}

/** Mensagem entregue, já filtrada para o fechamento de um mês. */
export interface MensagemEntregue {
  id?: string;
  categoria?: string | null;
  meta_categoria?: string | null;
  meta_billable?: boolean | null;
  entregue_em?: string | null;
  tipo?: string | null;
  agendamento_id?: string | null;
}

export interface ItemFechamento {
  id?: string;
  entregue_em: string | null;
  categoria_efetiva: 'servico' | 'utilidade';
  custo: number;
  agendamento_id?: string | null;
}

export interface FechamentoWhatsapp {
  mes: string;
  servico_total: number;
  servico_gratis: number;
  servico_pagas: number;
  utilidade_total: number;
  utilidade_gratis: number;
  utilidade_pagas: number;
  total_pagas: number;
  custo_total: number;
  preco_utilidade: number;
  preco_servico: number;
  limite_gratis: number;
  itens: ItemFechamento[];
}

function categoriaEfetiva(m: MensagemEntregue): 'servico' | 'utilidade' {
  const meta = String(m.meta_categoria ?? '').toLowerCase();
  if (meta === 'service') return 'servico';
  if (meta === 'utility' || meta === 'marketing' || meta === 'authentication') return 'utilidade';
  return m.categoria === 'utilidade' ? 'utilidade' : 'servico';
}

/**
 * Fechamento mensal do WhatsApp (função pura, testável).
 *
 * Recebe as mensagens ENTREGUES de um mês (qualquer ordem) e
 * aplica a regra da Meta: serviço ordenado por entregue_em, as
 * primeiras 1.000 grátis e o excedente a R$ 0,04; utilidade
 * sempre R$ 0,04. Mensagem que a Meta marcou billable=false
 * custa 0 (a plataforma não foi cobrada, então não repassa).
 * A categoria da Meta (meta_categoria) manda sobre a local.
 */
export function calcularFechamento(mensagens: MensagemEntregue[], mes: string): FechamentoWhatsapp {
  const ordenadas = [...mensagens].sort((a, b) =>
    String(a.entregue_em ?? '').localeCompare(String(b.entregue_em ?? '')),
  );
  const limite = WHATSAPP_CUSTOS.limiteGratisServicoMes;
  let servicoTotal = 0;
  let servicoGratis = 0;
  let servicoPagas = 0;
  let utilidadeTotal = 0;
  let utilidadeGratis = 0;
  let utilidadePagas = 0;
  let custo = 0;
  const itens: ItemFechamento[] = [];
  for (const m of ordenadas) {
    const categoria = categoriaEfetiva(m);
    let custoItem = 0;
    if (categoria === 'servico') {
      servicoTotal++;
      if (m.meta_billable === false || servicoTotal <= limite) {
        servicoGratis++;
      } else {
        servicoPagas++;
        custoItem = WHATSAPP_CUSTOS.precoServico;
      }
    } else {
      utilidadeTotal++;
      if (m.meta_billable === false) {
        utilidadeGratis++;
      } else {
        utilidadePagas++;
        custoItem = WHATSAPP_CUSTOS.precoUtilidade;
      }
    }
    custo += custoItem;
    itens.push({
      id: m.id,
      entregue_em: m.entregue_em ?? null,
      categoria_efetiva: categoria,
      custo: custoItem,
      agendamento_id: m.agendamento_id ?? null,
    });
  }
  return {
    mes,
    servico_total: servicoTotal,
    servico_gratis: servicoGratis,
    servico_pagas: servicoPagas,
    utilidade_total: utilidadeTotal,
    utilidade_gratis: utilidadeGratis,
    utilidade_pagas: utilidadePagas,
    total_pagas: servicoPagas + utilidadePagas,
    custo_total: Number(custo.toFixed(4)),
    preco_utilidade: WHATSAPP_CUSTOS.precoUtilidade,
    preco_servico: WHATSAPP_CUSTOS.precoServico,
    limite_gratis: limite,
    itens,
  };
}

function limitesDoMes(mes: string): { inicio: Date; fim: Date } {
  const [ano, mesNum] = mes.split('-').map(Number);
  return { inicio: new Date(Date.UTC(ano, mesNum - 1, 1)), fim: new Date(Date.UTC(ano, mesNum, 1)) };
}

async function buscarEntreguesDoMes(empresaId: string, mes: string): Promise<MensagemEntregue[]> {
  const { inicio, fim } = limitesDoMes(mes);
  const { data, error } = await db()
    .from('whatsapp_mensagens')
    .select('id, tipo, categoria, meta_categoria, meta_billable, entregue_em, agendamento_id')
    .eq('empresa_id', empresaId)
    .eq('status', 'entregue')
    .gte('entregue_em', inicio.toISOString())
    .lt('entregue_em', fim.toISOString())
    .order('entregue_em', { ascending: true });
  if (error) throw error;
  return (data ?? []) as MensagemEntregue[];
}

/**
 * Fecha o uso de WhatsApp de um mês a partir das mensagens
 * entregues e grava o custo_real de cada uma (contabilidade).
 * É esse custo que a empresa reembolsa na mensalidade seguinte.
 */
export async function fecharUsoWhatsapp(empresaId: string, mes: string): Promise<FechamentoWhatsapp> {
  const entregues = await buscarEntreguesDoMes(empresaId, mes);
  const fechamento = calcularFechamento(entregues, mes);
  for (const item of fechamento.itens) {
    if (!item.id) continue;
    const { error } = await db().from('whatsapp_mensagens').update({ custo_real: item.custo }).eq('id', item.id);
    if (error) throw error;
  }
  return fechamento;
}

/**
 * Custo real de WhatsApp num período (financeiro do admin).
 * O fechamento é por mês calendário: a franquia de 1.000 grátis
 * conta desde o dia 1º de cada mês, mesmo que o período comece
 * no meio do mês. Se profissionalId for informado, soma só as
 * mensagens dos agendamentos daquele profissional.
 */
export async function custoWhatsappPeriodo(
  empresaId: string,
  inicio: Date,
  fim: Date,
  profissionalId?: string | null,
): Promise<{ custo_whatsapp: number; por_dia: Map<string, number> }> {
  const porDia = new Map<string, number>();
  let total = 0;
  const cursor = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth(), 1));
  while (cursor < fim) {
    const mes = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
    const entregues = await buscarEntreguesDoMes(empresaId, mes);
    const fechamento = calcularFechamento(entregues, mes);
    let profissionalPorAgendamento = new Map<string, string>();
    if (profissionalId) {
      const ids = [...new Set(fechamento.itens.map((i) => i.agendamento_id).filter((v): v is string => Boolean(v)))];
      if (ids.length > 0) {
        const { data, error } = await db().from('agendamentos').select('id, profissional_id').in('id', ids);
        if (error) throw error;
        profissionalPorAgendamento = new Map((data ?? []).map((a) => [a.id, a.profissional_id]));
      }
    }
    for (const item of fechamento.itens) {
      if (!item.entregue_em) continue;
      const quando = new Date(item.entregue_em);
      if (quando < inicio || quando >= fim) continue;
      if (profissionalId && profissionalPorAgendamento.get(item.agendamento_id ?? '') !== profissionalId) continue;
      total += item.custo;
      const dia = item.entregue_em.slice(0, 10);
      porDia.set(dia, (porDia.get(dia) ?? 0) + item.custo);
    }
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return { custo_whatsapp: Number(total.toFixed(4)), por_dia: porDia };
}

/**
 * Contador do mês para a aba WhatsApp do admin.
 * Conta só mensagens enviadas/entregues no mês (enviado_em).
 * Estimativa: serviço grátis até 1.000/mês por número; utilidade
 * sempre paga (R$ 0,04). Serviço acima de 1.000 também paga.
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
  // Custo real: fechamento sobre as ENTREGUES (webhook da Meta).
  // Antes do script 05 as colunas não existem; nesse caso o real
  // fica null e só a estimativa aparece.
  let fechamento: FechamentoWhatsapp | null = null;
  try {
    fechamento = await fecharUsoWhatsapp(empresaId, mes);
  } catch {
    fechamento = null;
  }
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
    custo_real_total: fechamento ? fechamento.custo_total : null,
    entregues_total: fechamento ? fechamento.servico_total + fechamento.utilidade_total : 0,
    fechamento,
  };
}

/* ---------- Número compartilhado / modo "perguntar antes" ---------- */

export interface EmpresaDoNumero {
  id: string;
  slug: string;
  nome_exibicao: string;
  whatsapp_modo: string;
  demo?: boolean;
  atendente_ia_ativo?: boolean;
  tipo?: string | null;
  vitrine_ativa?: boolean | null;
}

export async function buscarEmpresasDoNumero(phoneNumberId: string): Promise<EmpresaDoNumero[]> {
  const { data: conexoes, error } = await db()
    .from('whatsapp_conexoes')
    .select('empresa_id, status')
    .eq('meta_phone_number_id', phoneNumberId);
  if (error) throw error;
  const ids = (conexoes ?? []).filter((c) => c.status !== 'desconectado').map((c) => c.empresa_id as string);
  if (ids.length === 0) return [];
  let { data: empresas, error: eError } = await db()
    .from('empresas')
    .select('id, slug, nome_exibicao, whatsapp_modo, demo, atendente_ia_ativo, tipo, vitrine_ativa')
    .in('id', ids)
    .order('criado_em', { ascending: true });
  if (eError) {
    // Scripts 51/66 ainda não rodados: busca sem as colunas novas.
    const retry = await db()
      .from('empresas')
      .select('id, slug, nome_exibicao, demo, atendente_ia_ativo, tipo')
      .in('id', ids)
      .order('criado_em', { ascending: true });
    empresas = (retry.data ?? []).map((e) => ({ whatsapp_modo: 'link', vitrine_ativa: false, ...e })) as never;
    eError = retry.error;
  }
  if (eError) throw eError;
  return (empresas ?? []) as EmpresaDoNumero[];
}

function tituloBotaoEmpresa(nome: string): string {
  return nome.length <= 20 ? nome : `${nome.slice(0, 19)}…`;
}

/**
 * Fluxo do modo "perguntar": em vez de mandar o link direto, a conversa
 * pergunta qual empresa (quando o número é compartilhado) e se a pessoa
 * quer agendar. Botões: demo_empresa:<id>, demo_agendar:sim/nao, demo_trocar.
 * Cliques de confirmação de agendamento seguem para a empresa dona dele.
 */
/**
 * Coexistência: quando o dono do número responde pelo app (echo), a
 * automação do número compartilhado pausa por 12h naquela conversa —
 * quem atende é a pessoa, sem atropelo do roteiro.
 */
export async function pausarConversaCompartilhada(phoneNumberId: string, telefone: string): Promise<void> {
  const agora = new Date();
  await db()
    .from('whatsapp_conversas_compartilhadas')
    .upsert(
      {
        phone_number_id: phoneNumberId,
        telefone_cliente: telefone,
        estado: 'humano',
        ultima_pergunta_em: agora.toISOString(),
        atualizado_em: agora.toISOString(),
      },
      { onConflict: 'phone_number_id,telefone_cliente' },
    );
}

export async function processarMensagemPerguntar(
  phoneNumberId: string,
  telefone: string,
  texto: string,
  payloadBotao: string,
  messageId: string,
): Promise<boolean> {
  const empresas = await buscarEmpresasDoNumero(phoneNumberId);
  if (empresas.length === 0) return false;
  // Empresas de teste (demo) não conversam: só registram a janela e
  // processam cliques de confirmação. Quem conversa é empresa real —
  // exceto demo com o Atendente IA ligado no Master (teste da IA):
  // ela entra na conversa e a IA responde/agenda.
  const empresasReais = empresas.filter((e) => !e.demo || e.atendente_ia_ativo);
  if (empresasReais.length === 0) {
    for (const e of empresas) await registrarMensagemCliente(e.id, telefone);
    if (payloadBotao && !payloadBotao.startsWith('demo_')) {
      const agendamentoId = payloadBotao.split(':')[1] ?? '';
      const { data: ag } = await db().from('agendamentos').select('empresa_id').eq('id', agendamentoId).maybeSingle();
      const dona = empresas.find((e) => e.id === ag?.empresa_id) ?? empresas[0];
      await processarCliqueBotao({ id: dona.id, nome_exibicao: dona.nome_exibicao }, telefone, payloadBotao);
    }
    return true;
  }
  const conexao = await buscarConexao(empresasReais[0].id);
  if (!conexao) return false;

  const agora = new Date();
  const { data: conversa } = await db()
    .from('whatsapp_conversas_compartilhadas')
    .select('*')
    .eq('phone_number_id', phoneNumberId)
    .eq('telefone_cliente', telefone)
    .maybeSingle();
  if (conversa && messageId && conversa.ultimo_message_id === messageId) return true; // entrega duplicada da Meta
  const { data: conversaAtual } = await db()
    .from('whatsapp_conversas_compartilhadas')
    .upsert(
      {
        phone_number_id: phoneNumberId,
        telefone_cliente: telefone,
        empresa_escolhida_id: conversa?.empresa_escolhida_id ?? null,
        estado: conversa?.estado ?? 'aguardando_empresa',
        ultima_mensagem_cliente_em: agora.toISOString(),
        janela_ate: new Date(agora.getTime() + 24 * 60 * 60_000).toISOString(),
        ultimo_message_id: messageId || null,
        atualizado_em: agora.toISOString(),
      },
      { onConflict: 'phone_number_id,telefone_cliente' },
    )
    .select('*')
    .single();
  const conv = conversaAtual ?? conversa;
  // Humano assumiu pelo app: só registra a janela e não responde nada.
  // Pausa de 8h contada da última resposta do dono no app (echo grava
  // ultima_pergunta_em). Conversa antiga sem esse registro: pausa vencida.
  const pausaDesde = conv?.ultima_pergunta_em;
  if (conv?.estado === 'humano' && pausaDesde && Date.now() - new Date(pausaDesde).getTime() < 8 * 60 * 60_000) {
    const dona = empresasReais.find((e) => e.id === conv.empresa_escolhida_id) ?? empresasReais[0];
    if (dona) await registrarMensagemCliente(dona.id, telefone);
    return true;
  }
  const escolhida = empresasReais.find((e) => e.id === conv?.empresa_escolhida_id) ?? null;
  if (escolhida) await registrarMensagemCliente(escolhida.id, telefone);

  const salvar = async (empresaEscolhidaId: string | null, estado: string) => {
    await db()
      .from('whatsapp_conversas_compartilhadas')
      .update({
        empresa_escolhida_id: empresaEscolhidaId,
        estado,
        ultima_pergunta_em: new Date().toISOString(),
        atualizado_em: new Date().toISOString(),
      })
      .eq('phone_number_id', phoneNumberId)
      .eq('telefone_cliente', telefone);
    if (empresaEscolhidaId) await registrarMensagemCliente(empresaEscolhidaId, telefone);
  };

  const perguntarEmpresa = async () => {
    await salvar(null, 'aguardando_empresa');
    const botoes: BotaoWhatsapp[] = [];
    if (figurix) botoes.push({ id: 'figurix:album', titulo: 'Álbum Bíblia Kids' });
    for (const e of empresasReais) {
      if (figurix && e.id === figurix.id) continue;
      if (botoes.length >= 3) break;
      botoes.push({ id: `demo_empresa:${e.id}`, titulo: tituloBotaoEmpresa(e.nome_exibicao) });
    }
    await enviarInterativoMetaCloud(
      conexao,
      telefone,
      figurix ? 'Oi! Você quer agendar um horário ou saber do Álbum Bíblia Kids?' : 'Oi! Aqui é o WhatsApp de demonstração da PlinWeb. Com qual empresa você quer falar?',
      botoes,
    );
  };

  const perguntarAgendar = async (empresa: EmpresaDoNumero) => {
    await salvar(empresa.id, 'aguardando_agendar');
    const botoes: BotaoWhatsapp[] = [
      { id: 'demo_agendar:sim', titulo: 'Quero agendar' },
      { id: 'demo_agendar:nao', titulo: 'Agora não' },
    ];
    if (empresasReais.length > 1) botoes.push({ id: 'demo_trocar', titulo: 'Outra empresa' });
    const pergunta = empresa.tipo === 'loja' || (empresa.tipo === 'comercio' && empresa.vitrine_ativa === true)
      ? `Oi! Você quer ver os produtos e fazer um pedido na ${empresa.nome_exibicao}?`
      : empresa.tipo === 'turmas'
        ? `Oi! Você quer conhecer as turmas e garantir sua vaga na ${empresa.nome_exibicao}?`
        : `Oi! Você quer agendar um horário no ${empresa.nome_exibicao}?`;
    await enviarInterativoMetaCloud(conexao, telefone, pergunta, botoes);
  };

  /* ---------- Figurix no número da plataforma ----------
   * A empresa Figurix (álbum de figurinhas) conversa no mesmo número:
   * quem fala de álbum/igreja cai no roteiro do álbum, não no agendamento.
   * O roteiro apresenta, passa os preços decididos e chama o Christopher
   * para fechar (alerta com link wa.me para ele continuar do número dele).
   */
  const figurix = empresasReais.find((e) => e.slug === 'figurix') ?? null;
  const ehAssuntoAlbum = (t: string) => /(álbum|album|figurinha|figurix|igreja|ebd|bíblia|biblia)/i.test(t);

  const alertarChristopherFigurix = async (resumo: string) => {
    // O Christopher usa o mesmo número no app e vê a conversa lá; o
    // e-mail é o aviso que garante que ele perceba o pedido.
    try {
      const { enviarEmail } = await import('./emailService');
      await enviarEmail({ para: 'contato@pw.tec.br', assunto: `Figurix: igreja quer álbuns (${telefone})`, texto: resumo });
    } catch (err) {
      console.error('[figurix] falha ao alertar Christopher', err);
    }
  };

  const figurixMenu = async () => {
    if (!figurix) return;
    await salvar(figurix.id, 'figurix');
    await enviarInterativoMetaCloud(
      conexao,
      telefone,
      'Oi! Aqui é o Figurix 📖 O Álbum Bíblia Kids tem 198 figurinhas das histórias da Bíblia (da Criação até Neemias), com checklist, feito à mão. Parte do lucro ajuda a levar álbuns para outras crianças: você compra, outra criança recebe. ❤️\n\nComo posso te ajudar?',
      [
        { id: 'figurix:precos', titulo: 'Preços e pacotes' },
        { id: 'figurix:quero', titulo: 'Quero p/ minha igreja' },
        { id: 'figurix:humano', titulo: 'Falar c/ Christopher' },
      ],
    );
  };

  const figurixPrecos = async () => {
    if (!figurix) return;
    await salvar(figurix.id, 'figurix');
    await enviarInterativoMetaCloud(
      conexao,
      telefone,
      'Os preços do Álbum Bíblia Kids:\n\n• 1 álbum: R$ 19,90\n• Igreja (20 álbuns ou mais): R$ 12,90 cada, com entrega pessoal gratuita no Vale dos Sinos (Taquara, Parobé, Novo Hamburgo e região)\n• Abaixo de 20, o frete é calculado pelo CEP, sem surpresa\n\nQuantas crianças são na tua turma?',
      [
        { id: 'figurix:quero', titulo: 'Quero p/ minha igreja' },
        { id: 'figurix:humano', titulo: 'Falar c/ Christopher' },
      ],
    );
  };

  const figurixPedirQuantidade = async () => {
    if (!figurix) return;
    await salvar(figurix.id, 'figurix_qtd');
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Que bênção! 🙏 Me diz: quantas crianças são na turma e em qual cidade fica a igreja? Já passo para o Christopher separar os álbuns.');
  };

  const figurixEscalar = async (detalhe: string) => {
    if (!figurix) return;
    await salvar(figurix.id, 'figurix_humano');
    await alertarChristopherFigurix(
      [`Figurix: uma igreja quer álbuns 📖`, `Telefone: ${telefone}`, `Mensagem: ${detalhe}`, 'A conversa está no teu WhatsApp (número da plataforma) — responde por lá para fechar.'].join('\n'),
    );
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Perfeito! Já avisei o Christopher, que faz os álbuns. Ele continua contigo por aqui mesmo para combinar a entrega. 🙏');
  };

  const processarFigurix = async (textoFig: string, payloadFig: string): Promise<boolean> => {
    if (!figurix) return false;
    if (payloadFig === 'figurix:album' || payloadFig === 'figurix:menu') { await figurixMenu(); return true; }
    if (payloadFig === 'figurix:precos') { await figurixPrecos(); return true; }
    if (payloadFig === 'figurix:quero') { await figurixPedirQuantidade(); return true; }
    if (payloadFig === 'figurix:humano') { await figurixEscalar('Pediu para falar com o Christopher.'); return true; }
    const estado = conv?.estado ?? '';
    if (estado === 'figurix_qtd') { await figurixEscalar(textoFig); return true; }
    if (estado === 'figurix_humano') {
      // Já escalado: silêncio total até o Christopher assumir (o eco da
      // resposta dele no app renova a pausa de 8h). Passadas 8h sem ele
      // assumir, o roteiro pode voltar a atender intenções claras.
      const desde = conv?.ultima_pergunta_em;
      if (!desde || Date.now() - new Date(desde).getTime() < 8 * 60 * 60_000) return true;
      const t = textoFig.toLowerCase();
      if (/(preç|valor|quanto|custa|pacote)/.test(t)) { await figurixPrecos(); return true; }
      if (/(quero|comprar|pedir|encomendar|separar|reservar)/.test(t)) { await figurixPedirQuantidade(); return true; }
      if (ehAssuntoAlbum(textoFig)) { await figurixMenu(); return true; }
      return true;
    }
    if (estado === 'figurix') {
      // O menu já foi enviado e a pessoa não tocou em botão nenhum:
      // texto livre com intenção clara de compra continua o roteiro;
      // qualquer outra conversa é com o Christopher — encerra e pausa 8h.
      const t = textoFig.toLowerCase();
      if (/(falar com|atendente|humano|pessoa de verdade)/.test(t)) { await salvar(figurix.id, 'humano'); return true; }
      if (/(preç|valor|quanto|custa|pacote)/.test(t)) { await figurixPrecos(); return true; }
      if (/(quero|comprar|pedir|encomendar|separar|reservar)/.test(t)) { await figurixPedirQuantidade(); return true; }
      await salvar(figurix.id, 'humano');
      return true;
    }
    if (ehAssuntoAlbum(textoFig)) { await figurixMenu(); return true; }
    return false;
  };

  const responderComIa = async (empresa: EmpresaDoNumero, textoIa: string, payloadIa = ''): Promise<boolean> => {
    if (!empresa.atendente_ia_ativo) return false;
    const { data: empresaFull } = await db().from('empresas').select('*').eq('id', empresa.id).maybeSingle();
    if (!empresaFull) return false;
    const { processarMensagemAtendenteIa } = await import('./atendenteIaService');
    return processarMensagemAtendenteIa(empresaFull as Empresa, telefone, textoIa, payloadIa).catch((err) => {
      console.error('[atendente-ia] erro no fluxo compartilhado', err);
      return false;
    });
  };

  const enviarLink = async (empresa: EmpresaDoNumero) => {
    await salvar(empresa.id, 'link_enviado');
    const base = env.publicWebUrl.replace(/\/$/, '');
    const ehLoja = empresa.tipo === 'loja' || (empresa.tipo === 'comercio' && empresa.vitrine_ativa === true);
    if (ehLoja) {
      await enviarTextoServicoMetaCloud(
        conexao,
        telefone,
        `Perfeito! Veja nossos produtos e faça seu pedido por aqui: ${base}/produtos/${empresa.slug}\nQualquer dúvida, me chama por aqui. — ${empresa.nome_exibicao}`,
      );
      return;
    }
    const link = `${base}/${empresa.slug}`;
    const chamada = empresa.tipo === 'turmas' ? 'É só escolher a turma e garantir sua vaga por aqui' : 'É só escolher o serviço e o horário por aqui';
    await enviarTextoServicoMetaCloud(
      conexao,
      telefone,
      `Perfeito! ${chamada}: ${link}\nQualquer dúvida, me chama por aqui. — ${empresa.nome_exibicao}`,
    );
  };

  if (payloadBotao) {
    if (payloadBotao.startsWith('figurix:') && (await processarFigurix('', payloadBotao))) return true;
    // Botões do fluxo guiado do Atendente IA da empresa escolhida.
    if (payloadBotao.startsWith('ia_') && escolhida) {
      await responderComIa(escolhida, '', payloadBotao);
      return true;
    }
    if (payloadBotao.startsWith('demo_empresa:')) {
      const empresa = empresasReais.find((e) => e.id === payloadBotao.slice('demo_empresa:'.length));
      if (empresa) {
        if (figurix && empresa.id === figurix.id) { await figurixMenu(); return true; }
        await salvar(empresa.id, 'aguardando_agendar');
        if (!(await responderComIa(empresa, 'Oi'))) await perguntarAgendar(empresa);
      }
      return true;
    }
    if (payloadBotao === 'demo_trocar') {
      await perguntarEmpresa();
      return true;
    }
    if (payloadBotao === 'demo_agendar:sim') {
      if (escolhida && (await responderComIa(escolhida, 'Quero agendar'))) return true;
      if (escolhida) await enviarLink(escolhida);
      else if (empresasReais.length === 1) await enviarLink(empresasReais[0]);
      else await perguntarEmpresa();
      return true;
    }
    if (payloadBotao === 'demo_agendar:nao') {
      await salvar(escolhida?.id ?? null, 'aguardando_agendar');
      await enviarTextoServicoMetaCloud(conexao, telefone, 'Sem problemas! Quando quiser agendar, é só chamar por aqui. 😊');
      return true;
    }
    // Botão de confirmação de agendamento: resolve a empresa dona dele.
    const agendamentoId = payloadBotao.split(':')[1] ?? '';
    const { data: ag } = await db().from('agendamentos').select('empresa_id').eq('id', agendamentoId).maybeSingle();
    const dona = empresasReais.find((e) => e.id === ag?.empresa_id) ?? escolhida ?? empresasReais[0];
    await registrarMensagemCliente(dona.id, telefone);
    await processarCliqueBotao({ id: dona.id, nome_exibicao: dona.nome_exibicao }, telefone, payloadBotao);
    return true;
  }

  const textoNorm = texto.trim().toLowerCase();
  if (figurix && (conv?.estado ?? '').startsWith('figurix') && (await processarFigurix(texto, ''))) return true;
  if (figurix && ehAssuntoAlbum(texto) && (await processarFigurix(texto, ''))) return true;
  if (!escolhida) {
    // Trava da mensagem inicial: ela só sai no primeiro contato ou com
    // intenção clara (livro/agendar). Conversa que já existe — inclusive
    // pausa de 8h vencida — sem clique em botão e sem intenção: silêncio
    // e pausa de novo, nunca reenvia a pergunta/menu.
    if (conv?.estado === 'humano') {
      if (/(agendar|marcar|hor[aá]rio|corte|manicure|pedicure|unha|cabelo|barba|servi[çc]o)/.test(textoNorm)) {
        const salao = empresasReais.find((e) => !figurix || e.id !== figurix.id);
        if (salao) {
          await salvar(salao.id, 'aguardando_agendar');
          if (!(await responderComIa(salao, texto))) await perguntarAgendar(salao);
          return true;
        }
      }
      await salvar(null, 'humano');
      return true;
    }
    // A pergunta "agendar ou álbum?" já foi feita e a pessoa respondeu
    // texto livre sem escolher: ela quer falar com o Christopher —
    // encerra e pausa 8h, sem repetir a pergunta.
    if (conv?.estado === 'aguardando_empresa' && conversa) {
      if (/(agendar|marcar|hor[aá]rio|corte|manicure|pedicure|unha|cabelo|barba|servi[çc]o)/.test(textoNorm)) {
        const salao = empresasReais.find((e) => !figurix || e.id !== figurix.id);
        if (salao) {
          await salvar(salao.id, 'aguardando_agendar');
          if (!(await responderComIa(salao, texto))) await perguntarAgendar(salao);
          return true;
        }
      }
      await salvar(null, 'humano');
      return true;
    }
    if (empresasReais.length === 1) {
      if (figurix && empresasReais[0].id === figurix.id) { await figurixMenu(); return true; }
      await salvar(empresasReais[0].id, 'aguardando_agendar');
      if (!(await responderComIa(empresasReais[0], texto))) await perguntarAgendar(empresasReais[0]);
    } else await perguntarEmpresa();
    return true;
  }
  if (figurix && escolhida.id === figurix.id) { await processarFigurix(texto, ''); return true; }
  if (await responderComIa(escolhida, texto)) return true;
  if (/(^|\b)(sim|quero|agendar|marcar|hor[aá]rio|link)\b/.test(textoNorm)) {
    await enviarLink(escolhida);
    return true;
  }
  if (/(^|\b)(n[aã]o|agora n[aã]o|depois)\b/.test(textoNorm)) {
    await salvar(escolhida.id, 'aguardando_agendar');
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Tudo bem! Quando quiser agendar, é só me chamar por aqui. 😊');
    return true;
  }
  await perguntarAgendar(escolhida);
  return true;
}
