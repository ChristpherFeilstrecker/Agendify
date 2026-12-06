import { Router } from 'express';
import { env } from '../config/env';
import { db } from '../services/empresaService';
import { registrarMensagemCliente } from '../services/whatsappService';

const router = Router();

/**
 * Webhook da Meta (Cloud API).
 * - GET: verificação inicial (hub.challenge).
 * - POST: mensagens recebidas dos clientes. Cada mensagem do
 *   cliente abre/renova a janela de 24h dele (whatsapp_conversas)
 *   e dispara a resposta automática com o link de agendamento
 *   (no máximo uma por hora por cliente, para não virar spam).
 */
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
        const messages = (value.messages ?? []) as Array<Record<string, unknown>>;
        if (!phoneNumberId || messages.length === 0) continue;
        const { data: conexao } = await db()
          .from('whatsapp_conexoes')
          .select('empresa_id')
          .eq('meta_phone_number_id', phoneNumberId)
          .maybeSingle();
        if (!conexao) continue;
        const { data: empresa } = await db()
          .from('empresas')
          .select('id, slug, nome_exibicao')
          .eq('id', conexao.empresa_id)
          .maybeSingle();
        if (!empresa) continue;
        for (const message of messages) {
          const telefone = String(message.from ?? '').replace(/\D/g, '');
          if (!telefone) continue;
          await registrarMensagemCliente(empresa.id, telefone);
          // Resposta automática com o link (1x por hora por cliente).
          const { data: conversa } = await db()
            .from('whatsapp_conversas')
            .select('ultima_resposta_automatica_em')
            .eq('empresa_id', empresa.id)
            .eq('telefone_cliente', telefone)
            .maybeSingle();
          const ultima = conversa?.ultima_resposta_automatica_em
            ? new Date(conversa.ultima_resposta_automatica_em).getTime()
            : 0;
          if (Date.now() - ultima < 60 * 60_000) continue;
          await db().from('whatsapp_mensagens').insert({
            empresa_id: empresa.id,
            telefone_destino: telefone,
            tipo: 'link_agendamento',
            template_nome: null,
            parametros: { link: `${env.publicWebUrl.replace(/\/$/, '')}/${empresa.slug}`, empresa: empresa.nome_exibicao },
            categoria: 'servico',
            custo_estimado: 0,
            agendado_para: new Date().toISOString(),
          });
          await db()
            .from('whatsapp_conversas')
            .update({ ultima_resposta_automatica_em: new Date().toISOString() })
            .eq('empresa_id', empresa.id)
            .eq('telefone_cliente', telefone);
        }
      }
    }
  } catch (err) {
    console.error('[whatsapp webhook] erro ao processar', err);
  }
});

export default router;
