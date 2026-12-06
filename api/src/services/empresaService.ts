import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from '../config/supabase';
import { notFound, unavailable } from '../utils/errors';

export function db(): SupabaseClient {
  const client = getSupabase();
  if (!client) throw unavailable();
  return client;
}

export interface Empresa {
  id: string;
  slug: string;
  nome_exibicao: string;
  imagem_url: string | null;
  cor_primaria: string | null;
  cor_secundaria: string | null;
  plano: string;
  whatsapp_telefone: string | null;
  site_adicional_ativo?: boolean;
  lembrete_1_dia_ativo: boolean;
  lembrete_manha_ativo: boolean;
  pix_qr_code_url: string | null;
  pix_copia_cola: string | null;
  pix_chave: string | null;
  pix_nome_recebedor: string | null;
  pix_cidade: string | null;
  teste_meses: number;
  primeiro_mes_pago: string | null;
  bloqueio_manual?: boolean;
  criado_em: string;
}

export async function buscarEmpresaPorSlug(slug: string): Promise<Empresa> {
  const { data, error } = await db().from('empresas').select('*').eq('slug', slug).maybeSingle();
  if (error) throw error;
  if (!data) throw notFound('Empresa não encontrada');
  return data as Empresa;
}

export function empresaPublica(e: Empresa) {
  return {
    id: e.id,
    slug: e.slug,
    nome_exibicao: e.nome_exibicao,
    imagem_url: e.imagem_url,
    cor_primaria: e.cor_primaria,
    cor_secundaria: e.cor_secundaria,
    plano: e.plano,
    // Contato público da empresa: é o número que o cliente já usa
    // para falar com o salão e pelo qual os envios saem.
    whatsapp_telefone: e.whatsapp_telefone,
  };
}


/** Site adicional contratado? (tolerante se o script 14 ainda não rodou) */
export async function siteAdicionalAtivo(empresaId: string): Promise<boolean> {
  try {
    const { data, error } = await db().from('empresas').select('site_adicional_ativo').eq('id', empresaId).maybeSingle();
    if (error || !data) return false;
    return Boolean((data as { site_adicional_ativo?: boolean }).site_adicional_ativo);
  } catch {
    return false;
  }
}
