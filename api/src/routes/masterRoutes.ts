import { Router } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { z } from 'zod';
import { db, type Empresa } from '../services/empresaService';
import { assinarTokenPlataforma, authPlataforma } from '../middleware/authPlataforma';
import { asyncHandler } from '../middleware/errorHandler';
import { badRequest, notFound, unauthorized, unavailable } from '../utils/errors';
import { normalizarWhatsapp } from '../utils/phoneDates';
import { buscarConfigPlataforma, competenciaDe, criarNotificacao } from '../services/pagamentoService';
import { primeiroMesPagoCalculado, primeiroMesPagoDe, situacaoAssinatura, somarMeses } from '../services/assinaturaService';
import { fecharUsoWhatsapp } from '../services/whatsappService';
import { consumirTokenRedefinicao, criarTokenRedefinicao, linkRedefinicao, validarTokenRedefinicao } from '../services/senhaService';
import { enviarLinkRedefinicao } from '../services/emailService';
import { uploadImagemPublica, uploadVideoPublico } from '../services/storageService';
import { planoDe } from '../config/planos';
import { criarEmpresaComMaster } from '../services/cadastroEmpresaService';
import {
  atualizarRepresentante,
  criarRepresentante,
  detalheRepresentante,
  excluirRepresentante,
  listarRepresentantes,
  marcarComissoesPagas,
  sincronizarComissoesEmpresa,
} from '../services/representanteService';

const router = Router();

/* ---------- Login do master geral ---------- */
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = z.object({ nome_usuario: z.string().trim().min(1), senha: z.string().min(1) }).parse(req.body);
    // Aceita nome de usuário OU e-mail como login.
    const loginDigitado = body.nome_usuario.trim().replace(/[,()]/g, '');
    const { data: candidatos, error } = await db()
      .from('plataforma_admins')
      .select('id, nome_usuario, email, senha_hash')
      .or(`nome_usuario.ilike.${loginDigitado},email.ilike.${loginDigitado}`);
    if (error) throw error;
    let admin = null;
    for (const candidato of candidatos ?? []) {
      if (await bcrypt.compare(body.senha, candidato.senha_hash)) { admin = candidato; break; }
    }
    if (!admin) throw unauthorized('Usuário ou senha inválidos');
    const token = assinarTokenPlataforma({ sub: admin.id, papel: 'plataforma', nome_usuario: admin.nome_usuario });
    res.json({ token, usuario: { id: admin.id, nome_usuario: admin.nome_usuario, email: admin.email, papel: 'plataforma' } });
  }),
);

/* ---------- Esqueci minha senha (master geral) ---------- */
// Resposta sempre genérica: não revela se o e-mail existe.
router.post(
  '/esqueci-senha',
  asyncHandler(async (req, res) => {
    const body = z.object({ email: z.string().email('Informe um e-mail válido') }).parse(req.body);
    const { data: admin } = await db()
      .from('plataforma_admins')
      .select('id, email')
      .eq('email', body.email)
      .maybeSingle();
    if (admin) {
      try {
        const token = await criarTokenRedefinicao({ plataformaAdminId: admin.id });
        await enviarLinkRedefinicao(admin.email, linkRedefinicao(token, { tipo: 'master' }), 'do master geral do PlinWeb');
      } catch (e) {
        // Falha de envio não vira erro na tela (resposta genérica), mas fica no log.
        console.error('[esqueci-senha master] falha ao enviar link:', e);
      }
    }
    res.json({ ok: true, mensagem: 'Se este e-mail estiver cadastrado, você recebe um link para redefinir a senha.' });
  }),
);

router.post(
  '/redefinir-senha',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ token: z.string().min(1), nova_senha: z.string().min(6, 'Nova senha com pelo menos 6 caracteres') })
      .parse(req.body);
    const registro = await validarTokenRedefinicao(body.token);
    if (!registro.plataforma_admin_id) throw badRequest('Link de redefinição inválido');
    const senha_hash = await bcrypt.hash(body.nova_senha, 10);
    const { error } = await db().from('plataforma_admins').update({ senha_hash }).eq('id', registro.plataforma_admin_id);
    if (error) throw error;
    await consumirTokenRedefinicao(registro.id);
    res.json({ ok: true });
  }),
);

router.use(authPlataforma);

/* ---------- Upload de imagem pública (QR Pix do recebedor) ---------- */
const uploadImagem = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Envie uma imagem PNG, JPG ou WEBP'));
  },
});

router.post(
  '/upload-imagem',
  (req, res, next) => {
    uploadImagem.single('arquivo')(req, res, (err: unknown) => {
      if (err) {
        const msg = err instanceof Error ? err.message : 'Arquivo inválido';
        next(badRequest(msg.includes('File too large') ? 'Imagem maior que 2MB' : msg));
        return;
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Envie a imagem no campo "arquivo"');
    const url = await uploadImagemPublica(req.file, 'plataforma');
    res.status(201).json({ url });
  }),
);

/* ---------- Trocar a própria senha (e e-mail) do master ---------- */
router.put(
  '/senha',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        senha_atual: z.string().min(1, 'Informe a senha atual'),
        nova_senha: z.string().min(6, 'Nova senha com pelo menos 6 caracteres'),
        nome_usuario: z.string().trim().min(2, 'Nome de usuário com pelo menos 2 caracteres').optional(),
        email: z.string().email('E-mail inválido').optional(),
      })
      .parse(req.body);
    const { data: admin, error } = await db()
      .from('plataforma_admins')
      .select('id, nome_usuario, email, senha_hash')
      .eq('id', req.plataforma!.sub)
      .maybeSingle();
    if (error) throw error;
    if (!admin) throw unauthorized('Sessão inválida, entre de novo');
    const ok = await bcrypt.compare(body.senha_atual, admin.senha_hash);
    if (!ok) throw unauthorized('Senha atual incorreta');
    const senha_hash = await bcrypt.hash(body.nova_senha, 10);
    const { data: atualizado, error: updateError } = await db()
      .from('plataforma_admins')
      .update({
        senha_hash,
        ...(body.email ? { email: body.email } : {}),
        ...(body.nome_usuario ? { nome_usuario: body.nome_usuario } : {}),
      })
      .eq('id', admin.id)
      .select('id, nome_usuario, email')
      .single();
    if (updateError) throw updateError;
    res.json({ ok: true, usuario: atualizado });
  }),
);

/* ---------- Configuração da plataforma (dados do Christopher) ---------- */
router.get(
  '/config',
  asyncHandler(async (_req, res) => {
    res.json(await buscarConfigPlataforma());
  }),
);

router.put(
  '/config',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome_recebedor: z.string().nullable().optional(),
        email: z.string().email().nullable().optional(),
        whatsapp_telefone: z.string().nullable().optional(),
        pix_qr_code_url: z.string().nullable().optional(),
        pix_copia_cola: z.string().nullable().optional(),
        pix_chave: z.string().trim().max(77, 'Chave Pix muito longa').nullable().optional(),
        pix_nome_recebedor: z.string().trim().max(60).nullable().optional(),
        pix_cidade: z.string().trim().max(30).nullable().optional(),
        limite_absorcao_whatsapp_teste: z.number().min(0).max(1000).optional(),
        demo_acesso_texto: z.string().trim().max(500).nullable().optional(),
        lia_modo: z.enum(['desativado', 'figurix', 'agendamento']).optional(),
        vendas_no_meu_numero: z.boolean().optional(),
      })
      .parse(req.body);
    if (body.whatsapp_telefone) {
      const normalizado = normalizarWhatsapp(body.whatsapp_telefone);
      if (!normalizado) throw badRequest('WhatsApp inválido: informe DDD + número');
      body.whatsapp_telefone = normalizado;
    }
    await buscarConfigPlataforma();
    const { data, error } = await db()
      .from('plataforma_config')
      .update({ ...body, atualizado_em: new Date().toISOString() })
      .eq('id', 1)
      .select('*')
      .single();
    if (error) throw error;
    res.json(data);
  }),
);

/* ---------- Empresas ---------- */
router.get(
  '/empresas',
  asyncHandler(async (_req, res) => {
    const competencia = competenciaDe();
    const { data: empresas, error } = await db()
      .from('empresas')
      .select('*')
      .order('nome_exibicao');
    if (error) throw error;
    const { data: masters } = await db()
      .from('usuarios_admin')
      .select('empresa_id, nome_usuario, email')
      .eq('papel', 'master');
    const masterPorEmpresa = new Map((masters ?? []).map((m) => [m.empresa_id, m]));
    const lista = [];
    for (const e of empresas ?? []) {
      const assinatura = await situacaoAssinatura(e as Empresa);
      lista.push({
        id: e.id,
        slug: e.slug,
        nome_exibicao: e.nome_exibicao,
        plano: e.plano,
        tipo: (e as { tipo?: string | null }).tipo ?? null,
        whatsapp_telefone: e.whatsapp_telefone,
        criado_em: e.criado_em,
        plano_nome: planoDe(e.plano).nome,
        plano_preco: planoDe(e.plano).precoMensal,
        site_adicional_ativo: Boolean((e as { site_adicional_ativo?: boolean }).site_adicional_ativo),
        extras: ((e as { extras?: Record<string, boolean> }).extras ?? {}) as Record<string, boolean>,
        atendente_ia_ativo: Boolean((e as { atendente_ia_ativo?: boolean }).atendente_ia_ativo),
        site_cobrar_no_teste: Boolean((e as { site_cobrar_no_teste?: boolean }).site_cobrar_no_teste),
        dominio: (e as { dominio?: string | null }).dominio ?? null,
        dominio_tipo: (e as { dominio_tipo?: string | null }).dominio_tipo ?? null,
        dominio_vencimento: (e as { dominio_vencimento?: string | null }).dominio_vencimento ?? null,
        dominio_pendente: Boolean((e as { dominio_pendente?: boolean }).dominio_pendente),
        master: masterPorEmpresa.get(e.id) ?? null,
        teste_meses: assinatura.teste_meses,
        primeiro_mes_pago: assinatura.primeiro_mes_pago,
        teste_ate: assinatura.teste_ate,
        vencimento: assinatura.vencimento,
        tolerancia_ate: assinatura.tolerancia_ate,
        situacao: assinatura.situacao,
        bloqueada: assinatura.bloqueada,
        bloqueio_manual: assinatura.bloqueio_manual,
        pagamento_mes: assinatura.pagamento
          ? { status: assinatura.pagamento.status, valor: assinatura.pagamento.valor, competencia }
          : { status: 'teste', valor: 0, competencia },
        pagamento_id: assinatura.pagamento?.id ?? null,
      });
    }
    res.json(lista);
  }),
);

/* ---------- Cadastro de empresa (com o usuário master dela) ---------- */
router.post(
  '/empresas',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome_exibicao: z.string().trim().min(2, 'Informe o nome da empresa'),
        tipo: z.enum(['agendamento', 'turmas', 'loja', 'comercio']).optional(),
        slug: z.string().trim().optional(),
        plano: z.enum(['basico', 'intermediario', 'completo']),
        whatsapp_telefone: z.string().trim().nullable().optional(),
        teste_meses: z.number().int().min(0).max(12).default(1),
        extras: z.object({ produtos: z.boolean().optional(), turmas: z.boolean().optional() }).optional(),
        master: z.object({
          nome_usuario: z.string().trim().min(2, 'Informe o usuário do master'),
          email: z.string().email('E-mail do master inválido'),
          senha: z.string().min(6, 'Senha do master com pelo menos 6 caracteres'),
        }),
      })
      .parse(req.body);
    const { empresa, master, slug } = await criarEmpresaComMaster(body);
    res.status(201).json({ empresa, master, links: body.tipo === 'comercio' ? { cliente: `/produtos/${slug}`, admin: `/v2/${slug}` } : body.tipo === 'loja' ? { cliente: `/produtos/${slug}`, admin: `/admin/${slug}` } : { cliente: `/${slug}`, admin: `/admin/${slug}` } });
  }),
);

router.delete(
  '/empresas/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const { data: empresa } = await db().from('empresas').select('id, slug, nome_exibicao').eq('id', id).maybeSingle();
    if (!empresa) { res.status(404).json({ erro: 'Empresa não encontrada.' }); return; }
    const { error } = await db().from('empresas').delete().eq('id', id);
    if (error) throw error;
    res.json({ ok: true, excluida: empresa.slug });
  }),
);

router.put(
  '/empresas/:id/whatsapp',
  asyncHandler(async (req, res) => {
    const body = z.object({ whatsapp_telefone: z.string().trim().max(20) }).parse(req.body ?? {});
    const digitos = body.whatsapp_telefone.replace(/\D/g, '');
    const normalizado = digitos ? (digitos.startsWith('55') ? digitos : `55${digitos}`) : null;
    const { data, error } = await db()
      .from('empresas')
      .update({ whatsapp_telefone: normalizado })
      .eq('id', String(req.params.id))
      .select('id, slug, whatsapp_telefone')
      .maybeSingle();
    if (error) throw error;
    if (!data) { res.status(404).json({ erro: 'Empresa não encontrada.' }); return; }
    res.json({ ok: true, whatsapp_telefone: (data as { whatsapp_telefone: string | null }).whatsapp_telefone });
  }),
);

router.put(
  '/empresas/:id/extras',
  asyncHandler(async (req, res) => {
    const body = z.object({ produtos: z.boolean().optional(), mensalidades: z.boolean().optional(), turmas: z.boolean().optional() }).parse(req.body ?? {});
    const id = String(req.params.id);
    const { data: empresa } = await db().from('empresas').select('id, extras').eq('id', id).maybeSingle();
    if (!empresa) { res.status(404).json({ erro: 'Empresa não encontrada.' }); return; }
    const extras = { ...((empresa as { extras?: Record<string, boolean> }).extras ?? {}), ...body };
    const { error } = await db().from('empresas').update({ extras }).eq('id', id);
    if (error) throw error;
    res.json({ ok: true, extras });
  }),
);

router.put(
  '/empresas/:id/plano',
  asyncHandler(async (req, res) => {
    const body = z.object({ plano: z.enum(['basico', 'intermediario', 'completo']) }).parse(req.body);
    const { data, error } = await db()
      .from('empresas')
      .update({ plano: body.plano })
      .eq('id', String(req.params.id))
      .select('id, slug, nome_exibicao, plano')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Empresa não encontrada');
    res.json({ ...data, plano_nome: planoDe(data.plano).nome, plano_preco: planoDe(data.plano).precoMensal });
  }),
);

/* Atendente IA: liga/desliga o adicional por empresa. */
router.get(
  '/whatsapp/falhas-24h',
  asyncHandler(async (_req, res) => {
    const desde = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
    const { data } = await db()
      .from('whatsapp_mensagens')
      .select('status')
      .in('status', ['falhou', 'aguardando_janela'])
      .gte('criado_em', desde);
    const linhas = data ?? [];
    res.json({
      total: linhas.length,
      falhou: linhas.filter((l) => l.status === 'falhou').length,
      aguardando_janela: linhas.filter((l) => l.status === 'aguardando_janela').length,
    });
  }),
);

/* Empresas que atendem no número da plataforma (WhatsApp do Christopher).
 * Desativar aqui tira a empresa do fluxo do número compartilhado sem
 * apagar nada: a conexão volta a atender ao reativar. */
async function idNumeroPlataforma(): Promise<string | null> {
  const { data } = await db().from('whatsapp_conexoes').select('meta_phone_number_id');
  const vendas = process.env.VENDAS_META_PHONE_NUMBER_ID ?? '';
  const contagem = new Map<string, number>();
  for (const c of data ?? []) {
    const id = String(c.meta_phone_number_id ?? '');
    if (!id || id === vendas) continue;
    contagem.set(id, (contagem.get(id) ?? 0) + 1);
  }
  let melhor: string | null = null;
  let maior = 0;
  for (const [id, n] of contagem) if (n > maior) { maior = n; melhor = id; }
  return melhor;
}

router.get(
  '/numero-plataforma',
  asyncHandler(async (_req, res) => {
    const phoneId = await idNumeroPlataforma();
    if (!phoneId) { res.json({ phone_number_id: null, empresas: [] }); return; }
    const { data: conexoes, error } = await db().from('whatsapp_conexoes').select('empresa_id, status, meta_phone_number_id');
    if (error) throw error;
    const { data: empresas } = await db().from('empresas').select('id, slug, nome_exibicao, tipo, demo, atendente_ia_ativo').order('criado_em', { ascending: true });
    const conexaoPorEmpresa = new Map((conexoes ?? []).map((c) => [String(c.empresa_id), c]));
    res.json({
      phone_number_id: phoneId,
      empresas: (empresas ?? []).map((e) => {
        const c = conexaoPorEmpresa.get(String(e.id));
        const noNumero = Boolean(c && String(c.meta_phone_number_id ?? '') === phoneId);
        return { ...e, no_numero: noNumero, atende_no_numero: noNumero && String(c?.status ?? '') !== 'desconectado' };
      }),
    });
  }),
);

router.put(
  '/numero-plataforma/:empresaId',
  asyncHandler(async (req, res) => {
    const body = z.object({ ativo: z.boolean() }).parse(req.body);
    const phoneId = await idNumeroPlataforma();
    if (!phoneId) throw notFound('Número da plataforma não encontrado');
    const { error } = await db().from('whatsapp_conexoes').upsert(
      { empresa_id: String(req.params.empresaId), meta_phone_number_id: phoneId, status: body.ativo ? 'conectado' : 'desconectado', atualizado_em: new Date().toISOString() },
      { onConflict: 'empresa_id' },
    );
    if (error) throw error;
    res.json({ ok: true, ativo: body.ativo });
  }),
);

router.get(
  '/numero-plataforma/conversas',
  asyncHandler(async (_req, res) => {
    const phoneId = await idNumeroPlataforma();
    if (!phoneId) { res.json({ conversas: [] }); return; }
    const { data, error } = await db()
      .from('whatsapp_conversas_compartilhadas')
      .select('telefone_cliente, estado, empresa_escolhida_id, ultima_mensagem_cliente_em, ultima_pergunta_em, atualizado_em')
      .eq('phone_number_id', phoneId)
      .order('atualizado_em', { ascending: false })
      .limit(20);
    if (error) throw error;
    res.json({ conversas: data ?? [] });
  }),
);

router.put(
  '/numero-plataforma/conversas/:telefone/reativar',
  asyncHandler(async (req, res) => {
    const phoneId = await idNumeroPlataforma();
    if (!phoneId) throw notFound('Número da plataforma não encontrado');
    const { error } = await db()
      .from('whatsapp_conversas_compartilhadas')
      .update({ estado: 'aguardando_empresa', empresa_escolhida_id: null, atualizado_em: new Date().toISOString() })
      .eq('phone_number_id', phoneId)
      .eq('telefone_cliente', String(req.params.telefone));
    if (error) throw error;
    res.json({ ok: true });
  }),
);

router.put(
  '/empresas/:id/atendente-ia',
  asyncHandler(async (req, res) => {
    const body = z.object({ ativo: z.boolean() }).parse(req.body);
    const { data, error } = await db().from('empresas').update({ atendente_ia_ativo: body.ativo }).eq('id', String(req.params.id)).select('id, atendente_ia_ativo').maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Empresa não encontrada');
    res.json(data);
  }),
);

/* Custo de IA por empresa no mês (teto de R$ 30 por salão). */
router.get(
  '/ia-uso',
  asyncHandler(async (req, res) => {
    const mes = String(req.query.mes ?? new Date(Date.now() - 3 * 60 * 60_000).toISOString().slice(0, 7));
    const { data, error } = await db()
      .from('ia_uso')
      .select('empresa_id, mes, mensagens, custo_estimado, empresas(nome_exibicao)')
      .eq('mes', mes)
      .order('custo_estimado', { ascending: false });
    if (error) throw error;
    res.json(data ?? []);
  }),
);

/* Ajustar a cortesia: soma (ou tira) meses do período de teste. */
router.put(
  '/empresas/:id/cortesia',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        meses_adicionais: z.number().int().min(-12).max(12).optional(),
        primeiro_mes_pago: z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM').optional(),
      })
      .refine((b) => b.meses_adicionais !== undefined || b.primeiro_mes_pago !== undefined, 'Informe meses_adicionais ou primeiro_mes_pago')
      .parse(req.body);
    const { data: empresa, error } = await db().from('empresas').select('*').eq('id', String(req.params.id)).maybeSingle();
    if (error) throw error;
    if (!empresa) throw notFound('Empresa não encontrada');
    const emp = empresa as Empresa;
    let novoPrimeiroMes: string;
    let novoTesteMeses: number;
    if (body.primeiro_mes_pago) {
      novoPrimeiroMes = body.primeiro_mes_pago;
      const mesCadastro = competenciaDe(new Date(emp.criado_em)).slice(0, 7);
      const [anoNovo, mesNovo] = novoPrimeiroMes.split('-').map(Number);
      const [anoCad, mesCad] = mesCadastro.split('-').map(Number);
      novoTesteMeses = Math.max(0, (anoNovo - anoCad) * 12 + (mesNovo - mesCad));
    } else {
      novoTesteMeses = Math.max(0, (emp.teste_meses ?? 0) + (body.meses_adicionais ?? 0));
      novoPrimeiroMes = primeiroMesPagoCalculado(emp.criado_em, novoTesteMeses);
    }
    const { data, error: updateError } = await db()
      .from('empresas')
      .update({ teste_meses: novoTesteMeses, primeiro_mes_pago: novoPrimeiroMes })
      .eq('id', emp.id)
      .select('*')
      .single();
    if (updateError) throw updateError;
    const assinatura = await situacaoAssinatura(data as Empresa);
    res.json({
      id: emp.id,
      teste_meses: assinatura.teste_meses,
      primeiro_mes_pago: assinatura.primeiro_mes_pago,
      teste_ate: assinatura.teste_ate,
      situacao: assinatura.situacao,
      bloqueada: assinatura.bloqueada,
      vencimento: assinatura.vencimento,
    });
  }),
);

/* ---------- Relatório de WhatsApp (fechamento e repasse) ---------- */
// A plataforma paga a Meta centralizado; cada empresa reembolsa
// o uso junto com a mensalidade seguinte, sem margem. Este
// relatório mostra, por empresa, o custo do mês e o total a
// receber (plano + repasse). margem_mensalidades = soma dos
// planos (o WhatsApp é só repasse: entra e sai pelo mesmo valor).
router.get(
  '/relatorio-whatsapp',
  asyncHandler(async (req, res) => {
    const mes = String(req.query.mes ?? competenciaDe().slice(0, 7));
    if (!/^\d{4}-\d{2}$/.test(mes)) throw badRequest('Informe mes=YYYY-MM');
    const { data: empresas, error } = await db()
      .from('empresas')
      .select('id, slug, nome_exibicao, plano')
      .order('nome_exibicao');
    if (error) throw error;
    const linhas = [];
    let custoMetaTotal = 0;
    let totalAReceber = 0;
    let margemMensalidades = 0;
    for (const empresa of empresas ?? []) {
      const fechamento = await fecharUsoWhatsapp(empresa.id, mes);
      const valorPlano = planoDe(empresa.plano).precoMensal;
      const custoWhatsapp = Math.round(fechamento.custo_total * 100) / 100;
      const totalEmpresa = Math.round((valorPlano + custoWhatsapp) * 100) / 100;
      custoMetaTotal += custoWhatsapp;
      totalAReceber += totalEmpresa;
      margemMensalidades += valorPlano;
      linhas.push({
        empresa: { id: empresa.id, slug: empresa.slug, nome_exibicao: empresa.nome_exibicao },
        plano: empresa.plano,
        plano_nome: planoDe(empresa.plano).nome,
        servico_total: fechamento.servico_total,
        servico_gratis: fechamento.servico_gratis,
        servico_pagas: fechamento.servico_pagas,
        utilidade_total: fechamento.utilidade_total,
        total_pagas: fechamento.total_pagas,
        custo_whatsapp: custoWhatsapp,
        valor_plano: valorPlano,
        total_a_receber: totalEmpresa,
      });
    }
    res.json({
      mes,
      empresas: linhas,
      totais: {
        custo_meta_total: Math.round(custoMetaTotal * 100) / 100,
        total_a_receber: Math.round(totalAReceber * 100) / 100,
        margem_mensalidades: Math.round(margemMensalidades * 100) / 100,
      },
    });
  }),
);

/* ---------- Pagamentos da assinatura ---------- */
router.get(
  '/pagamentos',
  asyncHandler(async (req, res) => {
    let query = db()
      .from('pagamentos_assinatura')
      .select('*, empresas(slug, nome_exibicao, plano)')
      .order('criado_em', { ascending: false })
      .limit(200);
    if (typeof req.query.status === 'string' && req.query.status) {
      query = query.eq('status', req.query.status);
    }
    const { data, error } = await query;
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.get(
  '/pagamentos/:id/comprovante',
  asyncHandler(async (req, res) => {
    const { data: pagamento, error } = await db()
      .from('pagamentos_assinatura')
      .select('id, comprovante_path')
      .eq('id', String(req.params.id))
      .maybeSingle();
    if (error) throw error;
    if (!pagamento) throw notFound('Pagamento não encontrado');
    if (!pagamento.comprovante_path) throw notFound('Este pagamento ainda não tem comprovante');
    const { data, error: sError } = await db().storage.from('comprovantes').createSignedUrl(pagamento.comprovante_path, 300);
    if (sError || !data?.signedUrl) throw unavailable('Não foi possível gerar o link do comprovante');
    res.json({ url: data.signedUrl, expira_em_segundos: 300 });
  }),
);


/* Registro direto do número da Lia na Cloud API (modo sistema, sem app). */
async function graphNumeroLia(path: string, body?: Record<string, unknown>) {
  const { env } = await import('../config/env');
  const phoneId = process.env.VENDAS_META_PHONE_NUMBER_ID ?? '';
  if (!phoneId || !env.whatsappMetaAccessToken) throw badRequest('Número da Lia ou token não configurado');
  const r = await fetch(`https://graph.facebook.com/${env.whatsappGraphVersion}/${phoneId}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.whatsappMetaAccessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: r.status, corpo: (await r.text()).slice(0, 600) };
}

router.post(
  '/vendas/numero/codigo',
  asyncHandler(async (_req, res) => {
    const r = await graphNumeroLia('request_code', { code_method: 'SMS', language: 'pt_BR' });
    res.json(r);
  }),
);

router.post(
  '/vendas/numero/verificar',
  asyncHandler(async (req, res) => {
    const body = z.object({ code: z.string().trim().min(4) }).parse(req.body);
    const r = await graphNumeroLia('verify_code', { code: body.code });
    res.json(r);
  }),
);

router.post(
  '/vendas/numero/registrar',
  asyncHandler(async (_req, res) => {
    let pin = '';
    try {
      const { data: cfg } = await db().from('plataforma_config').select('lia_pin').eq('id', 1).maybeSingle();
      pin = (cfg as { lia_pin?: string } | null)?.lia_pin ?? '';
    } catch { /* coluna ainda não existe (script 61) */ }
    if (!pin) {
      pin = String(Math.floor(100000 + Math.random() * 900000));
      try { await db().from('plataforma_config').update({ lia_pin: pin }).eq('id', 1); } catch { /* segue sem persistir */ }
    }
    const r = await graphNumeroLia('register', { messaging_product: 'whatsapp', pin });
    if (r.status === 200) {
      const { configurarWabaLia } = await import('../services/vendasService');
      await configurarWabaLia();
    }
    res.json(r);
  }),
);

/* Teste da IA de reserva da Lia: simula uma pergunta de lead. */
router.post(
  '/vendas/testar-ia',
  asyncHandler(async (req, res) => {
    const body = z.object({ mensagem: z.string().trim().min(1).max(1000) }).parse(req.body);
    const { responderComIA } = await import('../services/salesBot');
    const conversa = {
      estado: 'duvidas',
      etapaQualificacao: 'concluida',
      empresaLead: null,
      segmento: 'salão de beleza',
      comoAgendaHoje: 'whatsapp',
      sistemaAtual: null,
      profissionais: 2,
      dor: 'faltas',
      viuApresentacao: true,
      followUpsEnviados: 0,
      naoEntendeuSeguidas: 0,
      optOut: false,
      motivoHandoff: null,
    } as never;
    const resposta = await responderComIA(conversa, body.mensagem);
    res.json({ resposta, escalaria: resposta === null });
  }),
);

router.get(
  '/vendas/diag',
  asyncHandler(async (_req, res) => {
    const { env } = await import('../config/env');
    const wabaId = process.env.LIA_WABA_ID ?? '';
    const diag: Record<string, unknown> = {
      sales_bot_enabled: process.env.SALES_BOT_ENABLED === 'true',
      vendas_phone_number_id: process.env.VENDAS_META_PHONE_NUMBER_ID ?? null,
      lia_waba_id: wabaId || null,
      token_configurado: Boolean(env.whatsappMetaAccessToken),
    };
    if (wabaId && env.whatsappMetaAccessToken) {
      const headers = { Authorization: `Bearer ${env.whatsappMetaAccessToken}` };
      const base = `https://graph.facebook.com/${env.whatsappGraphVersion}/${wabaId}`;
      try {
        const sub = await fetch(`${base}/subscribed_apps?fields=whatsapp_business_api_data,override_callback_uri`, { headers });
        diag.subscribed_apps = { status: sub.status, corpo: (await sub.text()).slice(0, 500) };
      } catch (err) {
        diag.subscribed_apps = { erro: String(err) };
      }
      try {
        const phoneId = process.env.VENDAS_META_PHONE_NUMBER_ID ?? '';
        const num = await fetch(
          `https://graph.facebook.com/${env.whatsappGraphVersion}/${phoneId}?fields=status,code_verification_status,is_on_biz_app,quality_rating,display_phone_number,verified_name,platform_type`,
          { headers },
        );
        diag.numero = { status: num.status, corpo: (await num.text()).slice(0, 500) };
      } catch (err) {
        diag.numero = { erro: String(err) };
      }
      try {
        const waba = await fetch(`${base}?fields=id,name,account_review_status,business_verification_status,ownership_type`, { headers });
        diag.waba = { status: waba.status, corpo: (await waba.text()).slice(0, 500) };
      } catch (err) {
        diag.waba = { erro: String(err) };
      }
      try {
        const tpl = await fetch(`${base}/message_templates?fields=name,status&limit=50`, { headers });
        const corpo = (await tpl.json()) as { data?: Array<{ name: string; status: string }> };
        diag.templates = (corpo.data ?? []).map((t) => `${t.name}: ${t.status}`);
      } catch (err) {
        diag.templates = { erro: String(err) };
      }
    }
    const { data: conversas } = await db()
      .from('vendas_conversas')
      .select('telefone, ultima_mensagem_em, followup_em')
      .order('ultima_mensagem_em', { ascending: false })
      .limit(5);
    diag.ultimas_conversas = conversas ?? [];
    res.json(diag);
  }),
);

router.post(
  '/vendas/conversas/:telefone/resetar',
  asyncHandler(async (req, res) => {
    const telefone = String(req.params.telefone ?? '').replace(/\D/g, '');
    if (!telefone) { res.status(400).json({ erro: 'Telefone inválido.' }); return; }
    const variantes = [...new Set([telefone, telefone.startsWith('55') ? telefone.slice(2) : `55${telefone}`])];
    await db().from('vendas_conversas').delete().in('telefone', variantes);
    res.json({ ok: true });
  }),
);

router.get(
  '/dominios',
  asyncHandler(async (_req, res) => {
    const { data, error } = await db()
      .from('empresas')
      .select('id, slug, nome_exibicao, whatsapp_telefone, dominio, dominio_tipo, dominio_vencimento, dominio_pendente, dominio_contratado_em, criado_em')
      .not('dominio', 'is', null)
      .order('dominio_vencimento', { ascending: true, nullsFirst: true });
    if (error) throw error;
    const hoje = new Date(Date.now() - 3 * 60 * 60_000).toISOString().slice(0, 10);
    const lista = (data ?? []).map((e) => {
      const vencimento = e.dominio_vencimento as string | null;
      const diasRestantes = vencimento ? Math.round((Date.parse(`${vencimento}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / 86_400_000) : null;
      return {
        empresa_id: e.id,
        slug: e.slug,
        empresa: e.nome_exibicao,
        whatsapp: e.whatsapp_telefone,
        dominio: e.dominio,
        tipo: e.dominio_tipo,
        contratado_em: e.dominio_contratado_em ?? e.criado_em,
        vencimento,
        dias_restantes: diasRestantes,
        pago: e.dominio_tipo !== 'plinweb' ? null : !e.dominio_pendente && Boolean(vencimento),
        pendente: Boolean(e.dominio_pendente),
      };
    });
    res.json({ dominios: lista });
  }),
);

router.post(
  '/dominios/:empresaId/pix',
  asyncHandler(async (req, res) => {
    const { data: empresa } = await db().from('empresas').select('id, slug, nome_exibicao, dominio, dominio_tipo').eq('id', String(req.params.empresaId)).maybeSingle();
    if (!empresa || empresa.dominio_tipo !== 'plinweb') throw notFound('Domínio não encontrado');
    const { buscarConfigPlataforma } = await import('../services/pagamentoService');
    const { gerarPixComValor } = await import('../services/pixService');
    const { DOMINIO_PRECO_ANUAL } = await import('../config/planos');
    const config = await buscarConfigPlataforma();
    if (!config.pix_chave) throw badRequest('Cadastre a chave Pix da plataforma na Configuração.');
    const pix = await gerarPixComValor({
      chave: config.pix_chave,
      nomeRecebedor: config.pix_nome_recebedor || config.nome_recebedor || 'AGENDIFY',
      cidade: config.pix_cidade || 'BRASIL',
      valor: DOMINIO_PRECO_ANUAL,
      txid: `DOM${String(empresa.id).replace(/-/g, '').slice(0, 12)}`,
    });
    res.json({ valor: DOMINIO_PRECO_ANUAL, copia_cola: pix.copia_cola, qr_code_url: pix.qr_code_url, dominio: empresa.dominio, empresa: empresa.nome_exibicao });
  }),
);

router.post(
  '/dominios/:empresaId/enviar-whatsapp',
  asyncHandler(async (req, res) => {
    const { data: empresa } = await db().from('empresas').select('*').eq('id', String(req.params.empresaId)).maybeSingle();
    if (!empresa || empresa.dominio_tipo !== 'plinweb') throw notFound('Domínio não encontrado');
    const { enviarWhatsappDominio } = await import('../services/dominioService');
    const { buscarConfigPlataforma } = await import('../services/pagamentoService');
    const { gerarPixComValor } = await import('../services/pixService');
    const { DOMINIO_PRECO_ANUAL } = await import('../config/planos');
    const config = await buscarConfigPlataforma();
    let copiaCola = '';
    if (config.pix_chave) {
      const pix = await gerarPixComValor({
        chave: config.pix_chave,
        nomeRecebedor: config.pix_nome_recebedor || config.nome_recebedor || 'AGENDIFY',
        cidade: config.pix_cidade || 'BRASIL',
        valor: DOMINIO_PRECO_ANUAL,
        txid: `DOM${String(empresa.id).replace(/-/g, '').slice(0, 12)}`,
      });
      copiaCola = pix.copia_cola;
    }
    const venc = empresa.dominio_vencimento ? String(empresa.dominio_vencimento).split('-').reverse().join('/') : null;
    const texto = empresa.dominio_pendente
      ? `Olá! Seu domínio *${empresa.dominio}* está reservado 🎉\n\nPara registrar por 1 ano (R$ 40,00), pague pelo Pix abaixo ou na aba Pagamento do seu painel: https://pw.tec.br/admin/${empresa.slug}${copiaCola ? `\n\nPix copia e cola:\n${copiaCola}` : ''}\n\nAssim que o pagamento for confirmado, registramos o domínio no seu nome. 💛`
      : `Olá! Seu domínio *${empresa.dominio}* vence em ${venc} ⏰\n\nPara renovar por mais 1 ano (R$ 40,00) e não perder o endereço do seu site, pague pelo Pix abaixo ou na aba Pagamento do seu painel: https://pw.tec.br/admin/${empresa.slug}${copiaCola ? `\n\nPix copia e cola:\n${copiaCola}` : ''}\n\nAssim que o pagamento for confirmado, renovamos para você. 💛`;
    const enviado = await enviarWhatsappDominio(empresa as never, texto);
    if (!enviado) throw badRequest('Não consegui enviar o WhatsApp agora (número da plataforma não configurado ou empresa sem WhatsApp válido). Use o QR Code para cobrar manualmente.');
    res.json({ ok: true });
  }),
);

router.post(
  '/dominios/:empresaId/renovar',
  asyncHandler(async (req, res) => {
    const { data: empresa } = await db().from('empresas').select('id, dominio, dominio_tipo').eq('id', String(req.params.empresaId)).maybeSingle();
    if (!empresa || empresa.dominio_tipo !== 'plinweb') throw notFound('Domínio não encontrado');
    const { registrarPagamentoDominio } = await import('../services/dominioService');
    await registrarPagamentoDominio(empresa.id);
    res.json({ ok: true });
  }),
);

router.post(
  '/pagamentos/:id/confirmar',
  asyncHandler(async (req, res) => {
    const { data: pagamento, error } = await db()
      .from('pagamentos_assinatura')
      .select('*')
      .eq('id', String(req.params.id))
      .maybeSingle();
    if (error) throw error;
    if (!pagamento) throw notFound('Pagamento não encontrado');
    const { data, error: uError } = await db()
      .from('pagamentos_assinatura')
      .update({
        status: 'confirmado',
        confirmado_em: new Date().toISOString(),
        confirmado_por: req.plataforma!.sub,
        observacao: null,
      })
      .eq('id', pagamento.id)
      .select('*')
      .single();
    if (uError) throw uError;
    await criarNotificacao(
      pagamento.empresa_id,
      'pagamento_confirmado',
      'Pagamento confirmado',
      'Recebemos o pagamento da sua mensalidade. Obrigado!',
    );
    if (Number(pagamento.valor_dominio ?? 0) > 0) {
      const { registrarPagamentoDominio } = await import('../services/dominioService');
      await registrarPagamentoDominio(pagamento.empresa_id).catch(() => undefined);
    }
    await sincronizarComissoesEmpresa(pagamento.empresa_id).catch(() => undefined);
    res.json(data);
  }),
);

router.post(
  '/pagamentos/:id/recusar',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        observacao: z.string().trim().min(1, 'Informe o motivo da recusa'),
        bloquear: z.boolean().optional(),
      })
      .parse(req.body);
    const { data: pagamento, error } = await db()
      .from('pagamentos_assinatura')
      .select('*')
      .eq('id', String(req.params.id))
      .maybeSingle();
    if (error) throw error;
    if (!pagamento) throw notFound('Pagamento não encontrado');
    const { data, error: uError } = await db()
      .from('pagamentos_assinatura')
      .update({
        status: 'recusado',
        confirmado_em: new Date().toISOString(),
        confirmado_por: req.plataforma!.sub,
        observacao: body.observacao,
      })
      .eq('id', pagamento.id)
      .select('*')
      .single();
    if (uError) throw uError;
    if (body.bloquear) {
      const { error: bError } = await db().from('empresas').update({ bloqueio_manual: true }).eq('id', pagamento.empresa_id);
      if (bError) throw bError;
    }
    await criarNotificacao(
      pagamento.empresa_id,
      'pagamento_recusado',
      'Pagamento não confirmado',
      body.bloquear
        ? `Não conseguimos confirmar seu pagamento: ${body.observacao}. Seu serviço foi pausado; fale com o suporte para regularizar.`
        : `Não conseguimos confirmar seu pagamento: ${body.observacao}. Envie um novo comprovante na aba Pagamento.`,
    );
    res.json(data);
  }),
);

/* Bloquear/desbloquear o serviço de uma empresa na hora. */
router.put(
  '/empresas/:id/bloqueio',
  asyncHandler(async (req, res) => {
    const body = z.object({ bloqueado: z.boolean() }).parse(req.body);
    const { data, error } = await db()
      .from('empresas')
      .update({ bloqueio_manual: body.bloqueado })
      .eq('id', String(req.params.id))
      .select('id, slug, nome_exibicao, bloqueio_manual')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Empresa não encontrada');
    await criarNotificacao(
      data.id,
      body.bloqueado ? 'servico_bloqueado' : 'servico_desbloqueado',
      body.bloqueado ? 'Serviço pausado' : 'Serviço liberado',
      body.bloqueado
        ? 'Seu serviço foi pausado pela plataforma. Fale com o suporte para regularizar.'
        : 'Seu serviço foi liberado. Bom trabalho!',
    );
    res.json(data);
  }),
);

/* ---------- Representantes (vendedores comissionados) ---------- */

router.get(
  '/representantes',
  asyncHandler(async (_req, res) => {
    res.json(await listarRepresentantes());
  }),
);

router.post(
  '/representantes',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome: z.string().trim().min(2, 'Informe o nome do representante'),
        codigo: z.string().trim().min(3, 'Código: mínimo 3 caracteres'),
        whatsapp: z.string().trim().optional().nullable(),
        pix_chave: z.string().trim().optional().nullable(),
        senha: z.string().min(6, 'Senha: mínimo 6 caracteres'),
      })
      .parse(req.body);
    const rep = await criarRepresentante(body);
    res.status(201).json(rep);
  }),
);

router.get(
  '/representantes/:id',
  asyncHandler(async (req, res) => {
    res.json(await detalheRepresentante(String(req.params.id)));
  }),
);

router.put(
  '/representantes/:id',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome: z.string().trim().min(2).optional(),
        whatsapp: z.string().trim().optional().nullable(),
        pix_chave: z.string().trim().optional().nullable(),
        ativo: z.boolean().optional(),
        senha: z.string().min(6).optional(),
      })
      .parse(req.body);
    res.json(await atualizarRepresentante(String(req.params.id), body));
  }),
);

router.delete(
  '/representantes/:id',
  asyncHandler(async (req, res) => {
    await excluirRepresentante(String(req.params.id));
    res.json({ ok: true });
  }),
);

router.post(
  '/representantes/:id/comissoes/pagar',
  asyncHandler(async (req, res) => {
    const body = z.object({ competencia: z.string().optional() }).parse(req.body ?? {});
    const total = await marcarComissoesPagas(String(req.params.id), body.competencia);
    res.json({ ok: true, comissoes_pagas: total });
  }),
);

export default router;

router.put(
  '/empresas/:id/site',
  asyncHandler(async (req, res) => {
    const body = z.object({ ativo: z.boolean().optional(), cobrar_no_teste: z.boolean().optional() }).parse(req.body);
    const atualizacao: Record<string, unknown> = {};
    if (body.ativo !== undefined) atualizacao.site_adicional_ativo = body.ativo;
    if (body.cobrar_no_teste !== undefined) atualizacao.site_cobrar_no_teste = body.cobrar_no_teste;
    // Ligar o site ou passar a cobrar no teste marca o início:
    // a primeira cobrança cai no primeiro dia 10 a partir daqui.
    if (body.ativo === true || body.cobrar_no_teste === true) atualizacao.site_ativado_em = new Date().toISOString();
    const { data, error } = await db()
      .from('empresas')
      .update(atualizacao)
      .eq('id', String(req.params.id))
      .select('id, slug, site_adicional_ativo, site_cobrar_no_teste')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Empresa não encontrada');
    res.json(data);
  }),
);


/* ---------- Tutoriais em vídeo ---------- */
const uploadVideo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Envie um vídeo MP4, WEBM ou MOV'));
  },
});

/* ---------- Editor de conversas dos bots ---------- */
router.get(
  '/fluxos',
  asyncHandler(async (_req, res) => {
    const { listarFluxos } = await import('../services/fluxoService');
    res.json(await listarFluxos());
  }),
);

router.put(
  '/fluxos/:chave',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome: z.string().trim().min(2).max(120),
        instrucoes_ia: z.string().trim().max(3000).nullable().optional(),
        passos: z
          .array(
            z.object({
              id: z.string().trim().min(1).max(40),
              nome: z.string().trim().min(1).max(80),
              texto: z.string().max(3000),
              tipo: z.enum(['normal', 'pergunta_qtd', 'foto']).optional(),
              botoes: z.array(z.object({ titulo: z.string().trim().min(1).max(24), destino: z.string().trim().min(1).max(40) })).max(6),
            }),
          )
          .max(40),
      })
      .parse(req.body);
    const { salvarFluxo } = await import('../services/fluxoService');
    const ok = await salvarFluxo({ chave: String(req.params.chave), nome: body.nome, passos: body.passos, instrucoes_ia: body.instrucoes_ia ?? null });
    if (!ok) { res.status(400).json({ erro: 'Não foi possível salvar. O script 74 (bot_fluxos) já foi rodado no Supabase?' }); return; }
    res.json({ ok: true });
  }),
);

/* ---------- Fila do Dovakin (casos da Lia aguardando revisão) ---------- */
router.get(
  '/fila',
  asyncHandler(async (req, res) => {
    const { listarCasosFila } = await import('../services/filaService');
    res.json(await listarCasosFila(typeof req.query.status === 'string' ? req.query.status : 'pendente'));
  }),
);

router.get(
  '/visitas',
  asyncHandler(async (_req, res) => {
    const { listarVisitas } = await import('../services/filaService');
    res.json(await listarVisitas());
  }),
);

router.get(
  '/pedidos',
  asyncHandler(async (_req, res) => {
    const { listarPedidos } = await import('../services/filaService');
    res.json(await listarPedidos());
  }),
);

router.post(
  '/pedidos/:id/status',
  asyncHandler(async (req, res) => {
    const corpo = z.object({ status: z.enum(['pedido_pronto', 'pedido_entregue', 'pedido_cancelado']) }).parse(req.body);
    const { atualizarStatusPedido } = await import('../services/filaService');
    const ok = await atualizarStatusPedido(String(req.params.id), corpo.status);
    if (!ok) { res.status(404).json({ erro: 'Pedido não encontrado.' }); return; }
    res.json({ ok: true });
  }),
);

router.post(
  '/pedidos/:id/qr',
  asyncHandler(async (req, res) => {
    const { gerarQrPedido } = await import('../services/filaService');
    const qr = await gerarQrPedido(String(req.params.id));
    if (!qr) { res.status(400).json({ erro: 'Não consegui gerar o QR (chave Pix configurada no Master?).' }); return; }
    res.json(qr);
  }),
);

router.post(
  '/pedidos/:id/enviar-qr',
  asyncHandler(async (req, res) => {
    const { enviarQrPedido } = await import('../services/filaService');
    const ok = await enviarQrPedido(String(req.params.id));
    if (!ok) { res.status(400).json({ erro: 'Não consegui enviar o QR.' }); return; }
    res.json({ ok: true });
  }),
);

router.post(
  '/visitas/:id/confirmar',
  asyncHandler(async (req, res) => {
    const { confirmarVisita } = await import('../services/filaService');
    const ok = await confirmarVisita(String(req.params.id));
    if (!ok) { res.status(404).json({ erro: 'Visita não encontrada.' }); return; }
    res.json({ ok: true });
  }),
);

router.post(
  '/visitas/:id/pedir-outro-dia',
  asyncHandler(async (req, res) => {
    const { pedirOutroDiaVisita } = await import('../services/filaService');
    const ok = await pedirOutroDiaVisita(String(req.params.id));
    if (!ok) { res.status(404).json({ erro: 'Visita não encontrada.' }); return; }
    res.json({ ok: true });
  }),
);

router.post(
  '/visitas/:id/propor',
  asyncHandler(async (req, res) => {
    const corpo = z.object({ data_hora: z.string().min(10) }).parse(req.body);
    const { proporVisita } = await import('../services/filaService');
    const ok = await proporVisita(String(req.params.id), new Date(corpo.data_hora).toISOString());
    if (!ok) { res.status(404).json({ erro: 'Visita não encontrada.' }); return; }
    res.json({ ok: true });
  }),
);

router.post(
  '/visitas/:id/concluir',
  asyncHandler(async (req, res) => {
    const corpo = z.object({ status: z.enum(['visita_concluida', 'visita_cancelada']) }).parse(req.body);
    const { concluirVisita } = await import('../services/filaService');
    const ok = await concluirVisita(String(req.params.id), corpo.status);
    if (!ok) { res.status(404).json({ erro: 'Visita não encontrada.' }); return; }
    res.json({ ok: true });
  }),
);

router.post(
  '/fila/:id/responder',
  asyncHandler(async (req, res) => {
    const body = z.object({ texto: z.string().trim().min(1).max(4000) }).parse(req.body);
    const { responderCasoFila } = await import('../services/filaService');
    const ok = await responderCasoFila(String(req.params.id), body.texto);
    if (!ok) { res.status(400).json({ erro: 'Não foi possível responder (número da Lia conectado?)' }); return; }
    res.json({ ok: true });
  }),
);

router.post(
  '/fila/:id/escalar',
  asyncHandler(async (req, res) => {
    const body = z.object({ motivo: z.string().trim().max(500).optional() }).parse(req.body ?? {});
    const { escalarCasoFila } = await import('../services/filaService');
    const ok = await escalarCasoFila(String(req.params.id), body.motivo ?? undefined);
    if (!ok) { res.status(404).json({ erro: 'Caso não encontrado' }); return; }
    res.json({ ok: true });
  }),
);

/* ---------- Casos de suporte (dúvidas que viram tutorial) ---------- */
router.get(
  '/suporte-casos',
  asyncHandler(async (_req, res) => {
    const { data, error } = await db()
      .from('suporte_casos')
      .select('id, aba, topico, duvida, resposta_ia, status, resposta, criado_em, empresas(nome_exibicao, slug)')
      .order('criado_em', { ascending: false })
      .limit(100);
    if (error) throw error;
    res.json(data ?? []);
  }),
);

const contatoLiaSchema = z.object({
  nome: z.string().trim().min(2).max(160),
  telefone: z.string().trim().min(8).max(20),
  tipo: z.string().trim().min(2).max(80),
  roteiro: z.enum(['v1', 'v2', 'v3', 'livrinho']).default('v1'),
  cidade: z.string().trim().max(80).optional().nullable(),
  endereco: z.string().trim().max(200).optional().nullable(),
  situacao: z.enum(['aguardando_sim', 'conversando', 'virou_cliente', 'nao_quer', 'pausado']).default('aguardando_sim'),
  observacoes: z.string().trim().max(500).optional().nullable(),
});

function telefoneChaveLia(bruto: string): string {
  const d = bruto.replace(/\D/g, '');
  const nacional = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d;
  return nacional.length === 11 && nacional[2] === '9' ? nacional.slice(0, 2) + nacional.slice(3) : nacional;
}

router.get(
  '/lia-contatos',
  asyncHandler(async (_req, res) => {
    const { data, error } = await db()
      .from('lia_contatos')
      .select('*')
      .order('nome', { ascending: true })
      .limit(1000);
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/lia-contatos',
  asyncHandler(async (req, res) => {
    const body = contatoLiaSchema.parse(req.body);
    const { data, error } = await db()
      .from('lia_contatos')
      .insert({ ...body, telefone: telefoneChaveLia(body.telefone), cidade: body.cidade ?? null, endereco: body.endereco ?? null, observacoes: body.observacoes ?? null })
      .select('*')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.put(
  '/lia-contatos/:id',
  asyncHandler(async (req, res) => {
    const body = contatoLiaSchema.partial().parse(req.body);
    const { data, error } = await db()
      .from('lia_contatos')
      .update({ ...body, ...(body.telefone ? { telefone: telefoneChaveLia(body.telefone) } : {}), atualizado_em: new Date().toISOString() })
      .eq('id', String(req.params.id))
      .select('*')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Contato não encontrado');
    res.json(data);
  }),
);

router.delete(
  '/lia-contatos/:id',
  asyncHandler(async (req, res) => {
    const { error } = await db().from('lia_contatos').delete().eq('id', String(req.params.id));
    if (error) throw error;
    res.json({ ok: true });
  }),
);

router.put(
  '/suporte-casos/:id',
  asyncHandler(async (req, res) => {
    const body = z.object({ status: z.enum(['aberto', 'resolvido', 'video_criado']), resposta: z.string().trim().max(2000).optional() }).parse(req.body);
    const { data, error } = await db()
      .from('suporte_casos')
      .update({ status: body.status, resposta: body.resposta ?? null, resolvido_em: body.status === 'aberto' ? null : new Date().toISOString() })
      .eq('id', String(req.params.id))
      .select('*')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Caso não encontrado');
    res.json(data);
  }),
);

router.get(
  '/tutoriais',
  authPlataforma,
  asyncHandler(async (_req, res) => {
    const { data, error } = await db().from('tutoriais').select('chave, titulo, descricao, video_url, ordem, atualizado_em').order('ordem');
    if (error) throw unavailable('Rode o script 23-tutoriais.sql no Supabase para ativar os tutoriais.');
    const { data: videos } = await db().from('tutoriais_videos').select('chave, topico, video_url, atualizado_em');
    res.json({ tutoriais: data ?? [], videos: videos ?? [] });
  }),
);

router.post(
  '/tutoriais/:chave/video',
  authPlataforma,
  (req, res, next) => {
    uploadVideo.single('arquivo')(req, res, (err: unknown) => {
      if (err) {
        const msg = err instanceof Error ? err.message : 'Arquivo inválido';
        next(badRequest(msg.includes('File too large') ? 'Vídeo maior que 100MB' : msg));
        return;
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Envie o vídeo no campo "arquivo"');
    const chave = String(req.params.chave ?? '');
    const { data: tutorial } = await db().from('tutoriais').select('chave').eq('chave', chave).maybeSingle();
    if (!tutorial) throw notFound('Tutorial não encontrado. Rode o script 23-tutoriais.sql no Supabase.');
    const url = await uploadVideoPublico(req.file, chave);
    const topico = String((req.body as Record<string, unknown>)?.topico ?? 'principal');
    const { error } = await db().from('tutoriais_videos').upsert({ chave, topico, video_url: url, atualizado_em: new Date().toISOString() }, { onConflict: 'chave,topico' });
    if (error) throw error;
    res.status(201).json({ url });
  }),
);

router.delete(
  '/tutoriais/:chave/video',
  authPlataforma,
  asyncHandler(async (req, res) => {
    const chave = String(req.params.chave ?? '');
    const topico = String(req.query.topico ?? 'principal');
    const { error } = await db().from('tutoriais_videos').delete().eq('chave', chave).eq('topico', topico);
    if (error) throw error;
    res.json({ ok: true });
  }),
);
