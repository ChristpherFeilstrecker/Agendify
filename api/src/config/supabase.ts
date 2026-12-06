import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, supabaseConfigurado } from './env';

let client: SupabaseClient | null = null;

/** Cliente Supabase com service_role — uso exclusivo do servidor. */
export function getSupabase(): SupabaseClient | null {
  if (!supabaseConfigurado()) return null;
  if (!client) {
    client = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
