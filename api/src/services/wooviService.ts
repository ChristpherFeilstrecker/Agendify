/**
 * Cliente da API da Woovi/OpenPix (PSP do sinal via Pix).
 *
 * Decisão do Christopher em 2026-12-08 (pesquisa em
 * concorrentes/psp-pix-confirmacao-automatica.md): Woovi, porque a
 * subconta do salão é identificada pela chave Pix que ele já tem —
 * nenhum salão precisa abrir conta nova.
 *
 * Credencial: WOOVI_APP_ID no ambiente (Render). Sem ela, o sinal
 * fica desligado e o agendamento segue o fluxo atual.
 * Sandbox: WOOVI_BASE_URL=https://api.woovi-sandbox.com (opcional).
 */

export function wooviConfigurada(): boolean {
  return Boolean(process.env.WOOVI_APP_ID);
}

function baseUrl(): string {
  return (process.env.WOOVI_BASE_URL || 'https://api.woovi.com').replace(/\/$/, '');
}

async function chamarWoovi<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  const appId = process.env.WOOVI_APP_ID;
  if (!appId) throw new Error('WOOVI_APP_ID não configurado');
  const res = await fetch(`${baseUrl()}${caminho}`, {
    method: metodo,
    headers: { Authorization: appId, 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const texto = await res.text();
  let json: unknown = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const detalhe =
      (json as { error?: string } | null)?.error ?? texto.slice(0, 200);
    throw new Error(`Woovi ${metodo} ${caminho} falhou (${res.status}): ${detalhe}`);
  }
  return json as T;
}

export interface CobrancaWoovi {
  correlationID: string;
  transactionID?: string;
  brCode: string;
  qrCodeImage?: string;
  paymentLinkUrl?: string;
  status: string; // ACTIVE | COMPLETED | EXPIRED
  value: number; // centavos
  expiresDate?: string;
  paidAt?: string;
  pix?: { endToEndId?: string; value?: number; fee?: number };
}

/** Cria (ou confirma) a subconta do salão a partir da chave Pix dele. */
export async function garantirSubcontaWoovi(nome: string, pixKey: string): Promise<void> {
  try {
    await chamarWoovi('POST', '/api/v1/subaccount', { name: nome, pixKey });
  } catch (err) {
    // Subconta já existente devolve erro de duplicidade: segue o jogo.
    const msg = err instanceof Error ? err.message : String(err);
    if (!/exist|duplic|already/i.test(msg)) throw err;
  }
}

/**
 * Cria a cobrança do sinal com split de 100% para a subconta do
 * salão. Valor em reais aqui; a Woovi trabalha em centavos.
 */
export async function criarCobrancaSinal(dados: {
  correlationID: string;
  valorReais: number;
  pixKeySalao: string;
  expiraSegundos: number;
  comentario: string;
}): Promise<CobrancaWoovi> {
  const centavos = Math.round(dados.valorReais * 100);
  const json = await chamarWoovi<{ charge: CobrancaWoovi }>('POST', '/api/v1/charge', {
    correlationID: dados.correlationID,
    value: centavos,
    comment: dados.comentario.slice(0, 140),
    expiresIn: dados.expiraSegundos,
    splits: [{ pixKey: dados.pixKeySalao, value: centavos }],
  });
  return json.charge;
}

/** Consulta a cobrança na Woovi (fonte da verdade no webhook/polling). */
export async function consultarCobranca(correlationID: string): Promise<CobrancaWoovi | null> {
  try {
    const json = await chamarWoovi<{ charge: CobrancaWoovi }>(
      'GET',
      `/api/v1/charge/${encodeURIComponent(correlationID)}`,
    );
    return json.charge ?? null;
  } catch {
    return null;
  }
}

/** Devolve (total) o Pix de uma cobrança paga. */
export async function devolverCobranca(correlationID: string, valorReais: number): Promise<void> {
  const centavos = Math.round(valorReais * 100);
  await chamarWoovi('POST', `/api/v1/charge/${encodeURIComponent(correlationID)}/refund`, {
    value: centavos,
  });
}

export interface SaldoSubconta {
  balance: number; // centavos
}

/** Saldo reservado na subconta do salão (centavos). */
export async function saldoSubconta(pixKey: string): Promise<number> {
  const json = await chamarWoovi<{ subAccount?: SaldoSubconta }>(
    'GET',
    `/api/v1/subaccount/${encodeURIComponent(pixKey)}`,
  );
  return json.subAccount?.balance ?? 0;
}

/** Saca o saldo da subconta para a chave Pix do salão. */
export async function sacarSubconta(pixKey: string, valorReais: number): Promise<void> {
  await chamarWoovi('POST', `/api/v1/subaccount/${encodeURIComponent(pixKey)}/withdraw`, {
    value: Math.round(valorReais * 100),
  });
}
