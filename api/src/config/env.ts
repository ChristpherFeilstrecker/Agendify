import 'dotenv/config';

export const env = {
  port: Number(process.env.PORT ?? 3000),
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  jwtSecret: process.env.JWT_SECRET ?? '',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  nodeEnv: process.env.NODE_ENV ?? 'development',
  // WhatsApp oficial (Meta Cloud API). O token fica só no servidor;
  // por empresa, o número sai de whatsapp_conexoes.meta_phone_number_id.
  whatsappMetaAccessToken: process.env.WHATSAPP_META_ACCESS_TOKEN ?? '',
  metaAppId: process.env.META_APP_ID ?? '4228934334073184',
  metaAppSecret: process.env.META_APP_SECRET ?? '',
  whatsappGraphVersion: process.env.WHATSAPP_GRAPH_VERSION ?? 'v21.0',
  whatsappWebhookVerifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ?? '',
  publicWebUrl: process.env.PUBLIC_WEB_URL ?? 'http://localhost:5173',
};

export function supabaseConfigurado(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey && !env.supabaseServiceRoleKey.startsWith('cole_'));
}
