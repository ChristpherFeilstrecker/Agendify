import { randomBytes } from 'crypto';
import { db } from './empresaService';
import { badRequest, unavailable } from '../utils/errors';

/**
 * Upload de imagens públicas (logo da empresa, QR Code Pix, foto
 * do profissional) para o bucket público "imagens" do Supabase
 * Storage. O bucket é criado automaticamente no primeiro uso.
 * Comprovantes de pagamento NÃO usam isto: ficam no bucket
 * privado "comprovantes", com URL assinada.
 */

const TIPOS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export function validarImagem(mimetype: string): string {
  const ext = TIPOS[mimetype];
  if (!ext) throw badRequest('Envie uma imagem PNG, JPG ou WEBP');
  return ext;
}

export async function uploadImagemPublica(
  file: { buffer: Buffer; mimetype: string },
  pasta: string,
): Promise<string> {
  const ext = validarImagem(file.mimetype);
  const caminho = `${pasta}/${Date.now()}-${randomBytes(4).toString('hex')}.${ext}`;
  const storage = db().storage;
  let { error } = await storage.from('imagens').upload(caminho, file.buffer, {
    contentType: file.mimetype,
    upsert: false,
  });
  if (error && /bucket not found/i.test(error.message)) {
    const { error: criarError } = await storage.createBucket('imagens', {
      public: true,
      fileSizeLimit: '2MB',
      allowedMimeTypes: Object.keys(TIPOS),
    });
    if (criarError && !/already exists/i.test(criarError.message)) {
      throw unavailable('Não foi possível preparar o armazenamento de imagens no Supabase.');
    }
    ({ error } = await storage.from('imagens').upload(caminho, file.buffer, {
      contentType: file.mimetype,
      upsert: false,
    }));
  }
  if (error) throw unavailable(`Falha ao enviar a imagem: ${error.message}`);
  const { data } = storage.from('imagens').getPublicUrl(caminho);
  return data.publicUrl;
}

/* ---------- Vídeos de tutorial (bucket público 'tutoriais') ---------- */
const TIPOS_VIDEO: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

export async function uploadVideoPublico(
  file: { buffer: Buffer; mimetype: string },
  pasta: string,
): Promise<string> {
  const ext = TIPOS_VIDEO[file.mimetype];
  if (!ext) throw badRequest('Envie um vídeo MP4, WEBM ou MOV');
  const caminho = `${pasta}/${Date.now()}-${randomBytes(4).toString('hex')}.${ext}`;
  const storage = db().storage;
  let { error } = await storage.from('tutoriais').upload(caminho, file.buffer, {
    contentType: file.mimetype,
    upsert: false,
  });
  if (error && /bucket not found/i.test(error.message)) {
    const { error: criarError } = await storage.createBucket('tutoriais', {
      public: true,
      // O plano gratuito do Supabase aceita no máximo 50MB por arquivo.
      fileSizeLimit: '50MB',
      allowedMimeTypes: Object.keys(TIPOS_VIDEO),
    });
    if (criarError && !/already exists/i.test(criarError.message)) {
      throw unavailable(`Não foi possível preparar o armazenamento de vídeos no Supabase: ${criarError.message}`);
    }
    ({ error } = await storage.from('tutoriais').upload(caminho, file.buffer, {
      contentType: file.mimetype,
      upsert: false,
    }));
  }
  if (error) throw unavailable(`Falha ao enviar o vídeo: ${error.message}`);
  const { data } = storage.from('tutoriais').getPublicUrl(caminho);
  return data.publicUrl;
}
