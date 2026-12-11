import { db } from './empresaService';
import { telefoneCanonicoMeta } from '../utils/phoneDates';
import { enviarTextoServicoMetaCloud, enviarInterativoMetaCloud, enviarListaMetaCloud, enviarVideoMetaCloud, type ConexaoWhatsapp } from './whatsappService';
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

/** Modo Figurix da Lia: roteiro de venda do Álbum Bíblia Kids. */
async function processarFigurixVendas(telefone: string, texto: string, conversa: ConversaVendas): Promise<void> {
  const conexao = conexaoVendas();
  if (!conexao) return;
  const t = texto.trim().toLowerCase();
  const salvar = async () => salvarConversa(telefone, conversa, { marcarMensagem: true });
  const menu = async () => {
    conversa.figurixEtapa = 'menu';
    await salvar();
    await enviarInterativoMetaCloud(conexao, telefone,
      'Oi! Aqui é o Figurix 📖 O Álbum Bíblia Kids tem 198 figurinhas das histórias da Bíblia (da Criação até Neemias), com checklist, feito à mão. Parte do lucro ajuda a levar álbuns para outras crianças: você compra, outra criança recebe. ❤️\n\nComo posso te ajudar?',
      [
        { id: 'figurix:precos', titulo: 'Preços e pacotes' },
        { id: 'figurix:quero', titulo: 'Quero p/ minha igreja' },
        { id: 'figurix:humano', titulo: 'Falar com o vendedor' },
      ]).catch((err) => console.error('[figurix-vendas] falha no menu', err));
  };
  const precos = async () => {
    conversa.figurixEtapa = 'menu';
    await salvar();
    await enviarInterativoMetaCloud(conexao, telefone,
      'Os preços do Álbum Bíblia Kids:\n\n• 1 álbum: R$ 19,90\n• Igreja (20 álbuns ou mais): R$ 12,90 cada, com entrega pessoal gratuita no Vale dos Sinos (Taquara, Parobé, Novo Hamburgo e região)\n• Abaixo de 20, o frete é calculado pelo CEP, sem surpresa\n\nQuantas crianças são na tua turma?',
      [
        { id: 'figurix:quero', titulo: 'Quero p/ minha igreja' },
        { id: 'figurix:humano', titulo: 'Falar com o vendedor' },
      ]).catch((err) => console.error('[figurix-vendas] falha nos preços', err));
  };
  const pedirQuantidade = async () => {
    conversa.figurixEtapa = 'qtd';
    await salvar();
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Que bênção! 🙏 Me diz: quantas crianças são na turma e em qual cidade fica a igreja? Já passo para o vendedor separar os álbuns.').catch((err) => console.error('[figurix-vendas] falha na quantidade', err));
  };
  const escalar = async (detalhe: string) => {
    conversa.figurixEtapa = 'humano';
    conversa.figurixPausaDesde = new Date().toISOString();
    await salvar();
    conversa.motivoHandoff = `Figurix: ${detalhe}`;
    await alertarChristopher(telefone, conversa).catch((err) => console.error('[figurix-vendas] falha ao alertar', err));
    await enviarTextoServicoMetaCloud(conexao, telefone, 'Perfeito! Já avisei o vendedor, que faz os álbuns. Ele continua contigo por aqui mesmo para combinar a entrega. 🙏').catch((err) => console.error('[figurix-vendas] falha ao escalar', err));
  };
  const pausarSilencioso = async () => {
    conversa.figurixEtapa = 'humano';
    conversa.figurixPausaDesde = new Date().toISOString();
    await salvar();
  };

  // Botões chegam como título no número de vendas.
  if (t === 'preços e pacotes') { await precos(); return; }
  if (t === 'quero p/ minha igreja') { await pedirQuantidade(); return; }
  if (t === 'falar com o vendedor') { await escalar('Pediu para falar com o vendedor.'); return; }
  if (conversa.figurixEtapa === 'qtd') { await escalar(texto); return; }
  if (conversa.figurixEtapa === 'humano') {
    const desde = conversa.figurixPausaDesde ? new Date(conversa.figurixPausaDesde).getTime() : 0;
    if (Date.now() - desde < 8 * 60 * 60_000) { await salvar(); return; }
    // Pausa vencida: só volta com intenção clara de compra.
    if (/(preç|valor|quanto|custa|pacote)/.test(t)) { await precos(); return; }
    if (/(quero|comprar|pedir|encomendar|separar|reservar)/.test(t)) { await pedirQuantidade(); return; }
    if (/(álbum|album|figurinha|figurix|igreja|ebd|bíblia|biblia)/.test(t)) { await menu(); return; }
    await pausarSilencioso(); return;
  }
  if (conversa.figurixEtapa === 'menu') {
    // Menu já enviado: texto livre sem intenção clara = quer o vendedor.
    if (/(falar com|atendente|humano|pessoa de verdade)/.test(t)) { await pausarSilencioso(); return; }
    if (/(preç|valor|quanto|custa|pacote)/.test(t)) { await precos(); return; }
    if (/(quero|comprar|pedir|encomendar|separar|reservar)/.test(t)) { await pedirQuantidade(); return; }
    await pausarSilencioso(); return;
  }
  // Primeiro contato no modo Figurix.
  await menu();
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

/** Processa uma mensagem recebida no número de vendas. */
export async function processarMensagemDeVendas(telefoneBruto: string, texto: string): Promise<void> {
  const conexao = conexaoVendas();
  if (!conexao) return;
  const telefone = telefoneCanonicoMeta(telefoneBruto) ?? telefoneBruto;
  const { conversa } = await carregarConversa(telefone);
  // Humano assumiu pelo app (echo): silêncio até a pausa vencer.
  if (conversa.pausadoAte && new Date(conversa.pausadoAte).getTime() > Date.now()) {
    await salvarConversa(telefone, conversa, { marcarMensagem: true });
    return;
  }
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
    const respostaIa = /(falar com|atendente|humano|técnico|tecnico|pessoa de verdade)/.test(t) ? null : await responderComIA(conversa, texto).catch(() => null);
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
  // Cliente chamou a Lia primeiro: ela ainda não sabe o que ele quer —
  // saúda e pergunta: sistema de agendamento ou produtos gospel?
  if (!conversa.iniciadaPorDono) {
    if (conversa.origemEscolhida === 'figurix') {
      await processarFigurixVendas(telefone, texto, conversa);
      return;
    }
    if (!conversa.origemEscolhida) {
      const t = texto.trim().toLowerCase();
      const querGospel = t === 'produtos gospel' || /(gospel|álbum|album|figurinha|figurix|bíblia|biblia|igreja|ebd)/.test(t);
      const querAgendamento = t === 'sistema de agendamento' || /(agendamento|sistema|plano|aplicativo)/.test(t);
      const querAtendente = t === 'falar com o atendente' || /(falar com|atendente|suporte|ajuda|problema)/.test(t);
      const querRepresentante = t === 'quero ser representante' || t === 'ser representante' || /(representante|revender|vender a plinweb|trabalhar com vocês|trabalhar com voces)/.test(t);
      const querOutros = t === 'outros';
      const querDuvidas = t === 'tirar dúvidas' || t === 'tirar duvidas';
      if (querOutros) {
        conversa.aguardandoOutros = true;
        conversa.aguardandoEscolha = false;
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
        await enviarInterativoMetaCloud(conexao, telefone,
          'Claro! O que tu precisas?',
          [
            { id: 'lia:atendente', titulo: 'Falar com o atendente' },
            { id: 'lia:representante', titulo: 'Ser representante' },
            { id: 'lia:duvidas', titulo: 'Tirar dúvidas' },
          ]).catch((err) => console.error('[vendas] falha no menu Outros', err));
        return;
      }
      if (querDuvidas) {
        conversa.atendimentoIa = true;
        conversa.aguardandoOutros = false;
        conversa.aguardandoEscolha = false;
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
        await enviarTextoServicoMetaCloud(conexao, telefone, 'Pode perguntar! 😊 Me diz tua dúvida que eu tento te responder por aqui.').catch((err) => console.error('[vendas] falha ao abrir dúvidas', err));
        return;
      }
      if (conversa.aguardandoOutros && !querAtendente && !querRepresentante) {
        // Respondeu fora das opções de Outros: silêncio e pausa 8h.
        conversa.aguardandoOutros = false;
        conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
        return;
      }
      conversa.aguardandoOutros = false;
      if (querRepresentante) {
        conversa.aguardandoEscolha = false;
        conversa.aguardandoOutros = false;
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
        await enviarTextoServicoMetaCloud(conexao, telefone,
          'Que bom! 🤝 O representante da PlinWeb apresenta o sistema pros negócios da cidade dele — agendamento, turmas e mensalidades ou venda de produtos — e ganha comissão em cada cliente que entra e continua pagando: nos primeiros clientes a comissão é maior, depois vira uma porcentagem mensal enquanto o cliente ficar. Não precisa ter experiência: vendeu, ganhou.\n\nPra começar, faz teu cadastro aqui (leva um minuto):\nhttps://pw.tec.br/representantes#cadastro\n\nAo concluir, tu recebes teu link de vendas e teu painel pra acompanhar as comissões. E já deixo as ferramentas pra ti conheceres e mostrares aos clientes:\n\n📺 Tutoriais em vídeo: https://pw.tec.br/tutoriais\n💜 Demonstração Studio Bella: https://pw.tec.br/studio-bella\n🖥️ Painel de teste: https://pw.tec.br/admin/studio-bella (usuário admin, senha admin123)').catch((err) => console.error('[vendas] falha no fluxo representante', err));
        return;
      }
      if (querAtendente) {
        conversa.atendimentoIa = true;
        conversa.aguardandoEscolha = false;
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
        await enviarTextoServicoMetaCloud(conexao, telefone, 'Claro! Me conta o que tu precisas que eu tento te ajudar por aqui 😊').catch((err) => console.error('[vendas] falha ao abrir atendimento', err));
        return;
      }
      if (querGospel) {
        conversa.origemEscolhida = 'figurix';
        conversa.aguardandoEscolha = false;
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
        await processarFigurixVendas(telefone, texto, conversa);
        return;
      }
      if (querAgendamento) {
        conversa.origemEscolhida = 'agendamento';
        conversa.aguardandoEscolha = false;
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
      } else if (!conversa.aguardandoEscolha) {
        conversa.aguardandoEscolha = true;
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
        await enviarInterativoMetaCloud(conexao, telefone,
          'Oi! Eu sou a Lia, da PlinWeb 😊\n\nVocê gostaria de contratar o nosso sistema de agendamento ou adquirir um dos nossos produtos gospel?',
          [
            { id: 'lia:agendamento', titulo: 'Sistema de agendamento' },
            { id: 'lia:gospel', titulo: 'Produtos gospel' },
            { id: 'lia:outros', titulo: 'Outros' },
          ]).catch((err) => console.error('[vendas] falha na saudação de escolha', err));
        return;
      } else {
        // Respondeu fora das opções: quer falar com o Christopher — silêncio e pausa 8h.
        conversa.pausadoAte = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
        await salvarConversa(telefone, conversa, { marcarMensagem: true });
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
