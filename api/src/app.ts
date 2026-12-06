import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env, supabaseConfigurado } from './config/env';
import publicRoutes from './routes/publicRoutes';
import adminRoutes from './routes/adminRoutes';
import masterRoutes from './routes/masterRoutes';
import whatsappWebhookRoutes from './routes/whatsappWebhookRoutes';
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
app.use('/api/whatsapp', whatsappWebhookRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', publicRoutes);

app.use((_req, res) => res.status(404).json({ erro: 'Rota não encontrada' }));
app.use(errorHandler);

if (require.main === module) {
  app.listen(env.port, () => {
    console.log(`Agendify API ouvindo em http://localhost:${env.port}`);
  });
}

export default app;
