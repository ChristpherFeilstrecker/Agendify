export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function badRequest(message = 'Dados inválidos'): HttpError {
  return new HttpError(400, message);
}
export function unauthorized(message = 'Não autenticado'): HttpError {
  return new HttpError(401, message);
}
export function forbidden(message = 'Sem permissão'): HttpError {
  return new HttpError(403, message);
}
export function notFound(message = 'Não encontrado'): HttpError {
  return new HttpError(404, message);
}
export function conflict(message = 'Horário já ocupado'): HttpError {
  return new HttpError(409, message);
}
export function unavailable(message = 'Supabase não configurado no servidor'): HttpError {
  return new HttpError(503, message);
}
