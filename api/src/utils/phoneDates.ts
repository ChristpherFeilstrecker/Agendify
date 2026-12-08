/** Telefone guardado/buscado só com dígitos (a máscara é só exibição no front). */
export function somenteDigitos(valor: string): string {
  return String(valor ?? '').replace(/\D/g, '');
}

export function telefoneValido(digitos: string): boolean {
  return digitos.length >= 10 && digitos.length <= 11;
}

/**
 * Normaliza um WhatsApp brasileiro para só dígitos com DDI (55...).
 * Aceita com ou sem máscara e com ou sem o 55. Retorna null se inválido.
 */
export function normalizarWhatsapp(valor: string): string | null {
  const digitos = somenteDigitos(valor);
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) return digitos;
  return null;
}

/**
 * Forma canônica do telefone no WhatsApp/Meta (wa_id): celulares
 * brasileiros aparecem SEM o 9 extra do DDD (ex.: o cliente digita
 * 51 99472-8205 no site, mas a Meta entrega 555194728205). Toda
 * comparação/gravação do lado WhatsApp usa esta forma, senão a
 * janela de 24h e os cliques em botões não casam com o cadastro.
 */
export function telefoneCanonicoMeta(valor: string): string | null {
  const normalizado = normalizarWhatsapp(valor);
  if (!normalizado) return null;
  if (normalizado.length === 13 && normalizado[4] === '9') {
    return normalizado.slice(0, 4) + normalizado.slice(5);
  }
  return normalizado;
}

/** Horários são montados no fuso de Brasília (UTC-03:00, sem horário de verão). */
export const OFFSET_BRASILIA = '-03:00';

export function diaSemanaDeData(data: string): number {
  // meio-dia UTC evita virada de dia por fuso
  return new Date(`${data}T12:00:00Z`).getUTCDay();
}

export function instanteDeDataHora(data: string, hora: string): Date {
  const h = hora.length === 5 ? `${hora}:00` : hora;
  return new Date(`${data}T${h}${OFFSET_BRASILIA}`);
}

export function adicionarMinutos(data: Date, minutos: number): Date {
  return new Date(data.getTime() + minutos * 60_000);
}

export function intervalosSobrepoem(aInicio: Date, aFim: Date, bInicio: Date, bFim: Date): boolean {
  return aInicio < bFim && bInicio < aFim;
}
