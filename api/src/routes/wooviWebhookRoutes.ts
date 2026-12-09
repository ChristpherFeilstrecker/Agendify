import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { confirmarSinalPago } from '../services/sinalService';

const router = Router();

/**
 * Webhook da Woovi/OpenPix. Não confiamos no corpo: o evento só
 * dispara a conferência, e a confirmação lê o estado real da
 * cobrança na API da Woovi (confirmarSinalPago).
 * Registrar no painel da Woovi: https://api.pw.tec.br/api/woovi/webhook
 */
router.post(
  '/webhook',
  asyncHandler(async (req, res) => {
    const evento = String(req.body?.event ?? '');
    const correlationID = String(
      req.body?.charge?.correlationID ?? req.body?.pix?.charge?.correlationID ?? '',
    );
    if (correlationID && /COMPLETED/i.test(evento)) {
      await confirmarSinalPago(correlationID).catch((err) =>
        console.error('[woovi] falha ao confirmar sinal', err),
      );
    }
    res.json({ ok: true });
  }),
);

export default router;
