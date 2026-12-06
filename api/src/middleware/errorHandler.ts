import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../utils/errors';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({ erro: 'Dados inválidos', detalhes: err.issues.map((i) => i.message) });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ erro: err.message });
    return;
  }
  const anyErr = err as { code?: string; message?: string };
  if (anyErr?.code === '23P01') {
    res.status(409).json({ erro: 'Horário já ocupado' });
    return;
  }
  if (anyErr?.code === '23505') {
    res.status(409).json({ erro: 'Registro duplicado' });
    return;
  }
  if (anyErr?.code === '23503') {
    res.status(409).json({ erro: 'Registro em uso por outro cadastro' });
    return;
  }
  console.error(err);
  res.status(500).json({ erro: 'Erro interno do servidor' });
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}
