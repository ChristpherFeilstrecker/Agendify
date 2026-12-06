import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { unauthorized } from '../utils/errors';

export interface PlataformaToken {
  sub: string;
  papel: 'plataforma';
  nome_usuario: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      plataforma?: PlataformaToken;
    }
  }
}

export function assinarTokenPlataforma(payload: PlataformaToken): string {
  if (!env.jwtSecret) throw new Error('JWT_SECRET não configurado');
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '8h' });
}

/** Exige JWT válido do master geral (papel 'plataforma'). */
export function authPlataforma(req: Request, _res: Response, next: NextFunction): void {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token || !env.jwtSecret) throw unauthorized();
    let payload: PlataformaToken;
    try {
      payload = jwt.verify(token, env.jwtSecret) as PlataformaToken;
    } catch {
      throw unauthorized('Token inválido ou expirado');
    }
    if (payload.papel !== 'plataforma') throw unauthorized('Token não é do master da plataforma');
    req.plataforma = payload;
    next();
  } catch (err) {
    next(err);
  }
}
