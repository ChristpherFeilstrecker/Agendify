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
import { cancelarReservaProduto, configEntrega, formasPagamento } from '../services/produtoReservasService';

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
      vitrine_ativa: (empresa as { vitrine_ativa?: boolean }).vitrine_ativa === true,
      formas: formasPagamento(empresa as never),
      entrega: configEntrega(empresa as never),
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
        imagem_url: z.string().trim().max(2000).nullable().optional(),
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
        imagem_url: z.string().trim().max(2000).nullable().optional(),
        destaque: z.boolean().optional(),
        descricao: z.string().trim().max(600).nullable().optional(),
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


/* ---------- Vitrine online (vendas pelo link) ---------- */

router.put(
  '/:slug/vitrine-config',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    const body = z
      .object({
        vitrine_ativa: z.boolean().optional(),
        pix: z.boolean().optional(),
        cartao: z.boolean().optional(),
        dinheiro: z.boolean().optional(),
        entrega_ativo: z.boolean().optional(),
        taxa_entrega: z.number().min(0).optional(),
        frete_gratis_acima: z.number().min(0).nullable().optional(),
      })
      .parse(req.body);
    const update: Record<string, unknown> = {};
    if (body.vitrine_ativa !== undefined) update.vitrine_ativa = body.vitrine_ativa;
    if (body.pix !== undefined) update.venda_pix = body.pix;
    if (body.cartao !== undefined) update.venda_cartao = body.cartao;
    if (body.dinheiro !== undefined) update.venda_dinheiro = body.dinheiro;
    if (body.entrega_ativo !== undefined) update.entrega_ativo = body.entrega_ativo;
    if (body.taxa_entrega !== undefined) update.taxa_entrega = body.taxa_entrega;
    if (body.frete_gratis_acima !== undefined) update.frete_gratis_acima = body.frete_gratis_acima;
    if (Object.keys(update).length === 0) { res.json({ ok: true }); return; }
    const { error } = await db().from('empresas').update(update).eq('id', empresa.id);
    if (error) throw badRequest('Não foi possível salvar. A vitrine ainda está sendo ativada nesta empresa.');
    res.json({ ok: true });
  }),
);

router.put(
  '/:slug/produtos/:id/vitrine',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    const body = z.object({ disponivel_venda: z.boolean() }).parse(req.body);
    const { error } = await db().from('produtos_comercio').update({ disponivel_venda: body.disponivel_venda }).eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    if (error) throw badRequest('Não foi possível salvar. A vitrine ainda está sendo ativada nesta empresa.');
    res.json({ ok: true });
  }),
);

router.get(
  '/:slug/reservas',
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    const { data, error } = await db()
      .from('produto_reservas')
      .select('*, produto_reserva_itens(nome, quantidade, valor_unitario)')
      .eq('empresa_id', empresa.id)
      .order('criado_em', { ascending: false })
      .limit(100);
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/reservas/:id/confirmar',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    const { data: reserva } = await db().from('produto_reservas').select('id, status, forma_pagamento').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!reserva) throw badRequest('Reserva não encontrada');
    if (reserva.status === 'cancelado') throw badRequest('Esta reserva foi cancelada');
    const novoStatus = reserva.status === 'reservado' ? 'pago' : 'entregue';
    const { error } = await db().from('produto_reservas').update({ status: novoStatus, ...(novoStatus === 'pago' ? { pago_em: new Date().toISOString() } : {}) }).eq('id', reserva.id);
    if (error) throw error;
    res.json({ ok: true, status: novoStatus });
  }),
);

router.post(
  '/:slug/reservas/:id/cancelar',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await empresaComercio(req);
    await cancelarReservaProduto(empresa as never, String(req.params.id));
    await db().from('produto_reservas').update({ status: 'cancelado' }).eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    res.json({ ok: true });
  }),
);

export default router;
