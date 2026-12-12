import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { buscarEmpresaPorSlug } from '../services/empresaService';
import { situacaoAssinatura } from '../services/assinaturaService';
import { forbidden, unauthorized } from '../utils/errors';

export interface AdminToken {
  sub: string;
  empresa_id: string;
  papel: 'master' | 'profissional';
  nome_usuario: string;
  pode_ver_outros_profissionais: boolean;
  pode_ver_financeiro: boolean;
  profissional_id: string | null;
  abas: string[];
}

/** Abas que um profissional pode receber (Pagamento e Equipe são só do master). */
export const ABAS_PROFISSIONAL = ['agenda', 'turmas', 'alunos', 'servicos', 'folgas', 'financeiro', 'whatsapp', 'site', 'perfil', 'suporte'] as const;
export const ABAS_PADRAO_PROFISSIONAL = ['agenda', 'folgas', 'perfil', 'suporte'];

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      admin?: AdminToken;
    }
  }
}

export function assinarToken(payload: AdminToken, permanente = false): string {
  if (!env.jwtSecret) throw new Error('JWT_SECRET não configurado');
  // Padrão 24h; "manter conectado" no login = 1 ano (Christopher, 2026-12-12).
  return jwt.sign(payload, env.jwtSecret, { expiresIn: permanente ? '365d' : '24h' });
}

/** Exige JWT válido e confere que a empresa do token é a empresa da rota (:slug). */
export async function authAdmin(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token || !env.jwtSecret) throw unauthorized();
    let payload: AdminToken;
    try {
      payload = jwt.verify(token, env.jwtSecret) as AdminToken;
    } catch {
      throw unauthorized('Token inválido ou expirado');
    }
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    if (empresa.id !== payload.empresa_id) throw forbidden('Token não pertence a esta empresa');
    req.admin = payload;
    // Empresa bloqueada por pendência: só pagamento, suporte,
    // perfil e troca de senha funcionam, para ela regularizar.
    const assinatura = await situacaoAssinatura(empresa);
    if (assinatura.bloqueada) {
      const liberado = /\/(pagamento|empresa|suporte|minha-senha|notificacoes)(\/|$)/.test(req.path);
      if (!liberado) {
        throw forbidden(
          'Serviço bloqueado por pendência financeira. Acesse a aba Pagamento para regularizar e liberar o acesso.',
        );
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireMaster(req: Request, _res: Response, next: NextFunction): void {
  if (req.admin?.papel !== 'master') return next(forbidden('Apenas o master da empresa pode fazer isso'));
  next();
}

export function requireFinanceiro(req: Request, _res: Response, next: NextFunction): void {
  const a = req.admin;
  if (!a || (a.papel !== 'master' && !(a.abas ?? []).includes('financeiro') && !a.pode_ver_financeiro)) {
    return next(forbidden('Sem permissão para o financeiro'));
  }
  next();
}

/** Master passa sempre; profissional precisa ter a aba liberada pelo master. */
export function requireAba(aba: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const a = req.admin;
    if (!a) return next(unauthorized());
    if (a.papel === 'master') return next();
    if ((a.abas ?? []).includes(aba)) return next();
    return next(forbidden('Sem permissão para esta aba'));
  };
}

/** Igual ao requireAba, mas aceita qualquer uma das abas (ex.: serviços são lidos também pela Agenda). */
export function requireAlgumaAba(...abas: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const a = req.admin;
    if (!a) return next(unauthorized());
    if (a.papel === 'master') return next();
    if (abas.some((aba) => (a.abas ?? []).includes(aba))) return next();
    return next(forbidden('Sem permissão para esta aba'));
  };
}
