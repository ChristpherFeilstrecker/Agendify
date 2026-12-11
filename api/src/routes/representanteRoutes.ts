import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errorHandler';
import {
  cadastrarEmpresaPeloRepresentante,
  loginRepresentante,
  painelRepresentante,
  verificarTokenRepresentante,
} from '../services/representanteService';

const router = Router();

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        codigo: z.string().trim().min(1),
        senha: z.string().min(1),
      })
      .parse(req.body);
    const resultado = await loginRepresentante(body.codigo, body.senha);
    res.json({
      token: resultado.token,
      representante: {
        id: resultado.representante.id,
        nome: resultado.representante.nome,
        codigo: resultado.representante.codigo,
      },
    });
  }),
);

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const token = verificarTokenRepresentante(req.headers.authorization);
    const painel = await painelRepresentante(token.sub);
    res.json(painel);
  }),
);

router.post(
  '/cadastro',
  asyncHandler(async (req, res) => {
    const token = verificarTokenRepresentante(req.headers.authorization);
    const body = z
      .object({
        nome_exibicao: z.string().trim().min(2, 'Informe o nome da empresa'),
        plano: z.enum(['basico', 'intermediario', 'completo']),
        whatsapp_telefone: z.string().trim().optional().nullable(),
        cortesia_meses: z.union([z.literal(1), z.literal(2)]),
        site_adicional: z.boolean().optional(),
        atendente_ia: z.boolean().optional(),
        tema_site: z.enum(['a', 'c', 'd', 'e']).optional(),
        extras: z.object({ produtos: z.boolean().optional(), turmas: z.boolean().optional() }).optional(),
        master: z.object({
          nome_usuario: z.string().trim().min(3, 'Usuário do cliente: mínimo 3 caracteres'),
          email: z.string().trim().email('E-mail do cliente inválido'),
          senha: z.string().min(6, 'Senha do cliente: mínimo 6 caracteres'),
        }),
      })
      .parse(req.body);
    const resultado = await cadastrarEmpresaPeloRepresentante(token.sub, body);
    res.status(201).json(resultado);
  }),
);

export default router;
