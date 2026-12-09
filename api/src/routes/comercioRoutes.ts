import { Router } from 'express';
import { z } from 'zod';
import { authAdmin, requireMaster } from '../middleware/authAdmin';
import { asyncHandler } from '../middleware/errorHandler';
import { badRequest } from '../utils/errors';
import { buscarEmpresaPorSlug, db } from '../services/empresaService';
import {
  atualizarProduto,
  cancelarVenda,
  criarProduto,
  criarVenda,
  financeiroComercio,
  listarProdutos,
} from '../services/comercioService';

const router = Router();

router.use('/:slug', authAdmin);

async function empresaComercio(req: { params: Record<string, unknown> }) {
  const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
  if ((empresa as { tipo?: string }).tipo !== 'comercio') {
    throw badRequest('Esta empresa não é um comércio (V2)');
  }
  return empresa;
}

router.get(
  '/:slug/empresa',
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    res.json({
      id: empresa.id,
      slug: empresa.slug,
      nome_exibicao: empresa.nome_exibicao,
      plano: empresa.plano,
      pix_chave: empresa.pix_chave,
      pix_nome_recebedor: empresa.pix_nome_recebedor,
      pix_cidade: empresa.pix_cidade,
      cor_primaria: empresa.cor_primaria,
      cor_secundaria: empresa.cor_secundaria,
    });
  }),
);

router.put(
  '/:slug/empresa',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    const body = z
      .object({
        nome_exibicao: z.string().trim().min(2, 'Informe o nome do comércio').max(80),
      })
      .parse(req.body);
    const { error } = await db().from('empresas').update(body).eq('id', empresa.id);
    if (error) throw error;
    res.json({ ok: true });
  }),
);

router.put(
  '/:slug/pix',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    const body = z
      .object({
        pix_chave: z.string().trim().min(3, 'Informe a chave Pix'),
        pix_nome_recebedor: z.string().trim().min(2, 'Informe o nome do recebedor'),
        pix_cidade: z.string().trim().min(2, 'Informe a cidade'),
      })
      .parse(req.body);
    const { error } = await db().from('empresas').update(body).eq('id', empresa.id);
    if (error) throw error;
    res.json({ ok: true });
  }),
);

router.get(
  '/:slug/produtos',
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    res.json(await listarProdutos(empresa.id));
  }),
);

router.post(
  '/:slug/produtos',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    const body = z
      .object({
        nome: z.string().trim().min(1, 'Informe o nome do produto'),
        tipo_medida: z.enum(['unidade', 'peso', 'metro', 'dose']),
        preco: z.number().min(0),
        custo: z.number().min(0).optional(),
        estoque: z.number().min(0).optional(),
        estoque_minimo: z.number().min(0).optional(),
        doses_por_garrafa: z.number().int().min(1).optional().nullable(),
        garrafas_estoque: z.number().int().min(0).optional(),
      })
      .parse(req.body);
    res.status(201).json(await criarProduto(empresa.id, body));
  }),
);

router.put(
  '/:slug/produtos/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    const body = z
      .object({
        nome: z.string().trim().min(1).optional(),
        tipo_medida: z.enum(['unidade', 'peso', 'metro', 'dose']).optional(),
        preco: z.number().min(0).optional(),
        custo: z.number().min(0).optional(),
        estoque: z.number().min(0).optional(),
        estoque_minimo: z.number().min(0).optional(),
        doses_por_garrafa: z.number().int().min(1).optional().nullable(),
        garrafas_estoque: z.number().int().min(0).optional(),
        ativo: z.boolean().optional(),
      })
      .parse(req.body);
    res.json(await atualizarProduto(empresa.id, String(req.params.id), body));
  }),
);

router.post(
  '/:slug/vendas',
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    const body = z
      .object({
        forma_pagamento: z.enum(['pix', 'dinheiro', 'cartao']),
        itens: z
          .array(z.object({ produto_id: z.string().min(1), quantidade: z.number().positive() }))
          .min(1, 'Adicione pelo menos um produto'),
      })
      .parse(req.body);
    res.status(201).json(await criarVenda(empresa, body.itens, body.forma_pagamento));
  }),
);

router.post(
  '/:slug/vendas/:id/cancelar',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    res.json(await cancelarVenda(empresa.id, String(req.params.id)));
  }),
);

router.get(
  '/:slug/financeiro',
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    res.json(await financeiroComercio(empresa.id, typeof req.query.inicio === 'string' ? req.query.inicio : undefined, typeof req.query.fim === 'string' ? req.query.fim : undefined));
  }),
);

export default router;
