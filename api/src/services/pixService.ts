import * as QRCode from 'qrcode';

/**
 * Geração de Pix copia e cola com valor exato (BR Code / EMV,
 * padrão do Banco Central). Não precisa de integração com banco:
 * o código é montado a partir da chave Pix do recebedor, do nome,
 * da cidade e do valor. O app do banco de quem paga lê o código
 * já com o valor preenchido.
 *
 * Limite conhecido: sem API de banco/PSP não há confirmação
 * automática de recebimento — a empresa confirma manualmente
 * (marca "pago" na agenda). Confirmação automática é o Pix
 * dinâmico via PSP, plano futuro.
 */

function campo(id: string, valor: string): string {
  return `${id}${String(valor.length).padStart(2, '0')}${valor}`;
}

/** Nome/cidade no padrão do BR Code: maiúsculas, sem acento, truncado. */
export function normalizarTextoPix(texto: string, maximo: number): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maximo)
    .trim();
}

function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface DadosPix {
  chave: string;
  nomeRecebedor: string;
  cidade: string;
  valor: number;
  txid: string;
  /** Descrição do pagamento (ex.: o que está sendo comprado). Vai no campo
   * 26-02 do BR Code; a maioria dos bancos mostra na tela de confirmação. */
  descricao?: string;
}

export function gerarPixCopiaCola(dados: DadosPix): string {
  const chave = dados.chave.trim();
  const nome = normalizarTextoPix(dados.nomeRecebedor || 'RECEBEDOR', 25) || 'RECEBEDOR';
  const cidade = normalizarTextoPix(dados.cidade || 'BRASIL', 15) || 'BRASIL';
  const txid = (dados.txid.replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || 'AGENDIFY').toUpperCase();
  const descricao = dados.descricao ? normalizarTextoPix(dados.descricao, 40) : '';
  const conta = campo('00', 'BR.GOV.BCB.PIX') + campo('01', chave) + (descricao ? campo('02', descricao) : '');
  const adicional = campo('05', txid);
  const semCrc =
    campo('00', '01') +
    campo('26', conta) +
    campo('52', '0000') +
    campo('53', '986') +
    campo('54', dados.valor.toFixed(2)) +
    campo('58', 'BR') +
    campo('59', nome) +
    campo('60', cidade) +
    campo('62', adicional) +
    '6304';
  return semCrc + crc16(semCrc);
}

export async function gerarQrPngDataUrl(copiaCola: string): Promise<string> {
  return QRCode.toDataURL(copiaCola, { width: 480, margin: 1, errorCorrectionLevel: 'M' });
}

export interface PixGerado {
  valor: number;
  valor_fixo: true;
  copia_cola: string;
  qr_code_url: string;
}

export async function gerarPixComValor(dados: DadosPix): Promise<PixGerado> {
  const copiaCola = gerarPixCopiaCola(dados);
  return {
    valor: dados.valor,
    valor_fixo: true,
    copia_cola: copiaCola,
    qr_code_url: await gerarQrPngDataUrl(copiaCola),
  };
}
