import { Router } from 'express';
import { env } from '../config/env';
import { WHATSAPP_CUSTOS } from '../config/planos';
import { db, type Empresa } from '../services/empresaService';
import { processarCliqueBotao, registrarMensagemCliente } from '../services/whatsappService';

const router = Router();

/**
 * Webhook da Meta (Cloud API).
 * - GET: verificação inicial (hub.challenge).
 * - POST: mensagens recebidas dos clientes E status das nossas
 *   mensagens. Cada mensagem do cliente abre/renova a janela de
 *   24h dele (whatsapp_conversas) e dispara a resposta automática
 *   com o link de agendamento (no máximo uma por hora por
 *   cliente, para não virar spam). Cada status (sent/delivered/
 *   read/failed) atualiza whatsapp_mensagens com a entrega e a
 *   precificação da Meta — é daí que sai o custo real do
 *   fechamento mensal (só mensagem entregue conta).
 */
const STATUS_META: Record<string, string> = {
  sent: 'enviada',
  delivered: 'entregue',
  read: 'entregue', // lida implica entregue
  failed: 'falhou',
};

async function processarStatus(status: Record<string, unknown>): Promise<void> {
  const provedorId = String(status.id ?? '');
  const novoStatus = STATUS_META[String(status.status ?? '')];
  if (!provedorId || !novoStatus) return;
  let { data: atual } = await db()
    .from('whatsapp_mensagens')
    .select('id, status, entregue_em, tipo, categoria, tentativas, empresa_id, agendamento_id')
    .eq('provedor_mensagem_id', provedorId)
    .maybeSingle();
  if (!atual) {
    // Sem o script 64 (coluna tentativas): busca sem ela.
    ({ data: atual } = await db()
      .from('whatsapp_mensagens')
      .select('id, status, entregue_em, tipo, categoria, empresa_id, agendamento_id')
      .eq('provedor_mensagem_id', provedorId)
      .maybeSingle());
  }
  if (!atual) return;
  const pricing = (status.pricing ?? {}) as Record<string, unknown>;
  const metaCategoria = typeof pricing.category === 'string' ? pricing.category : null;
  const metaBillable = typeof pricing.billable === 'boolean' ? pricing.billable : null;
  const timestamp = Number(status.timestamp ?? 0);
  const entregueEm =
    novoStatus === 'entregue' && timestamp > 0 ? new Date(timestamp * 1000).toISOString() : null;
  // Não rebaixa: entregue não volta para enviada; falhou não
  // apaga uma entrega já confirmada.
  let statusFinal =
    atual.status === 'entregue' && novoStatus !== 'entregue' ? 'entregue' : novoStatus;
  let agendadoRetry: string | undefined;
  let tentativasRetry: number | undefined;
  // Proteção da confirmação: falha de entrega tenta de novo
  // sozinha (10min, 20min); esgotadas as tentativas, aguarda a
  // janela abrir em vez de morrer em silêncio.
  if (novoStatus === 'falhou' && atual.status !== 'entregue') {
    const { desfechoFalhaWhatsapp } = await import('../services/whatsappService');
    const desfecho = desfechoFalhaWhatsapp(
      String(atual.tipo),
      Number((atual as { tentativas?: number }).tentativas ?? 0),
      String(atual.categoria) === 'utilidade',
    );
    statusFinal = desfecho.status;
    agendadoRetry = desfecho.agendado_para;
    tentativasRetry = desfecho.tentativas;
  }
  const update: Record<string, unknown> = { status: statusFinal };
  if (agendadoRetry) update.agendado_para = agendadoRetry;
  if (tentativasRetry !== undefined) update.tentativas = tentativasRetry;
  if (entregueEm && !atual.entregue_em) update.entregue_em = entregueEm;
  if (metaCategoria) update.meta_categoria = metaCategoria;
  if (metaBillable !== null) update.meta_billable = metaBillable;
  // Custo real imediato quando a Meta já precificou: utilidade
  // cobrável custa a tarifa; não-cobrável custa 0. Serviço fica
  // para o fechamento (depende das 1.000 grátis do mês).
  if (metaBillable === false) update.custo_real = 0;
  else if (metaCategoria === 'utility' && metaBillable === true) update.custo_real = WHATSAPP_CUSTOS.precoUtilidade;
  if (novoStatus === 'falhou') {
    const erros = (status.errors ?? []) as Array<Record<string, unknown>>;
    update.erro = String(erros[0]?.title ?? erros[0]?.message ?? 'Falha de entrega informada pela Meta');
  }
  const { error } = await db().from('whatsapp_mensagens').update(update).eq('id', atual.id);
  if (error && statusFinal !== 'falhou') {
    // Sem os scripts 63/64: registra como falhou.
    const { tentativas: _t, agendado_para: _a, ...resto } = update as Record<string, unknown>;
    await db().from('whatsapp_mensagens').update({ ...resto, status: 'falhou' }).eq('id', atual.id);
  } else if (error) throw error;
  if (
    (statusFinal === 'aguardando_janela' || statusFinal === 'falhou') &&
    String(atual.tipo) === 'confirmacao' &&
    atual.status !== 'aguardando_janela' &&
    atual.status !== 'falhou'
  ) {
    const { avisarFalhaConfirmacao } = await import('../services/whatsappService');
    await avisarFalhaConfirmacao(String(atual.empresa_id), atual.agendamento_id ? String(atual.agendamento_id) : null);
  }
}
router.get('/webhook', (req, res) => {
  const mode = String(req.query['hub.mode'] ?? '');
  const token = String(req.query['hub.verify_token'] ?? '');
  const challenge = String(req.query['hub.challenge'] ?? '');
  if (mode === 'subscribe' && env.whatsappWebhookVerifyToken && token === env.whatsappWebhookVerifyToken) {
    res.status(200).send(challenge);
    return;
  }
  res.status(403).json({ erro: 'Verificação do webhook recusada' });
});

router.post('/webhook', async (req, res) => {
  // A Meta espera 200 rápido; o processamento é best-effort.
  res.status(200).json({ ok: true });
  try {
    const entries = (req.body?.entry ?? []) as Array<Record<string, unknown>>;
    for (const entry of entries) {
      const changes = (entry.changes ?? []) as Array<Record<string, unknown>>;
      for (const change of changes) {
        const value = (change.value ?? {}) as Record<string, unknown>;
        const metadata = (value.metadata ?? {}) as Record<string, unknown>;
        const phoneNumberId = String(metadata.phone_number_id ?? '');
        const statuses = (value.statuses ?? []) as Array<Record<string, unknown>>;
        for (const status of statuses) {
          await processarStatus(status);
        }
        // Coexistência: mensagem que a equipe mandou pelo app do
        // WhatsApp Business chega como "echo" — a IA pausa na hora
        // para a pessoa atender direto, sem atropelo.
        if (change.field === 'smb_message_echoes') {
          const echoes = (value.message_echoes ?? []) as Array<Record<string, unknown>>;
          if (phoneNumberId && echoes.length > 0) {
            const { buscarEmpresasDoNumero, pausarConversaCompartilhada } = await import('../services/whatsappService');
            const empresas = await buscarEmpresasDoNumero(phoneNumberId).catch(() => []);
            const { pausarIaHumano } = await import('../services/atendenteIaService');
            const { ehNumeroDeVendas, pausarVendasHumano } = await import('../services/vendasService');
            const { telefoneCanonicoMeta } = await import('../utils/phoneDates');
            for (const echo of echoes) {
              const destinoBruto = String(echo.to ?? '').replace(/\D/g, '');
              if (!destinoBruto) continue;
              const destino = telefoneCanonicoMeta(destinoBruto) ?? destinoBruto;
              await pausarConversaCompartilhada(phoneNumberId, destino).catch((err) => console.error('[whatsapp] falha ao pausar conversa compartilhada por echo', err));
              if (ehNumeroDeVendas(phoneNumberId)) await pausarVendasHumano(destino).catch((err) => console.error('[vendas] falha ao pausar por echo', err));
              // "Usar meu número": abertura do Christopher no número pessoal
              // marca a conversa de vendas como iniciada por ele.
              const { vendasNoMeuNumeroAtivo, idNumeroPlataforma } = await import('../services/vendasService');
              if (phoneNumberId === idNumeroPlataforma() && (await vendasNoMeuNumeroAtivo())) {
                await pausarVendasHumano(destino).catch((err) => console.error('[vendas] falha ao marcar abertura no meu número', err));
              }
              for (const emp of empresas) {
                if (emp.atendente_ia_ativo) await pausarIaHumano(emp.id, destino).catch((err) => console.error('[atendente-ia] falha ao pausar por echo', err));
              }
            }
          }
          continue;
        }
        const messages = (value.messages ?? []) as Array<Record<string, unknown>>;
        if (!phoneNumberId || messages.length === 0) continue;
        // Número comercial de vendas (Lia): fluxo próprio, sem empresa.
        const { ehNumeroDeVendas, processarMensagemDeVendas } = await import('../services/vendasService');
        if (ehNumeroDeVendas(phoneNumberId)) {
          for (const message of messages) {
            const from = String(message.from ?? '').replace(/\D/g, '');
            if (!from) continue;
            const textoMsg = (message.text ?? {}) as Record<string, unknown>;
            // Clique em botão da Lia: o título do botão vira a "resposta".
            const interativo = (message.interactive ?? {}) as Record<string, unknown>;
            const botaoReply = (interativo.button_reply ?? {}) as Record<string, unknown>;
            const listaReply = (interativo.list_reply ?? {}) as Record<string, unknown>;
            let texto =
              message.type === 'text'
                ? String(textoMsg.body ?? '')
                : message.type === 'interactive'
                  ? String(botaoReply.title ?? listaReply.title ?? '')
                  : '';
            if (message.type === 'audio') {
              const { transcreverAudioMeta } = await import('../services/whatsappService');
              const transcrito = await transcreverAudioMeta(String(((message.audio ?? {}) as Record<string, unknown>).id ?? ''));
              texto = transcrito?.texto ?? '';
            }
            await processarMensagemDeVendas(from, texto).catch((err) =>
              console.error('[vendas] erro ao processar mensagem', err),
            );
          }
          continue;
        }
        // Número da plataforma (pessoal do Christopher): NUNCA conversa.
        // Ele só envia avisos às empresas cadastradas (mensalidade, bloqueio,
        // domínio). Mensagem recebida só registra a janela e processa clique
        // de confirmação — nenhum robô responde. (Decisão 2026-12-11.)
        const idPlataforma = process.env.PLATAFORMA_META_PHONE_NUMBER_ID ?? '1481971938332455';
        if (phoneNumberId === idPlataforma) {
          const { buscarEmpresasDoNumero, registrarMensagemCliente, processarCliqueBotao } = await import('../services/whatsappService');
          const empresasPlataforma = await buscarEmpresasDoNumero(phoneNumberId).catch(() => []);
          const { telefoneCanonicoMeta } = await import('../utils/phoneDates');
          for (const message of messages) {
            const telefoneBruto = String(message.from ?? '').replace(/\D/g, '');
            if (!telefoneBruto) continue;
            const telefone = telefoneCanonicoMeta(telefoneBruto) ?? telefoneBruto;
            for (const e of empresasPlataforma) await registrarMensagemCliente(e.id, telefone).catch(() => undefined);
            const interactive = (message.interactive ?? {}) as Record<string, unknown>;
            const buttonReply = (interactive.button_reply ?? {}) as Record<string, unknown>;
            const button = (message.button ?? {}) as Record<string, unknown>;
            const payloadBotao = message.type === 'interactive' ? String(buttonReply.id ?? '') : message.type === 'button' ? String(button.payload ?? '') : '';
            if (payloadBotao && !payloadBotao.startsWith('demo_') && !payloadBotao.startsWith('figurix:')) {
              const agendamentoId = payloadBotao.split(':')[1] ?? '';
              const { data: ag } = await db().from('agendamentos').select('empresa_id').eq('id', agendamentoId).maybeSingle();
              const dona = empresasPlataforma.find((e) => e.id === ag?.empresa_id) ?? empresasPlataforma[0];
              if (dona) await processarCliqueBotao({ id: dona.id, nome_exibicao: dona.nome_exibicao }, telefone, payloadBotao).catch((err) => console.error('[whatsapp webhook] erro no clique (plataforma)', err));
            }
            // "Usar meu número enquanto a Lia não libera": continua só as
            // conversas de contatos da Lia iniciadas pelo Christopher
            // (a trava fica em processarMensagemDeVendas).
            const { vendasNoMeuNumeroAtivo, processarMensagemDeVendas } = await import('../services/vendasService');
            if (await vendasNoMeuNumeroAtivo()) {
              const textoMsg = (message.text ?? {}) as Record<string, unknown>;
              const interativo = (message.interactive ?? {}) as Record<string, unknown>;
              const botaoReply = (interativo.button_reply ?? {}) as Record<string, unknown>;
              const listaReply = (interativo.list_reply ?? {}) as Record<string, unknown>;
              let texto =
                message.type === 'text'
                  ? String(textoMsg.body ?? '')
                  : message.type === 'interactive'
                    ? String(botaoReply.title ?? listaReply.title ?? '')
                    : '';
              if (message.type === 'audio') {
                const { transcreverAudioMeta } = await import('../services/whatsappService');
                const transcrito = await transcreverAudioMeta(String(((message.audio ?? {}) as Record<string, unknown>).id ?? ''));
                texto = transcrito?.texto ?? '';
              }
              if (texto) {
                await processarMensagemDeVendas(telefone, texto, { viaMeuNumero: true }).catch((err) =>
                  console.error('[vendas] erro ao processar mensagem no meu número', err),
                );
              }
            }
          }
          continue;
        }
        // Número compartilhado ou empresa no modo "perguntar": a conversa
        // pergunta qual empresa e se quer agendar, sem mandar o link direto.
        const { buscarEmpresasDoNumero, processarMensagemPerguntar } = await import('../services/whatsappService');
        const empresasDoNumero = await buscarEmpresasDoNumero(phoneNumberId).catch(() => []);
        if (empresasDoNumero.length > 1 || empresasDoNumero[0]?.whatsapp_modo === 'perguntar' || empresasDoNumero.some((e) => e.slug === 'figurix')) {
          for (const message of messages) {
            const telefoneBruto = String(message.from ?? '').replace(/\D/g, '');
            if (!telefoneBruto) continue;
            const { telefoneCanonicoMeta } = await import('../utils/phoneDates');
            const telefone = telefoneCanonicoMeta(telefoneBruto) ?? telefoneBruto;
            const interactive = (message.interactive ?? {}) as Record<string, unknown>;
            const buttonReply = (interactive.button_reply ?? {}) as Record<string, unknown>;
            const button = (message.button ?? {}) as Record<string, unknown>;
            const payloadBotao =
              message.type === 'interactive'
                ? String(buttonReply.id ?? '')
                : message.type === 'button'
                  ? String(button.payload ?? '')
                  : '';
            let textoMsg = message.type === 'text' ? String(((message.text ?? {}) as Record<string, unknown>).body ?? '') : '';
            if (message.type === 'audio') {
              const { transcreverAudioMeta } = await import('../services/whatsappService');
              const transcrito = await transcreverAudioMeta(String(((message.audio ?? {}) as Record<string, unknown>).id ?? ''));
              textoMsg = transcrito?.texto ?? '';
            }
            await processarMensagemPerguntar(phoneNumberId, telefone, textoMsg, payloadBotao, String(message.id ?? '')).catch((err) =>
              console.error('[whatsapp webhook] erro no fluxo perguntar', err),
            );
          }
          continue;
        }
        const { data: conexao } = await db()
          .from('whatsapp_conexoes')
          .select('empresa_id')
          .eq('meta_phone_number_id', phoneNumberId)
          .neq('status', 'desconectado')
          .limit(1)
          .maybeSingle();
        let empresaId = conexao?.empresa_id as string | undefined;
        if (!empresaId && phoneNumberId === process.env.PLATAFORMA_META_PHONE_NUMBER_ID) {
          // Número da plataforma: vincula à empresa dona desse WhatsApp
          // (ex.: Salão Teste) e registra a conexão automaticamente.
          const numeroExibido = String(metadata.display_phone_number ?? '').replace(/\D/g, '');
          if (numeroExibido) {
            const { data: dona } = await db()
              .from('empresas')
              .select('id')
              .eq('whatsapp_telefone', numeroExibido)
              .maybeSingle();
            if (dona) {
              empresaId = dona.id as string;
              await db()
                .from('whatsapp_conexoes')
                .upsert(
                  {
                    empresa_id: empresaId,
                    provedor: 'meta_cloud',
                    meta_phone_number_id: phoneNumberId,
                    status: 'conectado',
                    conectado_em: new Date().toISOString(),
                    atualizado_em: new Date().toISOString(),
                  },
                  { onConflict: 'empresa_id' },
                );
            }
          }
        }
        if (!empresaId) continue;
        const { data: empresa } = await db()
          .from('empresas')
          .select('*')
          .eq('id', empresaId)
          .maybeSingle();
        if (!empresa) continue;
        for (const message of messages) {
          const telefoneBruto = String(message.from ?? '').replace(/\D/g, '');
          if (!telefoneBruto) continue;
          // Forma canônica da Meta (sem o 9 do DDD), para casar com
          // a janela de 24h e com o telefone cadastrado no site.
          const { telefoneCanonicoMeta } = await import('../utils/phoneDates');
          const telefone = telefoneCanonicoMeta(telefoneBruto) ?? telefoneBruto;
          await registrarMensagemCliente(empresa.id, telefone);
          // Clique em botão: interativo (janela aberta) ou
          // quick-reply de template. O clique também abre a
          // janela (já registrado acima) e NÃO dispara a
          // resposta automática com o link.
          const interactive = (message.interactive ?? {}) as Record<string, unknown>;
          const buttonReply = (interactive.button_reply ?? {}) as Record<string, unknown>;
          const button = (message.button ?? {}) as Record<string, unknown>;
          const payloadBotao =
            message.type === 'interactive'
              ? String(buttonReply.id ?? '')
              : message.type === 'button'
                ? String(button.payload ?? '')
                : '';
          if (payloadBotao) {
            // Botões do fluxo guiado do Atendente IA (menu/profissional/serviço).
            if (payloadBotao.startsWith('ia_')) {
              const { processarMensagemAtendenteIa } = await import('../services/atendenteIaService');
              await processarMensagemAtendenteIa(empresa as Empresa, telefone, '', payloadBotao).catch((err) =>
                console.error('[atendente-ia] erro no botão do fluxo', err),
              );
              continue;
            }
            const resultado = await processarCliqueBotao(
              { id: empresa.id, nome_exibicao: empresa.nome_exibicao },
              telefone,
              payloadBotao,
            );
            console.log('[whatsapp webhook] clique em botão:', resultado.resultado);
            continue;
          }
          // Empresa de teste (demo) não conversa: sem link.
          // Só a janela (já registrada) e os cliques de confirmação —
          // exceto demo com o Atendente IA ligado no Master (teste
          // da IA): a IA conversa, mas o link padrão continua fora.
          const ehDemo = Boolean((empresa as { demo?: boolean }).demo);
          if (ehDemo && !(empresa as { atendente_ia_ativo?: boolean }).atendente_ia_ativo) continue;
          // Atendente IA (adicional): conversa com a cliente usando
          // os dados do salão; se responder, não manda o link padrão.
          if (message.type === 'text' || message.type === 'audio') {
            let textoCliente = String(((message.text ?? {}) as Record<string, unknown>).body ?? '');
            if (message.type === 'audio') {
              const { transcreverAudioMeta } = await import('../services/whatsappService');
              const transcrito = await transcreverAudioMeta(String(((message.audio ?? {}) as Record<string, unknown>).id ?? ''));
              textoCliente = transcrito?.texto ?? '';
            }
            const { processarMensagemAtendenteIa } = await import('../services/atendenteIaService');
            const respondeu = await processarMensagemAtendenteIa(empresa as Empresa, telefone, textoCliente).catch((err) => {
              console.error('[atendente-ia] erro no webhook', err);
              return false;
            });
            if (respondeu) continue;
          }
          if (ehDemo) continue;
          // Resposta automática com o link (1x por dia por cliente,
          // para não repetir o link no meio de uma conversa).
          // A vaga de 24h é "reivindicada" com um update condicional:
          // se dois eventos chegarem ao mesmo tempo (a Meta pode
          // entregar a mesma mensagem mais de uma vez), só o primeiro
          // update afeta a linha e só ele envia o link.
          const limite24h = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
          const { data: reivindicada } = await db()
            .from('whatsapp_conversas')
            .update({ ultima_resposta_automatica_em: new Date().toISOString() })
            .eq('empresa_id', empresa.id)
            .eq('telefone_cliente', telefone)
            .or(`ultima_resposta_automatica_em.is.null,ultima_resposta_automatica_em.lt.${limite24h}`)
            .select('id');
          if (!reivindicada?.length) continue;
          // Empresa bloqueada: responde que o agendamento está
          // temporariamente indisponível, sem enviar o link.
          const { situacaoAssinatura } = await import('../services/assinaturaService');
          const assinatura = await situacaoAssinatura(empresa as Empresa);
          await db().from('whatsapp_mensagens').insert({
            empresa_id: empresa.id,
            telefone_destino: telefone,
            tipo: 'link_agendamento',
            template_nome: null,
            parametros: assinatura.bloqueada
              ? { texto: `Olá! O agendamento online do ${empresa.nome_exibicao} está temporariamente indisponível. Chame a gente por aqui que te atendemos.`, empresa: empresa.nome_exibicao }
              : { link: `${env.publicWebUrl.replace(/\/$/, '')}/${empresa.slug}`, empresa: empresa.nome_exibicao },
            categoria: 'servico',
            custo_estimado: 0,
            agendado_para: new Date().toISOString(),
          });
          // Envia já, sem esperar o ciclo de 1 minuto da fila.
          const { processarFilaEmpresa } = await import('../services/whatsappService');
          await processarFilaEmpresa(empresa.id).catch((err) =>
            console.error('[whatsapp webhook] falha ao processar fila', err),
          );
        }
      }
    }
  } catch (err) {
    console.error('[whatsapp webhook] erro ao processar', err);
  }
});

export default router;
