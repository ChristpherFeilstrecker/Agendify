import { db } from './empresaService';
import { telefoneCanonicoMeta } from '../utils/phoneDates';
import { enviarTextoServicoMetaCloud, enviarInterativoMetaCloud, enviarListaMetaCloud, enviarVideoMetaCloud, enviarImagemMetaCloud, type ConexaoWhatsapp } from './whatsappService';
import {
  criarConversa,
  gerarFollowUp,
  processarMensagemVendas,
  responderComIA,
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

let usarMeuNumeroCache = false;
let usarMeuNumeroCacheEm = 0;

/** "Usar meu número enquanto a Lia não libera" (Master → Modo Lia). */
export async function vendasNoMeuNumeroAtivo(): Promise<boolean> {
  if (Date.now() - usarMeuNumeroCacheEm < 30_000) return usarMeuNumeroCache;
  try {
    const { data } = await db().from('plataforma_config').select('vendas_no_meu_numero').eq('id', 1).maybeSingle();
    usarMeuNumeroCache = Boolean((data as { vendas_no_meu_numero?: boolean } | null)?.vendas_no_meu_numero);
  } catch {
    usarMeuNumeroCache = false;
  }
  usarMeuNumeroCacheEm = Date.now();
  return usarMeuNumeroCache;
}

export function usarMeuNumeroSync(): boolean {
  return usarMeuNumeroCache;
}

export function idNumeroPlataforma(): string {
  return process.env.PLATAFORMA_META_PHONE_NUMBER_ID ?? '1481971938332455';
}

function conexaoVendas(): ConexaoWhatsapp | null {
  const id = usarMeuNumeroCache ? idNumeroPlataforma() : process.env.VENDAS_META_PHONE_NUMBER_ID;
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

/** Humano respondeu pelo app no número da Lia (echo).
 * Abertura do dono (antes de qualquer engajamento): marca a conversa como
 * iniciada por ele — o Modo da Lia continua a venda quando o cliente
 * responder. Resposta no meio de uma conversa do robô: pausa 8h. */
export async function pausarVendasHumano(telefoneBruto: string): Promise<void> {
  const telefone = telefoneCanonicoMeta(telefoneBruto) ?? telefoneBruto;
  const { conversa } = await carregarConversa(telefone);
  const semEngajamento = conversa.estado === 'inicio' && !conversa.figurixEtapa && !conversa.origemEscolhida && !conversa.aguardandoEscolha;
  if (semEngajamento) conversa.iniciadaPorDono = true;
  else conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
  await salvarConversa(telefone, conversa);
}

/** Motor de fluxos editáveis (Master → Conversas): envia passos, segue botões. */
/** Foto real do Álbum Bíblia Kids (produto da empresa Figurix). */
async function fotoFigurix(): Promise<string | null> {
  try {
    const { data: empresa } = await db().from('empresas').select('id').eq('slug', 'figurix').maybeSingle();
    if (!empresa) return null;
    const { data: produto } = await db()
      .from('produtos_comercio')
      .select('imagem_url')
      .eq('empresa_id', (empresa as { id: string }).id)
      .not('imagem_url', 'is', null)
      .limit(1)
      .maybeSingle();
    return (produto as { imagem_url?: string | null } | null)?.imagem_url ?? null;
  } catch {
    return null;
  }
}

/**
 * Texto livre que o fluxo não entendeu: a IA tenta responder (fatos travados).
 * Se não conseguir, o caso entra na Fila do Dovakin — nunca silêncio seco.
 */
async function responderComIaFluxo(telefone: string, conversa: ConversaVendas, texto: string, instrucoesIa?: string | null): Promise<void> {
  const conexao = conexaoVendas();
  if (!conexao) return;
  const { responderComIA } = await import('./salesBot');
  const resposta = await responderComIA(conversa, texto, instrucoesIa);
  if (resposta === 'VISITA') {
    conversa.motivoHandoff = `Cliente aceitou visita: ${texto.slice(0, 200)}`;
    await seguirDestinoFluxo(telefone, conversa, (conversa.fluxoPasso ?? 'figurix:').split(':')[0], 'visita');
    return;
  }
  if (resposta) {
    conversa.iaUsos = (conversa.iaUsos ?? 0) + 1;
    conversa.iaSemAvanco = (conversa.iaSemAvanco ?? 0) + 1;
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    // Responde e devolve os botões do passo atual, pra conversa continuar andando.
    const { carregarFluxo, passoDoFluxo } = await import('./fluxoService');
    const [chaveAtual, passoAtualId] = (conversa.fluxoPasso ?? '').split(':');
    const passoAtual = chaveAtual && passoAtualId ? passoDoFluxo(await carregarFluxo(chaveAtual), passoAtualId) : null;
    const botoes = (passoAtual?.botoes ?? []).filter((b) => b.titulo.trim());
    if (botoes.length > 0 && botoes.length <= 3) {
      await enviarInterativoMetaCloud(conexao, telefone, resposta, botoes.map((b, i) => ({ id: `fluxo:${i}`, titulo: b.titulo.slice(0, 20) }))).catch((err) => console.error('[fluxo] falha ao enviar resposta IA com botões', err));
    } else {
      await enviarTextoServicoMetaCloud(conexao, telefone, resposta).catch((err) => console.error('[fluxo] falha ao enviar resposta IA', err));
    }
    // IA respondeu 3x sem a conversa avançar de passo: Dovakin tenta vender (Fila).
    if ((conversa.iaSemAvanco ?? 0) >= 3) {
      const { criarCasoFila } = await import('./filaService');
      await criarCasoFila({ telefone, origem: 'lia_fluxo', pergunta: texto, contexto: { fluxo: conversa.fluxoPasso ?? '', motivo: 'IA respondeu sem avançar a venda — Dovakin tenta vender' } }).catch((err) => console.error('[fluxo] falha ao criar caso de venda na fila', err));
      conversa.filaPendente = true;
      conversa.iaSemAvanco = 0;
      conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
      await salvarConversa(telefone, conversa, { marcarMensagem: true });
      await enviarTextoServicoMetaCloud(conexao, telefone, 'Deixa eu verificar uma coisinha aqui e já te retorno, tá? 😊').catch((err) => console.error('[fluxo] falha ao avisar fila de venda', err));
    }
    return;
  }
  // IA não resolveu: Fila do Dovakin revisa e responde.
  const { criarCasoFila } = await import('./filaService');
  await criarCasoFila({ telefone, origem: 'lia_fluxo', pergunta: texto, contexto: { fluxo: conversa.fluxoPasso ?? '', segmento: conversa.segmento ?? '' } }).catch((err) => console.error('[fluxo] falha ao criar caso na fila', err));
  conversa.filaPendente = true;
  conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
  await salvarConversa(telefone, conversa, { marcarMensagem: true });
  await enviarTextoServicoMetaCloud(conexao, telefone, 'Boa pergunta! 😊 Vou verificar aqui e já te retorno, tá?').catch((err) => console.error('[fluxo] falha ao avisar fila', err));
}

async function enviarPassoFluxo(
  telefone: string,
  conversa: ConversaVendas,
  fluxoChave: string,
  passoId: string,
  variaveis: Record<string, string> = {},
): Promise<void> {
  const conexao = conexaoVendas();
  if (!conexao) return;
  const { carregarFluxo, passoDoFluxo, aplicarVariaveis } = await import('./fluxoService');
  const fluxo = await carregarFluxo(fluxoChave);
  const passo = passoDoFluxo(fluxo, passoId) ?? fluxo.passos[0];
  if (!passo) return;
  conversa.fluxoPasso = `${fluxoChave}:${passo.id}`;
  conversa.iaSemAvanco = 0;
  await salvarConversa(telefone, conversa, { marcarMensagem: true });
  const texto = aplicarVariaveis(passo.texto, variaveis);
  const botoes = passo.botoes.filter((b) => b.titulo.trim());
  if (passo.tipo === 'foto') {
    const foto = await fotoFigurix();
    if (foto) {
      await enviarImagemMetaCloud(conexao, telefone, foto, texto).catch((err) => console.error('[fluxo] falha ao enviar foto', err));
      if (botoes.length > 0) {
        await enviarInterativoMetaCloud(conexao, telefone, 'O que achou? 😊', botoes.map((b, i) => ({ id: `fluxo:${i}`, titulo: b.titulo.slice(0, 20) }))).catch((err) => console.error('[fluxo] falha ao enviar botões da foto', err));
      }
      return;
    }
    // Sem foto cadastrada: segue com o texto normal.
  }
  if (botoes.length === 0) {
    await enviarTextoServicoMetaCloud(conexao, telefone, texto).catch((err) => console.error('[fluxo] falha ao enviar passo', err));
  } else if (botoes.length <= 3) {
    await enviarInterativoMetaCloud(conexao, telefone, texto, botoes.map((b, i) => ({ id: `fluxo:${i}`, titulo: b.titulo.slice(0, 20) }))).catch((err) => console.error('[fluxo] falha ao enviar botões', err));
  } else {
    await enviarListaMetaCloud(conexao, telefone, texto, 'Escolher', botoes.map((b, i) => ({ id: `fluxo:${i}`, titulo: b.titulo.slice(0, 24) }))).catch((err) => console.error('[fluxo] falha ao enviar lista', err));
  }
}

/** Segue o destino de um botão: passo, "ia", "humano", "vendas", "figurix" ou "fim". */
async function seguirDestinoFluxo(telefone: string, conversa: ConversaVendas, fluxoChave: string, destino: string): Promise<void> {
  const conexao = conexaoVendas();
  if (!conexao) return;
  if (destino === 'ia') {
    conversa.atendimentoIa = true;
    conversa.aguardandoEscolha = false;
    conversa.aguardandoOutros = false;
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Pode perguntar! 😊 Me diz tua dúvida que eu tento te responder por aqui.').catch((err) => console.error('[fluxo] falha ao abrir IA', err));
    return;
  }
  if (destino === 'humano') {
    conversa.motivoHandoff = conversa.motivoHandoff ?? 'Cliente pediu atendimento humano no fluxo.';
    conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
    conversa.figurixEtapa = 'humano';
    conversa.figurixPausaDesde = new Date().toISOString();
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    await enviarTextoServicoMetaCloud(conexao, telefone, usarMeuNumeroCache ? 'Beleza! Sou eu mesmo por aqui — já te respondo. 🙏' : 'Perfeito! Já avisei o vendedor. Ele continua contigo por aqui mesmo. 🙏').catch((err) => console.error('[fluxo] falha ao escalar', err));
    await alertarChristopher(telefone, conversa).catch((err) => console.error('[fluxo] falha ao alertar', err));
    return;
  }
  if (destino === 'vendas') {
    conversa.origemEscolhida = 'agendamento';
    conversa.aguardandoEscolha = false;
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    await processarMensagemDeVendas(telefone, 'quero conhecer o sistema de agendamento');
    return;
  }
  if (destino === 'figurix') {
    conversa.origemEscolhida = 'figurix';
    conversa.aguardandoEscolha = false;
    await enviarPassoFluxo(telefone, conversa, 'figurix', 'inicio');
    return;
  }
  if (destino === 'visita') {
    // Cliente topou uma visita sem compromisso: registra na aba Metas e
    // pergunta que dia/horário fica bom pra receberem.
    const { criarCasoFila } = await import('./filaService');
    let nomeVisita: string | null = null;
    try {
      const { data: ct } = await db().from('lia_contatos').select('nome, telefone').limit(200);
      const alvo = telefone.replace(/\D/g, '');
      const achado = (ct ?? []).find((c: { telefone?: string }) => {
        const t = String(c.telefone ?? '').replace(/\D/g, '');
        return t.endsWith(alvo.slice(-8)) || alvo.endsWith(t.slice(-8));
      }) as { nome?: string } | undefined;
      nomeVisita = achado?.nome ?? null;
    } catch { /* sem nome, segue com o telefone */ }
    const caso = await criarCasoFila({
      telefone,
      nome: nomeVisita,
      origem: 'visita',
      status: 'visita_pendente',
      pergunta: conversa.motivoHandoff ?? 'Cliente aceitou uma visita sem compromisso para conhecer o produto pessoalmente.',
      contexto: { fluxo: conversa.fluxoPasso ?? '', segmento: conversa.segmento ?? '' },
    }).catch((err) => { console.error('[fluxo] falha ao registrar visita', err); return null; });
    conversa.visitaEtapa = 'perguntando_dia';
    conversa.visitaId = caso?.id ?? null;
    conversa.pausadoAte = null;
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    const perguntaDia = usarMeuNumeroCache
      ? 'Que bom! 😊 Que dia e horário fica bom pra vocês me receberem? Pode me dizer 1 ou 2 opções que eu vejo na minha agenda.'
      : 'Que bom! 😊 Que dia e horário fica bom pra vocês receberem o Christopher? Pode me dizer 1 ou 2 opções que ele vê na agenda.';
    await enviarTextoServicoMetaCloud(conexao, telefone, perguntaDia).catch((err) => console.error('[fluxo] falha ao perguntar dia da visita', err));
    return;
  }
  if (destino === 'separar') {
    conversa.pedidoEtapa = 'dados';
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    const qtdTxt = conversa.fluxoQtd ? ` os ${conversa.fluxoQtd} álbuns` : ' teus álbuns';
    await enviarTextoServicoMetaCloud(conexao, telefone, `Combinado! 🙏 Eu produzo os álbuns por venda, então já vou deixar${qtdTxt} na produção. Me passa o nome da igreja, a cidade e o dia que fica bom pra entrega ou retirada.`).catch((err) => console.error('[pedido] falha ao pedir dados', err));
    return;
  }
  if (destino === 'fim') {
    conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    return;
  }
  await enviarPassoFluxo(telefone, conversa, fluxoChave, destino, variaveisFluxo(conversa));
}

function variaveisFluxo(conversa: ConversaVendas): Record<string, string> {
  const qtd = conversa.fluxoQtd ?? 0;
  const total = qtd >= 20 ? qtd * 13.9 : qtd >= 10 ? qtd * 15.9 : qtd * 17.9;
  return {
    qtd: String(qtd),
    total: total.toFixed(2).replace('.', ','),
    parcela3: (total / 3).toFixed(2).replace('.', ','),
    nome: conversa.empresaLead ?? '',
  };
}

/** Modo Figurix da Lia: roteiro de venda do Álbum Bíblia Kids (fluxo editável). */
async function processarFigurixVendas(telefone: string, texto: string, conversa: ConversaVendas): Promise<void> {
  const conexao = conexaoVendas();
  if (!conexao) return;
  const t = texto.trim().toLowerCase();
  const salvar = async () => salvarConversa(telefone, conversa, { marcarMensagem: true });
  const { carregarFluxo, passoDoFluxo } = await import('./fluxoService');
  const fluxo = await carregarFluxo('figurix');
  const passoAtualId = conversa.fluxoPasso?.startsWith('figurix:') ? conversa.fluxoPasso.slice('figurix:'.length) : null;
  const passoAtual = passoAtualId ? passoDoFluxo(fluxo, passoAtualId) : null;

  const pausarSilencioso = async () => {
    conversa.figurixEtapa = 'humano';
    conversa.figurixPausaDesde = new Date().toISOString();
    conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
    await salvar();
  };

  // Pausa humana ativa: silêncio (a pausa geral já barra antes, aqui é reforço).
  if (conversa.figurixEtapa === 'humano' && conversa.figurixPausaDesde) {
    const desde = new Date(conversa.figurixPausaDesde).getTime();
    if (Date.now() - desde < 8 * 60 * 60_000) { await salvar(); return; }
    conversa.figurixEtapa = null;
    conversa.fluxoPasso = null;
  }

  // Botão do passo atual?
  if (passoAtual) {
    const botao = passoAtual.botoes.find((b) => b.titulo.trim().toLowerCase() === t);
    if (botao) {
      if (botao.destino === 'humano') conversa.motivoHandoff = `Figurix: ${texto.slice(0, 200)}`;
      await seguirDestinoFluxo(telefone, conversa, 'figurix', botao.destino);
      return;
    }
    // Passo de quantidade: espera um número.
    if (passoAtual.tipo === 'pergunta_qtd') {
      const numero = texto.replace(/\D/g, '');
      const qtd = numero ? parseInt(numero, 10) : NaN;
      if (!Number.isNaN(qtd) && qtd > 0 && qtd <= 10000) {
        conversa.fluxoQtd = qtd;
        await enviarPassoFluxo(telefone, conversa, 'figurix', qtd >= 20 ? 'qtd_ok' : qtd >= 10 ? 'qtd_medio' : 'qtd_menor', variaveisFluxo(conversa));
        return;
      }
      // Sem número: provavelmente igreja/cidade — escala com o texto.
      conversa.motivoHandoff = `Figurix: ${texto.slice(0, 300)}`;
      await seguirDestinoFluxo(telefone, conversa, 'figurix', 'humano');
      return;
    }
    // Intenções claras em texto livre.
    if (/(preç|valor|quanto|custa|pacote)/.test(t)) { await enviarPassoFluxo(telefone, conversa, 'figurix', 'precos'); return; }
    if (/(quero|comprar|pedir|encomendar|separar|reservar)/.test(t)) { await enviarPassoFluxo(telefone, conversa, 'figurix', 'qtd'); return; }
    if (/(falar com|atendente|humano|pessoa de verdade|vendedor)/.test(t)) {
      conversa.motivoHandoff = `Figurix: ${texto.slice(0, 200)}`;
      await seguirDestinoFluxo(telefone, conversa, 'figurix', 'humano');
      return;
    }
    if (/(foto|imagem|ver o álbum|ver o album|como é|como e)/.test(t)) { await enviarPassoFluxo(telefone, conversa, 'figurix', 'foto'); return; }
    if (/(visita|pessoalmente|passa aqui|vem aqui|mostrar pessoalmente|pode vir|quero ver pessoalmente)/.test(t)) { await enviarPassoFluxo(telefone, conversa, 'figurix', 'oferta_visita'); return; }
    // Texto livre que o fluxo não entendeu: a IA tenta responder; se não der, Fila do Dovakin.
    await responderComIaFluxo(telefone, conversa, texto, fluxo.instrucoes_ia);
    return;
  }

  // Primeiro contato no modo Figurix.
  await enviarPassoFluxo(telefone, conversa, 'figurix', 'inicio');
}

/** Conexão do número de vendas para outros serviços (fila do Dovakin). */
export function conexaoVendasPublica() {
  return conexaoVendas();
}

/** Libera a conversa após resposta da fila: Lia volta a atender com IA. */
export async function liberarConversaFila(telefone: string): Promise<void> {
  const { conversa } = await carregarConversa(telefone);
  conversa.pausadoAte = null;
  conversa.atendimentoIa = true;
  conversa.filaPendente = false;
  await salvarConversa(telefone, conversa, { marcarMensagem: true });
}

/** Alerta de caso escalado da fila para o Christopher. */
export async function alertarChristopherFila(telefone: string, nome: string | null, pergunta: string, motivo: string): Promise<void> {
  const { conversa } = await carregarConversa(telefone);
  conversa.motivoHandoff = `Fila: ${pergunta.slice(0, 300)} (${motivo})`;
  if (nome && !conversa.empresaLead) conversa.empresaLead = nome;
  await alertarChristopher(telefone, conversa);
}

/** Confirmação de cadastro de representante no WhatsApp, pelo número da Lia. */
export async function enviarConfirmacaoRepresentante(nome: string, codigo: string, whatsapp: string): Promise<boolean> {
  const conexao = conexaoVendas();
  if (!conexao) return false;
  const destino = telefoneCanonicoMeta(whatsapp.replace(/\D/g, '')) ?? whatsapp.replace(/\D/g, '');
  const texto = [
    `Olá, ${nome}! 🎉 Teu cadastro de representante da PlinWeb está confirmado.`,
    '',
    'Guarda estes links — são as tuas ferramentas de venda:',
    '',
    `🖥️ Teu painel de vendas (cadastrar clientes e acompanhar comissões):\nhttps://pw.tec.br/${codigo}/cadastro\nLogin: teu código ${codigo} e a senha que tu criaste.`,
    '',
    '📺 Tutoriais em vídeo (pra ti aprender e pra mostrar aos clientes):\nhttps://pw.tec.br/tutoriais',
    '',
    '💜 Demonstração Studio Bella (pra ver o sistema funcionando):\nhttps://pw.tec.br/studio-bella\nPainel de teste: https://pw.tec.br/admin/studio-bella (usuário admin, senha admin123)',
    '',
    'Boas vendas! 🙏',
  ].join('\n');
  return enviarTextoServicoMetaCloud(conexao, destino, texto).then(() => true).catch((err) => {
    console.error('[vendas] falha na confirmação de representante', err);
    return false;
  });
}

/** Christopher confirmou/propôs: IA volta a falar com o cliente com botões. */
export async function enviarPropostaVisita(telefone: string, visitaId: string, texto: string): Promise<void> {
  await vendasNoMeuNumeroAtivo();
  const conexao = conexaoVendas();
  if (!conexao) return;
  const { conversa } = await carregarConversa(telefone);
  conversa.visitaEtapa = 'proposta';
  conversa.visitaId = visitaId;
  conversa.pausadoAte = null;
  await salvarConversa(telefone, conversa, { marcarMensagem: true });
  await enviarInterativoMetaCloud(conexao, telefone, texto, [
    { id: 'visita:combinado', titulo: 'Combinado!' },
    { id: 'visita:outro', titulo: 'Outro dia' },
  ]).catch((err) => console.error('[visita] falha ao enviar proposta', err));
}

/** Christopher não pode no dia sugerido: IA pede outro dia. */
export async function pedirOutroDiaConversa(telefone: string, visitaId: string): Promise<void> {
  await vendasNoMeuNumeroAtivo();
  const conexao = conexaoVendas();
  if (!conexao) return;
  const { conversa } = await carregarConversa(telefone);
  conversa.visitaEtapa = 'perguntando_dia';
  conversa.visitaId = visitaId;
  conversa.pausadoAte = null;
  await salvarConversa(telefone, conversa, { marcarMensagem: true });
  await enviarTextoServicoMetaCloud(conexao, telefone, 'Nesse dia não vou conseguir 😕 Que outro dia e horário fica bom pra vocês?').catch((err) => console.error('[visita] falha ao pedir outro dia', err));
}

/** Conversa de visita em andamento: dia sugerido, espera e confirmação. */
async function processarVisitaConversa(telefone: string, texto: string, conversa: ConversaVendas): Promise<boolean> {
  if (!conversa.visitaEtapa) return false;
  const conexao = conexaoVendas();
  if (!conexao) return true;
  const t = texto.trim().toLowerCase();
  const { registrarDiaSugerido, marcarVisitaAgendada } = await import('./filaService');

  if (conversa.visitaEtapa === 'proposta') {
    if (/(combinado|pode ser|perfeito|fechado|ok|sim)/.test(t) && !/(outro|não|nao)/.test(t)) {
      if (conversa.visitaId) await marcarVisitaAgendada(conversa.visitaId).catch(() => undefined);
      conversa.visitaEtapa = null;
      conversa.fluxoPasso = null;
      await salvarConversa(telefone, conversa, { marcarMensagem: true });
      await enviarTextoServicoMetaCloud(conexao, telefone, 'Perfeito, combinado! 🙏 Te espero então. Qualquer coisa me chama por aqui.').catch((err) => console.error('[visita] falha ao confirmar', err));
      return true;
    }
    if (/(outro|não|nao)/.test(t)) {
      conversa.visitaEtapa = 'perguntando_dia';
      await salvarConversa(telefone, conversa, { marcarMensagem: true });
      await enviarTextoServicoMetaCloud(conexao, telefone, 'Sem problema! Que outro dia e horário fica bom pra vocês?').catch((err) => console.error('[visita] falha ao pedir outro dia', err));
      return true;
    }
    // Texto livre na proposta: trata como novo dia sugerido.
    conversa.visitaEtapa = 'perguntando_dia';
  }

  if (conversa.visitaEtapa === 'perguntando_dia') {
    if (conversa.visitaId) await registrarDiaSugerido(conversa.visitaId, texto).catch(() => undefined);
    conversa.visitaEtapa = 'aguardando_chris';
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    conversa.visitaAvisouEspera = false;
    const aviso = usarMeuNumeroCache
      ? 'Perfeito, anotei! 😊 Vou ver na minha agenda se consigo nesse dia. Assim que eu tiver uma resposta eu retorno. Gostaria de tirar mais alguma dúvida?'
      : 'Perfeito, anotei! 😊 O Christopher vai ver na agenda dele. Assim que ele tiver uma resposta eu retorno. Gostaria de tirar mais alguma dúvida?';
    await enviarTextoServicoMetaCloud(conexao, telefone, aviso).catch((err) => console.error('[visita] falha ao avisar espera', err));
    return true;
  }

  // aguardando_chris: IA segue atendendo; sobre o dia, só avisa que está vendo.
  if (/^(certo|ok|beleza|combinado|tá bom|ta bom|perfeito|obrigado|obrigada|valeu|entendi|show)[!. ]*$/.test(t)) {
    if (!conversa.visitaAvisouEspera) {
      conversa.visitaAvisouEspera = true;
      await salvarConversa(telefone, conversa, { marcarMensagem: true });
      await enviarTextoServicoMetaCloud(conexao, telefone, 'Então te aviso assim que possível 🙏').catch((err) => console.error('[visita] falha ao avisar espera', err));
    } else {
      await salvarConversa(telefone, conversa, { marcarMensagem: true });
    }
    return true;
  }
  if (/(dia|horario|horário|quando|visita|agenda|confirm)/.test(t)) {
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Ainda estou vendo minha agenda — assim que eu tiver uma resposta eu retorno, tá? 😊').catch((err) => console.error('[visita] falha ao avisar espera', err));
    return true;
  }
  const { carregarFluxo } = await import('./fluxoService');
  const instrucoes = (await carregarFluxo('figurix').catch(() => null))?.instrucoes_ia ?? null;
  await responderComIaFluxo(telefone, conversa, texto, `${instrucoes ?? ''} Contexto: há uma visita aguardando confirmação de agenda; se perguntarem do dia, diga que assim que tiver resposta avisa.`);
  return true;
}

/** Pedido Figurix: dados → forma de pagamento → aviso pro Christopher produzir. */
async function processarPedidoConversa(telefone: string, texto: string, conversa: ConversaVendas): Promise<boolean> {
  if (!conversa.pedidoEtapa) return false;
  const conexao = conexaoVendas();
  if (!conexao) return true;
  const t = texto.trim().toLowerCase();
  if (conversa.pedidoEtapa === 'dados') {
    conversa.pedidoDados = texto.slice(0, 500);
    conversa.pedidoEtapa = 'forma';
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    await enviarInterativoMetaCloud(conexao, telefone, 'Perfeito, anotei! 😊 O pagamento é na retirada — tu preferes Pix ou cartão? Se quiseres pagar antes, também posso te mandar o QR do Pix por aqui.', [
      { id: 'pedido:pix', titulo: 'Pix na retirada' },
      { id: 'pedido:cartao', titulo: 'Cartão na retirada' },
      { id: 'pedido:antes', titulo: 'Pagar antes no Pix' },
    ]).catch((err) => console.error('[pedido] falha ao perguntar forma', err));
    return true;
  }
  // forma
  let forma: string | null = null;
  if (/(antes|agora|qr|manda)/.test(t)) forma = 'pix_antes';
  else if (/(cart[aã]o|credito|crédito)/.test(t)) forma = 'cartao_retirada';
  else if (/pix/.test(t)) forma = 'pix_retirada';
  if (!forma) {
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Só pra confirmar: Pix na retirada, cartão na retirada ou queres que eu te mande o QR pra pagar antes? 😊').catch((err) => console.error('[pedido] falha ao repetir forma', err));
    return true;
  }
  const qtd = conversa.fluxoQtd ?? 0;
  const total = qtd >= 20 ? qtd * 13.9 : qtd >= 10 ? qtd * 15.9 : qtd * 17.9;
  const { criarCasoFila } = await import('./filaService');
  let nomePedido: string | null = null;
  try {
    const { data: ct } = await db().from('lia_contatos').select('nome, telefone').limit(200);
    const alvo = telefone.replace(/\D/g, '');
    const achado = (ct ?? []).find((c: { telefone?: string }) => String(c.telefone ?? '').replace(/\D/g, '').endsWith(alvo.slice(-8))) as { nome?: string } | undefined;
    nomePedido = achado?.nome ?? null;
  } catch { /* segue sem nome */ }
  const caso = await criarCasoFila({
    telefone,
    nome: nomePedido,
    origem: 'pedido',
    status: 'pedido_produzir',
    pergunta: `Pedido: ${qtd} álbuns — R$ ${total.toFixed(2).replace('.', ',')} — pagamento: ${forma === 'pix_antes' ? 'Pix antes (QR enviado)' : forma === 'cartao_retirada' ? 'cartão na retirada' : 'Pix na retirada'}. Dados: ${conversa.pedidoDados ?? ''}`,
    contexto: { qtd, total, forma, dados: conversa.pedidoDados ?? '' },
  }).catch((err) => { console.error('[pedido] falha ao registrar', err); return null; });
  conversa.pedidoEtapa = null;
  conversa.pedidoDados = null;
  conversa.fluxoPasso = null;
  await salvarConversa(telefone, conversa, { marcarMensagem: true });
  if (forma === 'pix_antes' && caso) {
    const { enviarQrPedido } = await import('./filaService');
    const ok = await enviarQrPedido(caso.id).catch(() => false);
    await enviarTextoServicoMetaCloud(conexao, telefone, ok ? 'Te mandei o QR do Pix aí em cima 😊 Assim que o pagamento cair, te confirmo por aqui. E já vou deixar teus álbuns na produção — te aviso quando estiverem prontos. 🙏' : 'Vou te mandar o QR do Pix já já 😊 E já vou deixar teus álbuns na produção — te aviso quando estiverem prontos. 🙏').catch((err) => console.error('[pedido] falha ao confirmar pix antes', err));
  } else {
    const formaTxt = forma === 'cartao_retirada' ? 'no cartão' : 'no Pix';
    await enviarTextoServicoMetaCloud(conexao, telefone, `Combinado! 🎉 Pedido anotado: ${qtd} álbuns, pagamento ${formaTxt} na retirada. Eu produzo por venda, então já vou deixar os teus na produção e te aviso aqui quando estiverem prontos. 🙏`).catch((err) => console.error('[pedido] falha ao confirmar', err));
  }
  if (!usarMeuNumeroCache) await alertarChristopher(telefone, conversa).catch((err) => console.error('[pedido] falha ao alertar', err));
  return true;
}

/** Processa uma mensagem recebida no número de vendas. */
export async function processarMensagemDeVendas(telefoneBruto: string, texto: string, opts?: { viaMeuNumero?: boolean }): Promise<void> {
  await vendasNoMeuNumeroAtivo();
  const conexao = conexaoVendas();
  if (!conexao) return;
  const telefone = telefoneCanonicoMeta(telefoneBruto) ?? telefoneBruto;
  const { conversa } = await carregarConversa(telefone);
  // No número pessoal do Christopher, o robô SÓ continua conversas de
  // contatos da Lia que ELE iniciou. Qualquer outra pessoa: silêncio.
  if (opts?.viaMeuNumero) {
    const contato = await buscarContatoLia(telefone).catch(() => null);
    if (!conversa.iniciadaPorDono || !contato) return;
  }
  // Humano assumiu pelo app (echo): silêncio até a pausa vencer.
  if (conversa.pausadoAte && new Date(conversa.pausadoAte).getTime() > Date.now()) {
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    return;
  }
  // Pedido em andamento (dados / forma de pagamento).
  if (await processarPedidoConversa(telefone, texto, conversa)) return;
  // Visita em andamento (dia sugerido / aguardando Christopher / proposta).
  if (await processarVisitaConversa(telefone, texto, conversa)) return;
  // Fluxo representante: pessoa respondeu nome/cidade/experiência → passa pro Christopher.
  if (conversa.representanteEtapa === 'dados') {
    conversa.representanteEtapa = null;
    conversa.motivoHandoff = `Quer ser representante: ${texto.slice(0, 300)}`;
    conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Perfeito, anotei! 🙏 Vou passar teus dados pro Christopher, que cuida dos representantes. Ele te chama por aqui pra conversar sobre como funciona na tua cidade.').catch((err) => console.error('[vendas] falha ao fechar representante', err));
    await alertarChristopher(telefone, conversa).catch((err) => console.error('[vendas] falha ao alertar representante', err));
    return;
  }
  // Cliente pediu atendente: a IA tenta responder; se não conseguir,
  // passa pro técnico (Christopher) com aviso no WhatsApp pessoal dele.
  if (conversa.atendimentoIa) {
    const t = texto.trim().toLowerCase();
    const fluxoIa = conversa.fluxoPasso?.startsWith('figurix:') ? 'figurix' : 'saudacao';
    const { carregarFluxo: carregarFluxoIa } = await import('./fluxoService');
    const instrucoesIa = (await carregarFluxoIa(fluxoIa).catch(() => null))?.instrucoes_ia ?? null;
    const respostaIa = /(falar com|atendente|humano|técnico|tecnico|pessoa de verdade)/.test(t) ? null : await responderComIA(conversa, texto, instrucoesIa).catch(() => null);
    if (respostaIa) {
      await salvarConversa(telefone, conversa, { marcarMensagem: true });
      await enviarTextoServicoMetaCloud(conexao, telefone, respostaIa).catch((err) => console.error('[vendas] falha na resposta da IA atendente', err));
      return;
    }
    conversa.atendimentoIa = false;
    const pediuHumano = /(falar com|atendente|humano|técnico|tecnico|pessoa de verdade)/.test(t);
    if (!pediuHumano) {
      // Fila do Dovakin: ele revisa antes de escalar para o Christopher.
      const { criarCasoFila } = await import('./filaService');
      const caso = await criarCasoFila({
        telefone,
        nome: conversa.empresaLead,
        origem: 'lia',
        pergunta: texto,
        contexto: { motivoHandoff: conversa.motivoHandoff ?? null },
      }).catch(() => null);
      if (caso) {
        conversa.filaPendente = true;
        conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
        await enviarTextoServicoMetaCloud(conexao, telefone, 'Boa pergunta! 😊 Vou verificar isso direitinho e já te retorno por aqui, tá?').catch((err) => console.error('[vendas] falha ao avisar fila', err));
        return;
      }
    }
    conversa.motivoHandoff = `Atendimento: ${texto.slice(0, 200)}`;
    conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Vou passar teu atendimento pro nosso técnico, o Christopher. Ele te chama por aqui pra resolver, tá? 🙏').catch((err) => console.error('[vendas] falha ao passar pro técnico', err));
    await alertarChristopher(telefone, conversa).catch((err) => console.error('[vendas] falha ao alertar técnico', err));
    return;
  }
  // Cliente chamou a Lia primeiro: fluxo de saudação editável (Master → Conversas).
  if (!conversa.iniciadaPorDono) {
    if (conversa.origemEscolhida === 'figurix') {
      await processarFigurixVendas(telefone, texto, conversa);
      return;
    }
    if (!conversa.origemEscolhida) {
      const t = texto.trim().toLowerCase();
      const { carregarFluxo, passoDoFluxo } = await import('./fluxoService');
      const fluxo = await carregarFluxo('saudacao');
      const passoAtualId = conversa.fluxoPasso?.startsWith('saudacao:') ? conversa.fluxoPasso.slice('saudacao:'.length) : null;
      const passoAtual = passoAtualId ? passoDoFluxo(fluxo, passoAtualId) : null;
      // Botão do passo atual?
      if (passoAtual) {
        const botao = passoAtual.botoes.find((b) => b.titulo.trim().toLowerCase() === t);
        if (botao) {
          await seguirDestinoFluxo(telefone, conversa, 'saudacao', botao.destino);
          return;
        }
      }
      // Intenção clara em texto livre entra direto no passo certo.
      const querGospel = t === 'produtos gospel' || /(gospel|álbum|album|figurinha|figurix|bíblia|biblia|igreja|ebd)/.test(t);
      const querAgendamento = t === 'sistema de agendamento' || /(agendamento|sistema|plano|aplicativo)/.test(t);
      const querAtendente = t === 'falar com o atendente' || /(falar com|atendente|suporte|ajuda|problema)/.test(t);
      const querRepresentante = t === 'quero ser representante' || t === 'ser representante' || /(representante|revender|vender a plinweb|trabalhar com vocês|trabalhar com voces)/.test(t);
      const querDuvidas = t === 'tirar dúvidas' || t === 'tirar duvidas';
      if (querDuvidas) { await seguirDestinoFluxo(telefone, conversa, 'saudacao', 'ia'); return; }
      if (querRepresentante) { await enviarPassoFluxo(telefone, conversa, 'saudacao', 'representante'); return; }
      if (querAtendente) { await enviarPassoFluxo(telefone, conversa, 'saudacao', 'atendente'); return; }
      if (querGospel) { await enviarPassoFluxo(telefone, conversa, 'saudacao', 'gospel'); return; }
      if (querAgendamento) {
        conversa.origemEscolhida = 'agendamento';
        conversa.aguardandoEscolha = false;
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
      } else if (!passoAtual) {
        conversa.aguardandoEscolha = true;
        await enviarPassoFluxo(telefone, conversa, 'saudacao', 'inicio');
        return;
      } else {
        // Respondeu fora das opções: a IA tenta responder a dúvida; se não der, Fila do Dovakin.
        await responderComIaFluxo(telefone, conversa, texto, fluxo.instrucoes_ia);
        return;
      }
    }
  }
  // Modo da Lia (Master): desativado | figurix | agendamento.
  // Vale para conversa iniciada pelo dono; quem escolheu agendamento segue o roteiro de planos.
  let liaModo = 'agendamento';
  try {
    const { data: cfgModo } = await db().from('plataforma_config').select('lia_modo').eq('id', 1).maybeSingle();
    liaModo = (cfgModo as { lia_modo?: string | null } | null)?.lia_modo ?? 'agendamento';
  } catch { /* coluna ainda não criada: segue agendamento */ }
  if (conversa.iniciadaPorDono && liaModo === 'desativado') {
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    return;
  }
  if (conversa.iniciadaPorDono && liaModo === 'figurix') {
    await processarFigurixVendas(telefone, texto, conversa);
    return;
  }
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
    } else if (acao === 'registrar_visita') {
      const { criarCasoFila } = await import('./filaService');
      const casoVisita = await criarCasoFila({ telefone, nome: null, origem: 'visita', status: 'visita_pendente', pergunta: atualizada.motivoHandoff ?? 'Cliente aceitou uma visita sem compromisso.', contexto: { segmento: atualizada.segmento ?? '' } }).catch((err) => { console.error('[vendas] falha ao registrar visita', err); return null; });
      atualizada.visitaId = casoVisita?.id ?? null;
      atualizada.visitaEtapa = 'perguntando_dia';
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
