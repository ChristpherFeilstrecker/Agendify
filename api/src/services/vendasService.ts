import { db } from './empresaService';
import { telefoneCanonicoMeta } from '../utils/phoneDates';
import { enviarTextoServicoMetaCloud, enviarInterativoMetaCloud, enviarVideoMetaCloud, type ConexaoWhatsapp } from './whatsappService';
import {
  criarConversa,
  gerarFollowUp,
  processarMensagemVendas,
  type ConversaVendas,
} from './salesBot';
import { buscarLead } from '../config/leadsRolante';

/**
 * Integração do bot de vendas (Lia) com o WhatsApp oficial.
 * Roda no número comercial da PlinWeb (VENDAS_META_PHONE_NUMBER_ID),
 * separado do número da plataforma e dos números dos salões.
 * Desligado até SALES_BOT_ENABLED=true no servidor.
 */

const VIDEO_APRESENTACAO =
  process.env.VENDAS_VIDEO_URL ??
  'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/tutoriais/comecando/1796824541711-4195ab7d.mp4';
const VIDEO_APRESENTACAO_ACADEMIA =
  process.env.VENDAS_VIDEO_ACADEMIA_URL ??
  'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/tutoriais/pagamento/1796824582373-643c38f7.mp4';
const VIDEO_APRESENTACAO_COMERCIO =
  process.env.VENDAS_VIDEO_COMERCIO_URL ??
  'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/tutoriais/financeiro/1796833358711-a02f1126.mp4';

function conexaoVendas(): ConexaoWhatsapp | null {
  const id = process.env.VENDAS_META_PHONE_NUMBER_ID;
  if (!id) return null;
  return { meta_phone_number_id: id } as ConexaoWhatsapp;
}

let wabaLiaConfigurada = false;

/**
 * Liga a WABA da Lia ao app e cria os templates dela (uma vez por
 * processo; tudo idempotente). Sem a assinatura do app, os webhooks
 * do número da Lia nunca chegam — foi a causa-raiz do problema de
 * entrega de 2026-12-08. Ativa com LIA_WABA_ID no servidor.
 */
export async function configurarWabaLia(): Promise<void> {
  const wabaId = process.env.LIA_WABA_ID;
  if (!wabaId || wabaLiaConfigurada) return;
  const { env } = await import('../config/env');
  if (!env.whatsappMetaAccessToken) return;
  const base = `https://graph.facebook.com/${env.whatsappGraphVersion}/${wabaId}`;
  const headers = { Authorization: `Bearer ${env.whatsappMetaAccessToken}`, 'Content-Type': 'application/json' };
  try {
    const sub = await fetch(`${base}/subscribed_apps`, { method: 'POST', headers });
    const corpoSub = await sub.text();
    console.log('[lia] subscribed_apps:', sub.status, corpoSub.slice(0, 200));
    if (!sub.ok) return; // tenta de novo no próximo ciclo (ex.: acesso do token liberado depois)
    wabaLiaConfigurada = true;
  } catch (err) {
    console.error('[lia] falha ao assinar app na WABA', err);
    return;
  }
  const templates = [
    {
      name: 'lia_acompanhamento',
      language: 'pt_BR',
      category: 'MARKETING',
      components: [
        {
          type: 'BODY',
          text: 'Oi! Aqui é a Lia, da PlinWeb. Só passando pra saber se conseguiste dar uma olhada na demonstração: {{1}}. Qualquer dúvida, me chama por aqui. Se não quiser mais mensagens, responda PARAR.',
          example: { body_text: [['https://pw.tec.br/studio-bella/site']] },
        },
      ],
    },
    {
      name: 'alerta_lead_lia',
      language: 'pt_BR',
      category: 'UTILITY',
      components: [
        {
          type: 'BODY',
          text: 'Lia: um lead quer falar contigo. Cliente: {{1}} — {{2}}. Motivo: {{3}}. Chama ele do teu número pessoal — o número da Lia é só pra vender.',
          example: { body_text: [['Studio Bella', '51999990000', 'pediu atendimento humano']] },
        },
      ],
    },
  ];
  for (const tpl of templates) {
    try {
      const resp = await fetch(`${base}/message_templates`, { method: 'POST', headers, body: JSON.stringify(tpl) });
      console.log('[lia] template', tpl.name, resp.status, (await resp.text()).slice(0, 200));
    } catch (err) {
      console.error('[lia] falha ao criar template', tpl.name, err);
    }
  }
}

export function ehNumeroDeVendas(phoneNumberId: string): boolean {
  return Boolean(process.env.VENDAS_META_PHONE_NUMBER_ID) && phoneNumberId === process.env.VENDAS_META_PHONE_NUMBER_ID;
}

async function carregarConversa(telefone: string): Promise<{ conversa: ConversaVendas; ultimaMensagemEm: string | null }> {
  const { data } = await db()
    .from('vendas_conversas')
    .select('conversa, ultima_mensagem_em')
    .eq('telefone', telefone)
    .maybeSingle();
  if (data?.conversa) {
    return { conversa: data.conversa as ConversaVendas, ultimaMensagemEm: data.ultima_mensagem_em as string };
  }
  // Contato salvo no banco (aba Contatos da Lia no Master) tem prioridade:
  // ele define o tipo e o roteiro. Sem registro, cai na lista do código.
  const contato = await buscarContatoLia(telefone);
  return { conversa: criarConversa(contato ?? buscarLead(telefone)), ultimaMensagemEm: null };
}

async function buscarContatoLia(telefone: string): Promise<{ empresa: string; segmento: string; roteiro: string } | null> {
  const d = telefone.replace(/\D/g, '');
  const nacional = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d;
  const chave = nacional.length === 11 && nacional[2] === '9' ? nacional.slice(0, 2) + nacional.slice(3) : nacional;
  const { data } = await db()
    .from('lia_contatos')
    .select('nome, tipo, roteiro, situacao')
    .eq('telefone', chave)
    .maybeSingle();
  if (!data || data.situacao === 'nao_quer' || data.situacao === 'pausado') return null;
  return { empresa: data.nome as string, segmento: data.tipo as string, roteiro: (data.roteiro as string) ?? 'v1' };
}

async function salvarConversa(
  telefone: string,
  conversa: ConversaVendas,
  opcoes: { followupEm?: string | null; marcarMensagem?: boolean } = {},
): Promise<void> {
  const agora = new Date().toISOString();
  const { error } = await db()
    .from('vendas_conversas')
    .upsert(
      {
        telefone,
        conversa,
        ...(opcoes.marcarMensagem ? { ultima_mensagem_em: agora } : {}),
        ...(opcoes.followupEm !== undefined ? { followup_em: opcoes.followupEm } : {}),
        atualizado_em: agora,
      },
      { onConflict: 'telefone' },
    );
  if (error) console.error('[vendas] falha ao salvar conversa', error);
}

async function alertarChristopher(telefone: string, conversa: ConversaVendas): Promise<void> {
  // Alerta no WhatsApp pessoal do Christopher, enviado DO número da Lia:
  // número do cliente + resumo da conversa, para ele chamar o lead.
  // Fora da janela de 24h usa o template utilitário alerta_lead_lia;
  // o e-mail fica como reserva.
  const resumo = [
    `Lia: um lead quer falar contigo 📞`,
    `Cliente: ${conversa.empresaLead ?? 'negócio não identificado'} — ${telefone}`,
    `Segmento: ${conversa.segmento ?? 'não informado'}`,
    `Profissionais: ${conversa.profissionais ?? 'não informado'}`,
    `Motivo: ${conversa.motivoHandoff ?? 'pediu atendimento humano'}`,
    'Chama ele do teu número pessoal — o número da Lia é só pra vender.',
  ].join('\n');
  const destino = process.env.CHRISTOPHER_WHATSAPP ?? '5551989477910';
  const conexao = conexaoVendas();
  let enviado = false;
  if (conexao) {
    enviado = await enviarTextoServicoMetaCloud(conexao, destino, resumo)
      .then(() => true)
      .catch(() => false);
    if (!enviado) {
      const { enviarTemplateMetaCloud } = await import('./whatsappService');
      enviado = await enviarTemplateMetaCloud(conexao, destino, 'alerta_lead_lia', {
        cliente: conversa.empresaLead ?? 'lead novo',
        servico: telefone,
        profissional: conversa.motivoHandoff ?? 'pediu atendimento humano',
      })
        .then(() => true)
        .catch(() => false);
    }
  }
  if (!enviado) {
    try {
      const { enviarEmail } = await import('./emailService');
      await enviarEmail({
        para: 'contato@pw.tec.br',
        assunto: `Lia: um lead pediu atendimento humano (${telefone})`,
        texto: resumo,
      });
    } catch (err) {
      console.error('[vendas] falha ao alertar Christopher', err);
    }
  }
}

/** Processa uma mensagem recebida no número de vendas. */
export async function processarMensagemDeVendas(telefoneBruto: string, texto: string): Promise<void> {
  const conexao = conexaoVendas();
  if (!conexao) return;
  const telefone = telefoneCanonicoMeta(telefoneBruto) ?? telefoneBruto;
  const { conversa } = await carregarConversa(telefone);
  try {
    const { data: cfg } = await db().from('plataforma_config').select('demo_acesso_texto').eq('id', 1).maybeSingle();
    conversa.demoAcesso = (cfg as { demo_acesso_texto?: string | null } | null)?.demo_acesso_texto ?? null;
  } catch { /* sem config, segue sem o texto demo */ }
  const resultado = await processarMensagemVendas(conversa, texto);
  if (!resultado) {
    // Bot desligado: só registra o contato, sem responder.
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    return;
  }
  const { respostas, acoes, conversa: atualizada, botoes } = resultado;
  let followupEm: string | null | undefined;
  for (let i = 0; i < respostas.length; i++) {
    const ultima = i === respostas.length - 1;
    if (ultima && botoes?.length) {
      await enviarInterativoMetaCloud(conexao, telefone, respostas[i], botoes).catch((err) =>
        console.error('[vendas] falha ao enviar resposta com botões', err),
      );
    } else {
      await enviarTextoServicoMetaCloud(conexao, telefone, respostas[i]).catch((err) =>
        console.error('[vendas] falha ao enviar resposta', err),
      );
    }
  }
  for (const acao of acoes) {
    if (acao === 'enviar_video') {
      const ehAcademia = /academia|artes marciais|jiu|muay|boxe|karat|jud|taekwondo|pilates/i.test(atualizada.segmento ?? '');
      const ehComercio = atualizada.roteiro === 'v2' || /comercio|comércio|loja|fruteira|padaria|ferragem|mercado/i.test(atualizada.segmento ?? '');
      const videoUrl = ehAcademia ? VIDEO_APRESENTACAO_ACADEMIA : ehComercio ? VIDEO_APRESENTACAO_COMERCIO : VIDEO_APRESENTACAO;
      await enviarVideoMetaCloud(conexao, telefone, videoUrl, 'Vídeo rapidinho mostrando a PlinWeb 🎬').catch((err) =>
        console.error('[vendas] falha ao enviar vídeo', err),
      );
    } else if (acao === 'agendar_followup') {
      followupEm = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
    } else if (acao === 'escalar_christopher') {
      await alertarChristopher(telefone, atualizada);
    } else if (acao === 'registrar_optout') {
      followupEm = null;
    }
  }
  if (atualizada.estado === 'encerrado' || atualizada.estado === 'handoff' || atualizada.optOut) {
    followupEm = null;
  }
  await salvarConversa(telefone, atualizada, { marcarMensagem: true, followupEm });
}

/**
 * Follow-ups vencidos: só envia dentro da janela de 24h do lead.
 * Fora da janela, espera o template de acompanhamento aprovado
 * (lia_acompanhamento) — enquanto ele não existe, não envia nada
 * fora da janela, para não violar a política da Meta.
 */
export async function processarFollowUpsVendas(): Promise<void> {
  const conexao = conexaoVendas();
  if (!conexao || process.env.SALES_BOT_ENABLED !== 'true') return;
  const { data } = await db()
    .from('vendas_conversas')
    .select('telefone, conversa, ultima_mensagem_em')
    .not('followup_em', 'is', null)
    .lte('followup_em', new Date().toISOString())
    .limit(20);
  for (const linha of data ?? []) {
    const telefone = String(linha.telefone);
    const conversa = linha.conversa as ConversaVendas;
    const ultima = linha.ultima_mensagem_em ? new Date(linha.ultima_mensagem_em as string).getTime() : 0;
    const dentroDaJanela = Date.now() - ultima < 24 * 60 * 60_000;
    if (!dentroDaJanela) continue; // aguarda template aprovado
    const followUp = gerarFollowUp(conversa);
    if (!followUp) {
      await salvarConversa(telefone, conversa, { followupEm: null });
      continue;
    }
    await enviarTextoServicoMetaCloud(conexao, telefone, followUp.texto).catch((err) =>
      console.error('[vendas] falha ao enviar follow-up', err),
    );
    const proximo =
      followUp.conversa.followUpsEnviados >= 2 ? null : new Date(Date.now() + 72 * 60 * 60_000).toISOString();
    await salvarConversa(telefone, followUp.conversa, { followupEm: proximo });
  }
}
