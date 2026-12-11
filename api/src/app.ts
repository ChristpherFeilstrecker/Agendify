import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env, supabaseConfigurado } from './config/env';
import publicRoutes from './routes/publicRoutes';
import adminRoutes from './routes/adminRoutes';
import masterRoutes from './routes/masterRoutes';
import representanteRoutes from './routes/representanteRoutes';
import comercioRoutes from './routes/comercioRoutes';
import whatsappWebhookRoutes from './routes/whatsappWebhookRoutes';
import wooviWebhookRoutes from './routes/wooviWebhookRoutes';
import { errorHandler } from './middleware/errorHandler';

const app = express();
app.use(helmet());
app.use(cors({ origin: env.corsOrigin.split(',').map((o) => o.trim()) }));
app.use(express.json());
app.use(morgan('dev'));

/** Health não depende do banco. */
app.get('/health', (_req, res) => {
  res.json({ ok: true, servico: 'agendify-api', supabase_configurado: supabaseConfigurado() });
});

app.use('/api/master', masterRoutes);
app.use('/api/representante', representanteRoutes);
app.use('/api/v2', comercioRoutes);
app.use('/api/whatsapp', whatsappWebhookRoutes);
app.use('/api/woovi', wooviWebhookRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', publicRoutes);

app.use((_req, res) => res.status(404).json({ erro: 'Rota não encontrada' }));
app.use(errorHandler);

if (require.main === module) {
  app.listen(env.port, () => {
    console.log(`Agendify API ouvindo em http://localhost:${env.port}`);
  });

  // Agendador interno da fila do WhatsApp: a cada minuto processa
  // confirmações e lembretes vencidos de todas as empresas. Com a
  // API sempre ligada, nenhum cron externo é necessário. No plano
  // gratuito (que dorme), ele roda enquanto o serviço estiver
  // acordado. Desligue com FILA_WHATSAPP_ATIVA=false.
  if (supabaseConfigurado() && process.env.FILA_WHATSAPP_ATIVA !== 'false') {
    const intervaloMs = Math.max(15, Number(process.env.FILA_WHATSAPP_INTERVALO_SEGUNDOS ?? 60)) * 1000;
    let processando = false;
    const ciclo = async () => {
      if (processando) return;
      processando = true;
      try {
        const { processarFilaTodasEmpresas } = await import('./services/whatsappService');
        const resultado = await processarFilaTodasEmpresas();
        const { processarOfertasExpiradas } = await import('./services/listaEsperaService');
        await processarOfertasExpiradas();
        const sinal = await import('./services/sinalService');
        await sinal.expirarSinaisVencidos();
        await sinal.processarSaquesSemanais();
        const automaticas = await import('./services/mensagensAutomaticasService');
        await automaticas.processarMensagensAutomaticas();
        const mensalidades = await import('./services/mensalidadesService');
        await mensalidades.processarMensalidades();
        const produtoReservas = await import('./services/produtoReservasService');
        await produtoReservas.processarLembretesParcelas();
        const dominio = await import('./services/dominioService');
        await dominio.processarLembretesDominio();
        const { processarFollowUpsVendas, configurarWabaLia } = await import('./services/vendasService');
        await configurarWabaLia();
        await processarFollowUpsVendas();
        // Lembretes de cobrança da plataforma (dia 8 e dia 15):
        // desligados até COBRANCA_LEMBRETE_ATIVO=true + número da Meta.
        const cobranca = await import('./services/cobrancaLembreteService');
        await cobranca.enfileirarLembretesCobranca();
        const filaPlataforma = await cobranca.processarFilaPlataforma();
        if (filaPlataforma.enviadas > 0 || filaPlataforma.falhas > 0) {
          console.log(`Cobrança WhatsApp: ${filaPlataforma.enviadas} enviadas, ${filaPlataforma.falhas} falhas`);
        }
        if (resultado.enviadas > 0 || resultado.falhas > 0) {
          console.log(
            `Fila WhatsApp: ${resultado.enviadas} enviadas, ${resultado.falhas} falhas (${resultado.empresas} empresas)`,
          );
        }
      } catch (err) {
        console.error('Fila WhatsApp: erro no ciclo', err instanceof Error ? err.message : err);
      }
      try {
        const { verificarSlaFila } = await import('./services/filaService');
        await verificarSlaFila();
      } catch { /* fila ainda sem tabela */ } finally {
        processando = false;
      }
    };
    setInterval(ciclo, intervaloMs);
    void ciclo();
  }
}

export default app;
