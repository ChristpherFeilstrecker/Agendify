import 'dotenv/config';

export const env = {
  port: Number(process.env.PORT ?? 3000),
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  jwtSecret: process.env.JWT_SECRET ?? '',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  nodeEnv: process.env.NODE_ENV ?? 'development',
};

export function supabaseConfigurado(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey && !env.supabaseServiceRoleKey.startsWith('cole_'));
}
