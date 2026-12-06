import { createHash, randomBytes } from 'crypto';
import { db } from './empresaService';
import { badRequest } from '../utils/errors';
import { env } from '../config/env';

/**
 * Redefinição de senha por e-mail ("esqueci minha senha").
 *
 * O link enviado carrega um token aleatório; no banco fica só o
 * hash SHA-256 dele, com validade de 1 hora e uso único. Vale
 * para os dois logins com senha: master geral (plataforma_admins)
 * e usuários da empresa (usuarios_admin). O login da cliente
 * (nome + telefone) não tem senha e não usa isto.
 */

const VALIDADE_MS = 60 * 60 * 1000; // 1 hora

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function criarTokenRedefinicao(alvo: { plataformaAdminId?: string; usuarioAdminId?: string }): Promise<string> {
  const token = randomBytes(32).toString('hex');
  const { error } = await db()
    .from('redefinicoes_senha')
    .insert({
      plataforma_admin_id: alvo.plataformaAdminId ?? null,
      usuario_admin_id: alvo.usuarioAdminId ?? null,
      token_hash: hashToken(token),
      expira_em: new Date(Date.now() + VALIDADE_MS).toISOString(),
    });
  if (error) throw error;
  return token;
}

export interface TokenRedefinicao {
  id: string;
  plataforma_admin_id: string | null;
  usuario_admin_id: string | null;
}

export async function validarTokenRedefinicao(token: string): Promise<TokenRedefinicao> {
  if (!token) throw badRequest('Link de redefinição inválido');
  const { data, error } = await db()
    .from('redefinicoes_senha')
    .select('id, plataforma_admin_id, usuario_admin_id, expira_em, usado_em')
    .eq('token_hash', hashToken(token))
    .maybeSingle();
  if (error) throw error;
  if (!data || data.usado_em) throw badRequest('Link de redefinição inválido ou já usado. Peça um novo em "Esqueci minha senha".');
  if (new Date(data.expira_em).getTime() < Date.now()) throw badRequest('Link de redefinição expirado. Peça um novo em "Esqueci minha senha".');
  return data as TokenRedefinicao;
}

export async function consumirTokenRedefinicao(id: string): Promise<void> {
  const { error } = await db()
    .from('redefinicoes_senha')
    .update({ usado_em: new Date().toISOString() })
    .eq('id', id)
    .is('usado_em', null);
  if (error) throw error;
}

export function linkRedefinicao(token: string, origem: { tipo: 'master' } | { tipo: 'empresa'; slug: string }): string {
  const base = (env.publicWebUrl || 'http://localhost:5173').replace(/\/$/, '');
  const params = new URLSearchParams({ token });
  if (origem.tipo === 'empresa') params.set('slug', origem.slug);
  return `${base}/redefinir-senha?${params.toString()}`;
}
