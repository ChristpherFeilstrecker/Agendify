import { Router } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { z } from 'zod';
import { buscarEmpresaPorSlug, db, siteAdicionalAtivo, siteInfo } from '../services/empresaService';
import { ABAS_PADRAO_PROFISSIONAL, ABAS_PROFISSIONAL, assinarToken, authAdmin, requireAba, requireAlgumaAba, requireFinanceiro, requireMaster } from '../middleware/authAdmin';
import { asyncHandler } from '../middleware/errorHandler';
import { badRequest, forbidden, notFound, unauthorized, unavailable } from '../utils/errors';
import { adicionarMinutos, instanteDeDataHora, normalizarWhatsapp, somenteDigitos, telefoneCanonicoMeta, telefoneValido } from '../utils/phoneDates';
import { buscarConexao, custoWhatsappPeriodo, enviarTextoServicoMetaCloud, enfileirarMensagensAgendamento, processarFilaEmpresa, usoWhatsappMes } from '../services/whatsappService';
import { garantirSemColisao } from '../services/disponibilidadeService';
import { planoDe } from '../config/planos';
import { buscarConfigPlataforma, competenciaDe, limiteAbsorcaoWhatsappTeste, listarMesesAssinatura , somarMesesStr } from '../services/pagamentoService';
import { situacaoAssinatura } from '../services/assinaturaService';
import { consumirTokenRedefinicao, criarTokenRedefinicao, linkRedefinicao, validarTokenRedefinicao } from '../services/senhaService';
import { enviarLinkRedefinicao } from '../services/emailService';
import { uploadImagemPublica } from '../services/storageService';
import { gerarPixComValor } from '../services/pixService';

const router = Router();
const MSG_DEMO = 'Empresa de demonstração pública: esse item fica fixo para todo mundo conseguir testar. Pode mexer no resto à vontade!';
function exigirNaoDemo(empresa: { demo?: boolean }): void {
  if (empresa.demo) throw forbidden(MSG_DEMO);
}

const slugDe = (req: { params: Record<string, unknown> }) => String(req.params.slug);

/* ---------- Login ---------- */
router.post(
  '/:slug/login',
  asyncHandler(async (req, res) => {
    const body = z.object({ nome_usuario: z.string().trim().min(1), senha: z.string().min(1), permanente: z.boolean().optional() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    // Aceita nome de usuário OU e-mail como login.
    const loginDigitado = body.nome_usuario.trim();
    const filtroLogin = `nome_usuario.ilike.${loginDigitado.replace(/[,()%_]/g, '')},email.ilike.${loginDigitado.replace(/[,()%_]/g, '')}`;
    let consulta = await db()
      .from('usuarios_admin')
      .select('id, nome_usuario, email, senha_hash, papel, pode_ver_outros_profissionais, pode_ver_financeiro, profissional_id, abas_permitidas')
      .eq('empresa_id', empresa.id)
      .or(filtroLogin);
    if (consulta.error && ['42703', 'PGRST204'].includes((consulta.error as { code?: string }).code ?? '')) {
      // Script 26 ainda não rodado: mantém o vínculo, usa as abas padrão.
      consulta = await db()
        .from('usuarios_admin')
        .select('id, nome_usuario, email, senha_hash, papel, pode_ver_outros_profissionais, pode_ver_financeiro, profissional_id')
        .eq('empresa_id', empresa.id)
        .or(filtroLogin) as typeof consulta;
      if (consulta.error && ['42703', 'PGRST204'].includes((consulta.error as { code?: string }).code ?? '')) {
        consulta = await db()
          .from('usuarios_admin')
          .select('id, nome_usuario, email, senha_hash, papel, pode_ver_outros_profissionais, pode_ver_financeiro')
          .eq('empresa_id', empresa.id)
          .or(filtroLogin) as typeof consulta;
      }
    }
    const { data: candidatos, error } = consulta;
    if (error) throw error;
    let usuario = null;
    for (const candidato of candidatos ?? []) {
      if (await bcrypt.compare(body.senha, candidato.senha_hash)) { usuario = candidato; break; }
    }
    if (!usuario) throw unauthorized('Usuário ou senha inválidos');
    const abasBrutas = (usuario as { abas_permitidas?: string[] | null }).abas_permitidas;
    const abasBase = usuario.papel === 'master'
      ? [...ABAS_PROFISSIONAL, 'profissionais', 'pagamento']
      : (Array.isArray(abasBrutas) && abasBrutas.length > 0
        ? abasBrutas.filter((a) => (ABAS_PROFISSIONAL as readonly string[]).includes(a))
        : [...ABAS_PADRAO_PROFISSIONAL, ...(usuario.pode_ver_financeiro ? ['financeiro'] : [])]);
    // Financeiro só existe nos planos Intermediário e Completo.
    const abas = planoDe(empresa.plano).financeiro ? abasBase : abasBase.filter((a) => a !== 'financeiro');
    const profissionalId = (usuario as { profissional_id?: string | null }).profissional_id ?? null;
    const token = assinarToken({
      sub: usuario.id,
      empresa_id: empresa.id,
      papel: usuario.papel,
      nome_usuario: usuario.nome_usuario,
      pode_ver_outros_profissionais: usuario.pode_ver_outros_profissionais,
      pode_ver_financeiro: abas.includes('financeiro'),
      profissional_id: profissionalId,
      abas,
    }, body.permanente === true);
    const assinatura = await situacaoAssinatura(empresa);
    res.json({
      token,
      usuario: {
        id: usuario.id,
        nome_usuario: usuario.nome_usuario,
        email: usuario.email,
        papel: usuario.papel,
        pode_ver_outros_profissionais: usuario.pode_ver_outros_profissionais,
        pode_ver_financeiro: abas.includes('financeiro'),
        profissional_id: profissionalId,
        abas,
      },
      empresa: { id: empresa.id, slug: empresa.slug, nome_exibicao: empresa.nome_exibicao, plano: empresa.plano },
      assinatura: {
        situacao: assinatura.situacao,
        bloqueada: assinatura.bloqueada,
        bloqueio_manual: assinatura.bloqueio_manual,
        vencimento: assinatura.vencimento,
        tolerancia_ate: assinatura.tolerancia_ate,
        teste_ate: assinatura.teste_ate,
        primeiro_mes_pago: assinatura.primeiro_mes_pago,
      },
    });
  }),
);

/* ---------- Esqueci minha senha (admin da empresa) ---------- */
// Resposta sempre genérica: não revela se o e-mail existe.
router.post(
  '/:slug/esqueci-senha',
  asyncHandler(async (req, res) => {
    const body = z.object({ email: z.string().email('Informe um e-mail válido') }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if ((empresa as { demo?: boolean }).demo) {
      res.json({ ok: true, mensagem: 'Se este e-mail estiver cadastrado, você recebe um link para redefinir a senha.' });
      return;
    }
    const { data: usuario } = await db()
      .from('usuarios_admin')
      .select('id, email')
      .eq('empresa_id', empresa.id)
      .eq('email', body.email)
      .maybeSingle();
    if (usuario) {
      try {
        const token = await criarTokenRedefinicao({ usuarioAdminId: usuario.id });
        await enviarLinkRedefinicao(
          usuario.email,
          linkRedefinicao(token, { tipo: 'empresa', slug: empresa.slug }),
          `do admin da empresa ${empresa.nome_exibicao}`,
        );
      } catch (e) {
        console.error('[esqueci-senha empresa] falha ao enviar link:', e);
      }
    }
    res.json({ ok: true, mensagem: 'Se este e-mail estiver cadastrado, você recebe um link para redefinir a senha.' });
  }),
);

router.post(
  '/:slug/redefinir-senha',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ token: z.string().min(1), nova_senha: z.string().min(6, 'Nova senha com pelo menos 6 caracteres') })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirNaoDemo(empresa);
    const registro = await validarTokenRedefinicao(body.token);
    if (!registro.usuario_admin_id) throw badRequest('Link de redefinição inválido');
    const senha_hash = await bcrypt.hash(body.nova_senha, 10);
    const { data: atualizado, error } = await db()
      .from('usuarios_admin')
      .update({ senha_hash })
      .eq('id', registro.usuario_admin_id)
      .eq('empresa_id', empresa.id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!atualizado) throw badRequest('Link de redefinição inválido');
    await consumirTokenRedefinicao(registro.id);
    res.json({ ok: true });
  }),
);

router.use('/:slug', authAdmin);

/* ---------- Trocar a própria senha ---------- */
router.put(
  '/:slug/minha-senha',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        senha_atual: z.string().min(1, 'Informe a senha atual'),
        nova_senha: z.string().min(6, 'Nova senha com pelo menos 6 caracteres').optional(),
        nome_usuario: z.string().trim().min(2, 'Nome de usuário com pelo menos 2 caracteres').optional(),
        email: z.string().email('E-mail inválido').optional(),
      })
      .parse(req.body);
    exigirNaoDemo(await buscarEmpresaPorSlug(slugDe(req)));
    const { data: usuario, error } = await db()
      .from('usuarios_admin')
      .select('id, senha_hash')
      .eq('id', req.admin!.sub)
      .eq('empresa_id', req.admin!.empresa_id)
      .maybeSingle();
    if (error) throw error;
    if (!usuario) throw unauthorized('Sessão inválida, entre de novo');
    const ok = await bcrypt.compare(body.senha_atual, usuario.senha_hash);
    if (!ok) throw unauthorized('Senha atual incorreta');
    if (body.email) {
      const { data: outro } = await db()
        .from('usuarios_admin')
        .select('id')
        .eq('empresa_id', req.admin!.empresa_id)
        .ilike('email', body.email)
        .neq('id', usuario.id)
        .maybeSingle();
      if (outro) throw badRequest('Este e-mail já está em uso por outro login desta empresa');
    }
    const senha_hash = body.nova_senha ? await bcrypt.hash(body.nova_senha, 10) : usuario.senha_hash;
    const { data: atualizado, error: updateError } = await db()
      .from('usuarios_admin')
      .update({
        senha_hash,
        ...(body.nome_usuario ? { nome_usuario: body.nome_usuario } : {}),
        ...(body.email ? { email: body.email } : {}),
      })
      .eq('id', usuario.id)
      .select('id, nome_usuario, email')
      .single();
    if (updateError) throw updateError;
    res.json({ ok: true, usuario: atualizado });
  }),
);

/* ---------- Profissionais ---------- */
const profissionalSchema = z.object({
  nome: z.string().trim().min(1),
  foto_url: z.string().nullable().optional(),
  especialidade: z.string().nullable().optional(),
  descricao: z.string().trim().max(500).nullable().optional(),
  ativo: z.boolean().optional(),
});

/** Remove a descrição se a coluna ainda não existir (script 18). */
function semDescricaoSeColunaFaltar<T extends Record<string, unknown>>(dados: T, erro: { code?: string } | null): T | null {
  if (!erro) return null;
  if (erro.code === '42703' || erro.code === 'PGRST204') {
    const { descricao: _desc, ...resto } = dados;
    return resto as T;
  }
  return null;
}

router.get(
  '/:slug/profissionais',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    let q = db().from('profissionais').select('*').eq('empresa_id', empresa.id).order('nome');
    // Profissional restrito enxerga apenas o próprio cadastro.
    if (req.admin?.papel !== 'master' && !req.admin?.pode_ver_outros_profissionais) {
      q = req.admin?.profissional_id ? q.eq('id', req.admin.profissional_id) : q.eq('id', '00000000-0000-0000-0000-000000000000');
    }
    const { data, error } = await q;
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/profissionais',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = profissionalSchema
      .extend({
        login: z
          .object({
            nome_usuario: z.string().trim().min(1),
            email: z.string().email(),
            senha: z.string().min(6, 'Senha com pelo menos 6 caracteres'),
            pode_ver_outros_profissionais: z.boolean().optional().default(false),
            pode_ver_financeiro: z.boolean().optional().default(false),
            abas_permitidas: z.array(z.string()).optional(),
          })
          .nullable()
          .optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (body.login) exigirNaoDemo(empresa);
    const { login, ...dadosProf } = body;
    let insercao = await db().from('profissionais').insert({ ...dadosProf, empresa_id: empresa.id }).select('*').single();
    const semDesc = semDescricaoSeColunaFaltar({ ...dadosProf, empresa_id: empresa.id }, insercao.error);
    if (semDesc) insercao = await db().from('profissionais').insert(semDesc).select('*').single();
    const { data, error } = insercao;
    if (error) throw error;
    let usuario = null;
    if (login) {
      try {
        usuario = await criarUsuarioProfissional(empresa.id, data.id, login);
      } catch (e) {
        // Sem o login a profissional ficaria incompleta: desfaz.
        await db().from('profissionais').delete().eq('id', data.id);
        throw e;
      }
    }
    res.status(201).json({ ...data, usuario });
  }),
);

/** Cria o login de uma profissional, ligado a ela (script 17). */
async function criarUsuarioProfissional(
  empresaId: string,
  profissionalId: string | null,
  login: { nome_usuario: string; email: string; senha: string; pode_ver_outros_profissionais: boolean; pode_ver_financeiro: boolean; abas_permitidas?: string[] },
) {
  const senha_hash = await bcrypt.hash(login.senha, 10);
  const abas = (login.abas_permitidas ?? [...ABAS_PADRAO_PROFISSIONAL, ...(login.pode_ver_financeiro ? ['financeiro'] : [])])
    .filter((a) => (ABAS_PROFISSIONAL as readonly string[]).includes(a));
  const base = {
    empresa_id: empresaId,
    nome_usuario: login.nome_usuario,
    email: login.email,
    senha_hash,
    papel: 'profissional',
    pode_ver_outros_profissionais: login.pode_ver_outros_profissionais,
    pode_ver_financeiro: abas.includes('financeiro'),
  };
  const selectCols = 'id, nome_usuario, email, papel, pode_ver_outros_profissionais, pode_ver_financeiro, criado_em';
  const payload: Record<string, unknown> = { ...base, abas_permitidas: abas, ...(profissionalId ? { profissional_id: profissionalId } : {}) };
  let { data, error } = await db()
    .from('usuarios_admin')
    .insert(payload as never)
    .select(selectCols)
    .single();
  if (error && ['42703', 'PGRST204'].includes((error as { code?: string }).code ?? '')) {
    // Script 26 ainda não rodado: cria com o vínculo, sem as abas.
    const semAbas: Record<string, unknown> = { ...base, ...(profissionalId ? { profissional_id: profissionalId } : {}) };
    ({ data, error } = await db().from('usuarios_admin').insert(semAbas as never).select(selectCols).single());
    if (error && ['42703', 'PGRST204'].includes((error as { code?: string }).code ?? '')) {
      // Script 17 também não rodado: cria sem o vínculo.
      ({ data, error } = await db().from('usuarios_admin').insert(base).select(selectCols).single());
    }
  }
  if (error) throw error;
  return { ...data, abas_permitidas: abas };
}

router.put(
  '/:slug/profissionais/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = profissionalSchema.partial().parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    let atualizacao = await db().from('profissionais').update(body).eq('id', String(req.params.id)).eq('empresa_id', empresa.id).select('*').maybeSingle();
    const semDesc = semDescricaoSeColunaFaltar({ ...body }, atualizacao.error);
    if (semDesc) atualizacao = await db().from('profissionais').update(semDesc).eq('id', String(req.params.id)).eq('empresa_id', empresa.id).select('*').maybeSingle();
    const { data, error } = atualizacao;
    if (error) throw error;
    if (!data) throw notFound('Profissional não encontrado');
    res.json(data);
  }),
);

router.delete(
  '/:slug/profissionais/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db().from('profissionais').delete().eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    if (error) throw error;
    res.status(204).send();
  }),
);

/* ---------- Usuários profissionais (login) ---------- */
router.get(
  '/:slug/usuarios-profissionais',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const primeira = await db()
      .from('usuarios_admin')
      .select('id, nome_usuario, email, papel, pode_ver_outros_profissionais, pode_ver_financeiro, criado_em, profissional_id, abas_permitidas')
      .eq('empresa_id', empresa.id)
      .order('nome_usuario');
    if (!primeira.error) {
      res.json(primeira.data ?? []);
      return;
    }
    if ((primeira.error as { code?: string }).code !== '42703') throw primeira.error;
    const { data, error } = await db()
      .from('usuarios_admin')
      .select('id, nome_usuario, email, papel, pode_ver_outros_profissionais, pode_ver_financeiro, criado_em')
      .eq('empresa_id', empresa.id)
      .order('nome_usuario');
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/usuarios-profissionais',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome_usuario: z.string().trim().min(1),
        email: z.string().email(),
        senha: z.string().min(6, 'Senha com pelo menos 6 caracteres'),
        pode_ver_outros_profissionais: z.boolean().optional().default(false),
        pode_ver_financeiro: z.boolean().optional().default(false),
        abas_permitidas: z.array(z.string()).optional(),
        profissional_id: z.string().uuid().nullable().optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirNaoDemo(empresa);
    const data = await criarUsuarioProfissional(empresa.id, body.profissional_id ?? null, body);
    res.status(201).json(data);
  }),
);

/* Ajustar as permissões do login de uma profissional. */
router.put(
  '/:slug/usuarios-profissionais/:id/permissoes',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        pode_ver_outros_profissionais: z.boolean(),
        pode_ver_financeiro: z.boolean().optional(),
        abas_permitidas: z.array(z.string()).optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const abas = (body.abas_permitidas ?? [...ABAS_PADRAO_PROFISSIONAL, ...(body.pode_ver_financeiro ? ['financeiro'] : [])])
      .filter((a) => (ABAS_PROFISSIONAL as readonly string[]).includes(a));
    const atualizacao: Record<string, unknown> = {
      pode_ver_outros_profissionais: body.pode_ver_outros_profissionais,
      pode_ver_financeiro: abas.includes('financeiro'),
      abas_permitidas: abas,
    };
    let { data, error } = await db()
      .from('usuarios_admin')
      .update(atualizacao as never)
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .eq('papel', 'profissional')
      .select('id, nome_usuario, email, papel, pode_ver_outros_profissionais, pode_ver_financeiro, criado_em')
      .maybeSingle();
    if (error && ['42703', 'PGRST204'].includes((error as { code?: string }).code ?? '')) {
      // Script 26 ainda não rodado: salva só as permissões antigas.
      const { abas_permitidas: _a, ...semAbas } = atualizacao;
      ({ data, error } = await db()
        .from('usuarios_admin')
        .update(semAbas as never)
        .eq('id', String(req.params.id))
        .eq('empresa_id', empresa.id)
        .eq('papel', 'profissional')
        .select('id, nome_usuario, email, papel, pode_ver_outros_profissionais, pode_ver_financeiro, criado_em')
        .maybeSingle());
    }
    if (error) throw error;
    if (!data) throw notFound('Usuário não encontrado');
    res.json({ ...data, abas_permitidas: abas });
  }),
);

/* O master exclui o login de uma profissional (ex.: saiu da empresa). */
router.delete(
  '/:slug/usuarios-profissionais/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirNaoDemo(empresa);
    const { error } = await db()
      .from('usuarios_admin')
      .delete()
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .eq('papel', 'profissional');
    if (error) throw error;
    res.status(204).send();
  }),
);

/* O master redefine a senha de uma profissional que perdeu o acesso. */
router.put(
  '/:slug/usuarios-profissionais/:id/senha',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z.object({ nova_senha: z.string().min(6, 'Senha com pelo menos 6 caracteres') }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirNaoDemo(empresa);
    const senha_hash = await bcrypt.hash(body.nova_senha, 10);
    const { data, error } = await db()
      .from('usuarios_admin')
      .update({ senha_hash })
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .eq('papel', 'profissional')
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Usuário não encontrado');
    res.json({ ok: true });
  }),
);

/* ---------- Serviços ---------- */
const servicoSchema = z.object({
  nome: z.string().trim().min(1),
  descricao: z.string().nullable().optional(),
  foto_url: z.string().nullable().optional(),
  preco: z.number().min(0),
  duracao_minutos: z.number().int().positive(),
  vagas: z.number().int().min(1).max(50).optional(),
  aula_regular: z.boolean().optional(),
  ativo: z.boolean().optional(),
  profissional_ids: z.array(z.string().uuid()).optional(),
  profissionais: z
    .array(
      z.object({
        profissional_id: z.string().uuid(),
        preco: z.number().min(0).nullable().optional(),
        duracao_minutos: z.number().int().positive().nullable().optional(),
      }),
    )
    .optional(),
  produtos: z.array(z.object({ produto_id: z.string().uuid(), quantidade: z.number().positive() })).optional(),
});

async function sincronizarVinculos(servicoId: string, body: z.infer<typeof servicoSchema>, planoEmpresa: string): Promise<void> {
  const supabase = db();
  if (body.profissionais) {
    await supabase.from('profissional_servicos').delete().eq('servico_id', servicoId);
    if (body.profissionais.length > 0) {
      const { error } = await supabase.from('profissional_servicos').insert(
        body.profissionais.map((p) => ({
          profissional_id: p.profissional_id,
          servico_id: servicoId,
          preco: p.preco ?? null,
          duracao_minutos: p.duracao_minutos ?? null,
        })),
      );
      if (error) throw error;
    }
  } else if (body.profissional_ids) {
    await supabase.from('profissional_servicos').delete().eq('servico_id', servicoId);
    if (body.profissional_ids.length > 0) {
      const { error } = await supabase
        .from('profissional_servicos')
        .insert(body.profissional_ids.map((profissional_id) => ({ profissional_id, servico_id: servicoId })));
      if (error) throw error;
    }
  }
  // Produtos/custos só existem com o financeiro (Intermediário e Completo).
  if (body.produtos && planoDe(planoEmpresa).financeiro) {
    await supabase.from('servico_produtos').delete().eq('servico_id', servicoId);
    if (body.produtos.length > 0) {
      const { error } = await supabase
        .from('servico_produtos')
        .insert(body.produtos.map((p) => ({ servico_id: servicoId, produto_id: p.produto_id, quantidade: p.quantidade })));
      if (error) throw error;
    }
  }
}

router.get(
  '/:slug/servicos',
  requireAlgumaAba('servicos', 'agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db()
      .from('servicos')
      .select('*, profissional_servicos(profissional_id, preco, duracao_minutos), servico_produtos(produto_id, quantidade)')
      .eq('empresa_id', empresa.id)
      .order('nome');
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/servicos',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = servicoSchema.parse(req.body);
    const { profissional_ids: _p, profissionais: _pf, produtos: _pr, ...campos } = body;
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db().from('servicos').insert({ ...campos, empresa_id: empresa.id }).select('*').single();
    if (error) throw error;
    await sincronizarVinculos(data.id, body, empresa.plano);
    res.status(201).json(data);
  }),
);

router.put(
  '/:slug/servicos/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = servicoSchema.partial().parse(req.body);
    const { profissional_ids: _p, profissionais: _pf, produtos: _pr, ...campos } = body;
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db().from('servicos').update(campos).eq('id', String(req.params.id)).eq('empresa_id', empresa.id).select('*').maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Serviço não encontrado');
    await sincronizarVinculos(data.id, body as z.infer<typeof servicoSchema>, empresa.plano);
    res.json(data);
  }),
);

router.delete(
  '/:slug/servicos/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db().from('servicos').delete().eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    if (error) throw error;
    res.status(204).send();
  }),
);

/* ---------- Horários de trabalho ---------- */
const horarioSchema = z.object({
  profissional_id: z.string().uuid(),
  dia_semana: z.number().int().min(0).max(6),
  hora_inicio: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  hora_fim: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
});

router.get(
  '/:slug/horarios',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data: profissionais, error: pError } = await db().from('profissionais').select('id').eq('empresa_id', empresa.id);
    if (pError) throw pError;
    const ids = (profissionais ?? []).map((p) => p.id);
    if (ids.length === 0) return void res.json([]);
    let query = db().from('horarios_trabalho').select('*').in('profissional_id', ids).order('dia_semana').order('hora_inicio');
    if (typeof req.query.profissional_id === 'string') query = query.eq('profissional_id', req.query.profissional_id);
    const { data, error } = await query;
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/horarios',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = horarioSchema.parse(req.body);
    if (body.hora_fim <= body.hora_inicio) throw badRequest('hora_fim deve ser depois de hora_inicio');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data: profissional } = await db().from('profissionais').select('id').eq('id', body.profissional_id).eq('empresa_id', empresa.id).maybeSingle();
    if (!profissional) throw notFound('Profissional não encontrado');
    const { data, error } = await db().from('horarios_trabalho').insert(body).select('*').single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.put(
  '/:slug/horarios/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = horarioSchema.partial().parse(req.body);
    const { data, error } = await db().from('horarios_trabalho').update(body).eq('id', String(req.params.id)).select('*').maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Horário não encontrado');
    res.json(data);
  }),
);

router.delete(
  '/:slug/horarios/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const { error } = await db().from('horarios_trabalho').delete().eq('id', String(req.params.id));
    if (error) throw error;
    res.status(204).send();
  }),
);

/* ---------- Produtos (custo entra no financeiro: Intermediário e Completo) ---------- */
const produtoSchema = z.object({ nome: z.string().trim().min(1), custo: z.number().min(0), preco_venda: z.number().min(0).nullable().optional(), estoque_qtd: z.number().min(0).nullable().optional(), estoque_minimo: z.number().min(0).optional(), disponivel_venda: z.boolean().optional() });

// Mensalidades faz parte do módulo de turmas (Christopher, 2026-12-11).
function exigirMensalidades(empresa: { plano: string; tipo?: string | null; extras?: { produtos?: boolean; turmas?: boolean } | null }): void {
  if (empresa.tipo === 'turmas') return; // Turmas é o serviço principal.
  if (!planoDe(empresa.plano).financeiro) {
    throw forbidden('Mensalidades fazem parte do serviço de turmas, disponível nos planos Intermediário e Completo. Faça upgrade na aba Pagamento.');
  }
  if (empresa.plano === 'intermediario' && empresa.extras?.turmas !== true) {
    throw forbidden('No Intermediário, mensalidades fazem parte do serviço adicional de turmas. Para usar, troque o adicional na aba Suporte ou suba para o Completo.');
  }
  if (empresa.plano === 'completo' && empresa.extras?.turmas === false) {
    throw forbidden('O serviço de turmas (e suas mensalidades) está desativado. Ative na aba Suporte, em "Adicionar serviço adicional".');
  }
}

function exigirProdutos(empresa: { plano: string; tipo?: string | null; extras?: { produtos?: boolean; turmas?: boolean } | null }): void {
  if (empresa.tipo === 'loja' || empresa.tipo === 'comercio') return; // Produtos é o serviço principal.
  if (!planoDe(empresa.plano).financeiro) {
    throw forbidden('Produtos e custos estão disponíveis nos planos Intermediário e Completo. Faça upgrade na aba Pagamento.');
  }
  // Intermediário: principal + 1 adicional. Com turmas ativo, produtos fica de fora.
  if (empresa.plano === 'intermediario' && empresa.tipo !== 'turmas' && empresa.extras?.turmas === true) {
    throw forbidden('No Intermediário você já tem turmas como serviço adicional. Para usar produtos, troque o adicional na aba Suporte ou suba para o Completo.');
  }
  if (empresa.extras?.produtos === false) {
    throw forbidden('O serviço de produtos está desativado. Ative na aba Suporte, em "Adicionar serviço adicional".');
  }
}

interface AvisoEstoque { produto_id: string; nome: string; necessario: number; disponivel: number }

/** Quantidades efetivas de um atendimento: padrão do serviço,
 * com as edições deste atendimento por cima (script 53). */
async function produtosEfetivosAgendamento(supabase: ReturnType<typeof db>, agendamentoId: string, servicoId: string): Promise<Map<string, number>> {
  const mapa = new Map<string, number>();
  const { data: vinculos } = await supabase.from('servico_produtos').select('produto_id, quantidade').eq('servico_id', servicoId);
  for (const v of vinculos ?? []) mapa.set(v.produto_id, Number(v.quantidade));
  try {
    const { data: editados, error } = await supabase.from('agendamento_produtos').select('produto_id, quantidade').eq('agendamento_id', agendamentoId);
    if (!error) for (const e of editados ?? []) mapa.set(e.produto_id, Number(e.quantidade));
  } catch { /* tabela ainda não criada: usa o padrão */ }
  return mapa;
}

async function listarProdutosAgendamento(supabase: ReturnType<typeof db>, agendamentoId: string, servicoId: string) {
  const { data: vinculos } = await supabase.from('servico_produtos').select('produto_id, quantidade').eq('servico_id', servicoId);
  const padrao = new Map<string, number>((vinculos ?? []).map((v) => [v.produto_id, Number(v.quantidade)]));
  const efetivos = await produtosEfetivosAgendamento(supabase, agendamentoId, servicoId);
  const ids = [...efetivos.keys()];
  if (ids.length === 0) return [];
  const { data: produtos } = await supabase.from('produtos').select('id, nome, custo, estoque_qtd').in('id', ids);
  return (produtos ?? []).map((p) => ({
    produto_id: p.id,
    nome: p.nome,
    custo: Number(p.custo ?? 0),
    estoque_qtd: p.estoque_qtd === null || p.estoque_qtd === undefined ? null : Number(p.estoque_qtd),
    quantidade_padrao: padrao.get(p.id) ?? 0,
    quantidade: efetivos.get(p.id) ?? 0,
  }));
}

/** sinal -1 baixa, +1 devolve. Devolve avisos quando falta estoque. */
async function movimentarEstoque(supabase: ReturnType<typeof db>, itens: Map<string, number>, sinal: 1 | -1): Promise<AvisoEstoque[]> {
  const avisos: AvisoEstoque[] = [];
  for (const [produtoId, quantidade] of itens) {
    if (quantidade === 0) continue;
    const { data: prod } = await supabase.from('produtos').select('nome, estoque_qtd').eq('id', produtoId).maybeSingle();
    if (!prod || prod.estoque_qtd === null || prod.estoque_qtd === undefined) continue;
    const atual = Number(prod.estoque_qtd);
    const baixa = sinal === -1 ? quantidade : -quantidade;
    if (baixa > atual) avisos.push({ produto_id: produtoId, nome: prod.nome, necessario: baixa, disponivel: atual });
    await supabase.from('produtos').update({ estoque_qtd: Math.max(0, atual - baixa) }).eq('id', produtoId);
  }
  return avisos;
}

router.get(
  '/:slug/produtos',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db().from('produtos').select('*').eq('empresa_id', empresa.id).order('nome');
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/produtos',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = produtoSchema.parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    if (empresa.tipo !== 'loja' && !planoDe(empresa.plano).estoqueProdutos) { delete body.estoque_qtd; delete body.estoque_minimo; }
    const { data, error } = await db().from('produtos').insert({ ...body, empresa_id: empresa.id }).select('*').single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.put(
  '/:slug/produtos/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = produtoSchema.partial().parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    if (empresa.tipo !== 'loja' && !planoDe(empresa.plano).estoqueProdutos) { delete body.estoque_qtd; delete body.estoque_minimo; }
    const { data, error } = await db().from('produtos').update(body).eq('id', String(req.params.id)).eq('empresa_id', empresa.id).select('*').maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Produto não encontrado');
    res.json(data);
  }),
);

router.delete(
  '/:slug/produtos/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const { error } = await db().from('produtos').delete().eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    if (error) throw error;
    res.status(204).send();
  }),
);

/* ---------- Venda de produtos pelo link (reservas) ---------- */
router.get(
  '/:slug/produto-reservas',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const supabase = db();
    const { data: reservas, error } = await supabase
      .from('produto_reservas')
      .select('*, produto_reserva_itens(nome, quantidade, valor_unitario), agendamentos(data_hora_inicio, servicos(nome))')
      .eq('empresa_id', empresa.id)
      .order('criado_em', { ascending: false })
      .limit(100);
    if (error) throw error;
    // Vendas só de produto no balcão (comandas sem agendamento).
    let balcao: unknown[] = [];
    try {
      const { data: comandas } = await supabase
        .from('comandas')
        .select('id, cliente_nome, total, forma_pagamento, fechado_em, comanda_itens(descricao, quantidade, valor_unitario, produto_id)')
        .eq('empresa_id', empresa.id)
        .eq('status', 'fechada')
        .is('agendamento_id', null)
        .order('fechado_em', { ascending: false })
        .limit(50);
      balcao = (comandas ?? []).filter((c) => ((c.comanda_itens as Array<{ produto_id?: string | null }> | null) ?? []).some((i) => i.produto_id));
    } catch { /* sem comandas */ }
    res.json({ reservas: reservas ?? [], balcao });
  }),
);

router.put(
  '/:slug/produto-reservas/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z.object({ status: z.enum(['reservado', 'confirmado', 'pago', 'entregue', 'cancelado']) }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const supabase = db();
    const { data: atual } = await supabase.from('produto_reservas').select('id, status, pago_em, forma_pagamento').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!atual) throw notFound('Reserva não encontrada');
    if (body.status === 'cancelado' && atual.status !== 'cancelado') {
      const { cancelarReservaProduto } = await import('../services/produtoReservasService');
      await cancelarReservaProduto(empresa as never, String(req.params.id));
    }
    // Confirmar a compra (no atendimento): à vista entra no financeiro;
    // no crediário, a entrada entra no financeiro do dia e as parcelas
    // ficam na aba de crediário.
    let novoStatus: string = body.status;
    let pagoEm = atual.pago_em;
    if (body.status === 'confirmado') {
      if (atual.forma_pagamento === 'crediario') {
        novoStatus = 'entregue';
        await supabase.from('produto_parcelas').update({ status: 'pago', pago_em: new Date().toISOString() }).eq('reserva_id', String(req.params.id)).eq('numero', 0).eq('status', 'pendente');
      } else {
        novoStatus = 'pago';
        pagoEm = new Date().toISOString();
      }
    } else if (body.status === 'pago' || body.status === 'entregue') {
      if (!pagoEm && atual.forma_pagamento !== 'crediario') pagoEm = new Date().toISOString();
    }
    const { data, error } = await supabase
      .from('produto_reservas')
      .update({ status: novoStatus, pago_em: body.status === 'reservado' ? null : pagoEm })
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    res.json(data);
  }),
);

router.get(
  '/:slug/produto-parcelas',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const supabase = db();
    const { data: reservas, error } = await supabase
      .from('produto_reservas')
      .select('id, cliente_nome, cliente_telefone, total, status, criado_em, produto_reserva_itens(nome, quantidade), produto_parcelas(id, numero, valor, vencimento, status, pago_em)')
      .eq('empresa_id', empresa.id)
      .eq('forma_pagamento', 'crediario')
      .neq('status', 'cancelado')
      .order('criado_em', { ascending: false })
      .limit(100);
    if (error) throw error;
    res.json({ vendas: reservas ?? [] });
  }),
);

router.put(
  '/:slug/produto-parcelas/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        status: z.enum(['pendente', 'pago']).optional(),
        vencimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const supabase = db();
    const { data: parcela } = await supabase.from('produto_parcelas').select('id, reserva_id, status').eq('id', String(req.params.id)).maybeSingle();
    if (!parcela) throw notFound('Parcela não encontrada');
    const { data: reserva } = await supabase.from('produto_reservas').select('id').eq('id', parcela.reserva_id).eq('empresa_id', empresa.id).maybeSingle();
    if (!reserva) throw notFound('Parcela não encontrada');
    const atualizacao: Record<string, unknown> = {};
    if (body.status) {
      atualizacao.status = body.status;
      atualizacao.pago_em = body.status === 'pago' ? new Date().toISOString() : null;
    }
    if (body.vencimento) {
      atualizacao.vencimento = body.vencimento;
      atualizacao.lembrete_enviado = false;
    }
    const { data, error } = await supabase.from('produto_parcelas').update(atualizacao).eq('id', String(req.params.id)).select('*').maybeSingle();
    if (error) throw error;
    res.json(data);
  }),
);

async function carregarParcelaCrediario(empresaId: string, parcelaId: string) {
  const supabase = db();
  const { data: parcela } = await supabase.from('produto_parcelas').select('id, reserva_id, numero, valor, vencimento, status').eq('id', parcelaId).maybeSingle();
  if (!parcela) throw notFound('Parcela não encontrada');
  const { data: reserva } = await supabase.from('produto_reservas').select('id, cliente_nome, cliente_telefone, status, total').eq('id', parcela.reserva_id).eq('empresa_id', empresaId).maybeSingle();
  if (!reserva) throw notFound('Parcela não encontrada');
  const { data: todas } = await supabase.from('produto_parcelas').select('numero').eq('reserva_id', reserva.id).gt('numero', 0);
  return { parcela, reserva, totalParcelas: (todas ?? []).length };
}

function rotuloParcela(numero: number, totalParcelas: number): string {
  return numero === 0 ? 'a entrada' : `a parcela ${numero}/${totalParcelas}`;
}

async function gerarPixCrediario(empresa: { pix_chave?: string | null; pix_nome_recebedor?: string | null; pix_cidade?: string | null; nome_exibicao: string }, valor: number, txidBase: string) {
  if (!empresa.pix_chave) throw badRequest('Cadastre a chave Pix da empresa na aba Pagamento para gerar o QR Code.');
  return gerarPixComValor({
    chave: empresa.pix_chave,
    nomeRecebedor: empresa.pix_nome_recebedor || empresa.nome_exibicao,
    cidade: empresa.pix_cidade || 'BRASIL',
    valor,
    txid: txidBase.replace(/-/g, '').slice(0, 25),
  });
}

async function enviarPixWhatsappCrediario(empresa: { id: string; nome_exibicao: string; demo?: boolean | null }, telefone: string, texto: string) {
  if (empresa.demo) throw badRequest('Empresa de demonstração não envia WhatsApp. O QR Code e o copia e cola estão na tela para você testar.');
  const conexao = await buscarConexao(empresa.id);
  if (!conexao) throw badRequest('Conecte o WhatsApp da empresa na aba WhatsApp para enviar a cobrança.');
  const destino = telefoneCanonicoMeta(telefone) ?? normalizarWhatsapp(telefone);
  if (!destino) throw badRequest('Telefone da cliente inválido para WhatsApp.');
  await enviarTextoServicoMetaCloud(conexao as never, destino, texto);
}

router.post(
  '/:slug/produto-parcelas/:id/pix',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const { parcela, reserva, totalParcelas } = await carregarParcelaCrediario(empresa.id, String(req.params.id));
    if (parcela.status !== 'pendente') throw badRequest('Esta parcela não está pendente.');
    const pix = await gerarPixCrediario(empresa, Number(parcela.valor), parcela.id);
    res.json({ valor: Number(parcela.valor), copia_cola: pix.copia_cola, qr_code_url: pix.qr_code_url, cliente_nome: reserva.cliente_nome, rotulo: rotuloParcela(parcela.numero, totalParcelas), vencimento: parcela.vencimento });
  }),
);

router.post(
  '/:slug/produto-parcelas/:id/enviar-whatsapp',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const { parcela, reserva, totalParcelas } = await carregarParcelaCrediario(empresa.id, String(req.params.id));
    if (parcela.status !== 'pendente') throw badRequest('Esta parcela não está pendente.');
    const pix = await gerarPixCrediario(empresa, Number(parcela.valor), parcela.id);
    const valor = `R$ ${Number(parcela.valor).toFixed(2).replace('.', ',')}`;
    const venc = String(parcela.vencimento).split('-').reverse().join('/');
    const texto = `Olá, ${reserva.cliente_nome}! Segue o Pix de ${rotuloParcela(parcela.numero, totalParcelas)} do seu produto na ${empresa.nome_exibicao}: ${valor} (vencimento ${venc}).\n\nPague pelo Pix copia e cola:\n${pix.copia_cola}\n\nQualquer dúvida, é só responder por aqui. Obrigada! 💛`;
    await enviarPixWhatsappCrediario(empresa, reserva.cliente_telefone, texto);
    res.json({ ok: true });
  }),
);

router.post(
  '/:slug/produto-reservas/:id/pix-integral',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const supabase = db();
    const { data: reserva } = await supabase.from('produto_reservas').select('id, cliente_nome, cliente_telefone, status').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!reserva) throw notFound('Venda não encontrada');
    const { data: pendentes } = await supabase.from('produto_parcelas').select('id, valor').eq('reserva_id', reserva.id).eq('status', 'pendente');
    const lista = pendentes ?? [];
    if (lista.length === 0) throw badRequest('Não há nada pendente nesta venda.');
    const total = lista.reduce((soma, p) => soma + Number(p.valor), 0);
    const pix = await gerarPixCrediario(empresa, total, reserva.id);
    res.json({ valor: total, copia_cola: pix.copia_cola, qr_code_url: pix.qr_code_url, cliente_nome: reserva.cliente_nome, parcelas_pendentes: lista.length });
  }),
);

router.post(
  '/:slug/produto-reservas/:id/enviar-whatsapp-integral',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const supabase = db();
    const { data: reserva } = await supabase.from('produto_reservas').select('id, cliente_nome, cliente_telefone, status').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!reserva) throw notFound('Venda não encontrada');
    const { data: pendentes } = await supabase.from('produto_parcelas').select('id, valor').eq('reserva_id', reserva.id).eq('status', 'pendente');
    const lista = pendentes ?? [];
    if (lista.length === 0) throw badRequest('Não há nada pendente nesta venda.');
    const total = lista.reduce((soma, p) => soma + Number(p.valor), 0);
    const pix = await gerarPixCrediario(empresa, total, reserva.id);
    const valor = `R$ ${total.toFixed(2).replace('.', ',')}`;
    const texto = `Olá, ${reserva.cliente_nome}! Segue o Pix para quitar o valor que falta do seu produto na ${empresa.nome_exibicao}: ${valor}.\n\nPague pelo Pix copia e cola:\n${pix.copia_cola}\n\nQualquer dúvida, é só responder por aqui. Obrigada! 💛`;
    await enviarPixWhatsappCrediario(empresa, reserva.cliente_telefone, texto);
    res.json({ ok: true });
  }),
);

router.post(
  '/:slug/produto-reservas/:id/pagar-integral',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const supabase = db();
    const { data: reserva } = await supabase.from('produto_reservas').select('id').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!reserva) throw notFound('Venda não encontrada');
    const { data: atualizadas, error } = await supabase
      .from('produto_parcelas')
      .update({ status: 'pago', pago_em: new Date().toISOString() })
      .eq('reserva_id', reserva.id)
      .eq('status', 'pendente')
      .select('id');
    if (error) throw error;
    res.json({ ok: true, parcelas_pagas: (atualizadas ?? []).length });
  }),
);

router.put(
  '/:slug/venda-config',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z.object({ pix: z.boolean(), cartao: z.boolean(), dinheiro: z.boolean(), crediario: z.boolean().optional(), max_parcelas: z.number().int().min(1).max(24).optional(), entrega_ativo: z.boolean().optional(), taxa_entrega: z.number().min(0).optional(), frete_gratis_acima: z.number().min(0).nullable().optional(), vitrine_ativa: z.boolean().optional() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    const base = { venda_pix: body.pix, venda_cartao: body.cartao, venda_dinheiro: body.dinheiro, venda_crediario: body.crediario ?? false, crediario_max_parcelas: body.max_parcelas ?? 3 };
    const comEntrega = { ...base, ...(body.entrega_ativo !== undefined ? { entrega_ativo: body.entrega_ativo } : {}), ...(body.taxa_entrega !== undefined ? { taxa_entrega: body.taxa_entrega } : {}), ...(body.frete_gratis_acima !== undefined ? { frete_gratis_acima: body.frete_gratis_acima } : {}), ...(body.vitrine_ativa !== undefined ? { vitrine_ativa: body.vitrine_ativa } : {}) };
    let { error } = await db().from('empresas').update(comEntrega).eq('id', empresa.id);
    if (error && (error.code === 'PGRST204' || error.code === '42703')) {
      ({ error } = await db().from('empresas').update(base).eq('id', empresa.id));
    }
    if (error) throw badRequest('Não foi possível salvar. A venda de produtos ainda está sendo ativada nesta empresa.');
    res.json({ ok: true });
  }),
);

/* ---------- Agenda ---------- */
function filtroProfissional(req: { admin?: { papel: string; pode_ver_outros_profissionais: boolean; profissional_id?: string | null }; query: Record<string, unknown> }): string | null {
  const profissionalId = typeof req.query.profissional_id === 'string' ? req.query.profissional_id : null;
  const admin = req.admin!;
  if (admin.papel === 'master' || admin.pode_ver_outros_profissionais) return profissionalId;
  // Profissional restrito: sempre e somente os próprios dados.
  if (!admin.profissional_id) throw forbidden('Este login não está vinculado a um profissional. Peça ao responsável para vincular.');
  return admin.profissional_id;
}

/** Profissional só altera agendamentos próprios; master altera todos. */
async function exigirAgendamentoProprio(req: { admin?: { papel: string; profissional_id?: string | null } }, empresaId: string, agendamentoId: string): Promise<void> {
  const admin = req.admin!;
  if (admin.papel === 'master') return;
  const { data } = await db().from('agendamentos').select('profissional_id').eq('id', agendamentoId).eq('empresa_id', empresaId).maybeSingle();
  if (!data) throw notFound('Agendamento não encontrado');
  if (!admin.profissional_id || data.profissional_id !== admin.profissional_id) {
    throw forbidden('Você só pode alterar os seus próprios agendamentos');
  }
}

router.get(
  '/:slug/agenda',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const data = String(req.query.data ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw badRequest('Informe data=YYYY-MM-DD');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const profissionalId = filtroProfissional(req as never);
    // dias=15: grade de 15 dias de um profissional (colunas por dia).
    const dias = Math.min(31, Math.max(1, Number(req.query.dias ?? 1) || 1));
    const inicio = instanteDeDataHora(data, '00:00');
    const fim = adicionarMinutos(inicio, dias * 24 * 60);
    const colunasBase = 'id, cliente_id, servico_id, pacote_cliente_id, data_hora_inicio, data_hora_fim, status, preco_cobrado, comissao_valor, profissional_id, presenca_confirmada, confirmado_em, cancelado_motivo, cancelado_em, pago, sinal_valor, sinal_status, sinal_expira_em, clientes(nome, telefone, observacoes, data_nascimento), profissionais(nome), servicos(nome, duracao_minutos, vagas, aula_regular)';
    const montarQuery = (colunas: string) => {
      let query = db()
        .from('agendamentos')
        .select(colunas)
        .eq('empresa_id', empresa.id)
        .gte('data_hora_inicio', inicio.toISOString())
        .lt('data_hora_inicio', fim.toISOString())
        .order('data_hora_inicio');
      if (profissionalId) query = query.eq('profissional_id', profissionalId);
      return query;
    };
    // retorno_id existe a partir do script 28; sem ele, a agenda segue sem o agrupamento.
    let { data: rows, error } = await montarQuery(`${colunasBase}, retorno_id`);
    if (error && /retorno_id/.test(error.message)) {
      ({ data: rows, error } = await montarQuery(colunasBase));
    }
    if (error) throw error;
    // Saldo de pacote por agendamento (para o botão "Usar pacote").
    const lista = (rows ?? []) as unknown as Array<Record<string, unknown>>;
    // Mensalidade atrasada por cliente (modo academia): cobrança vencida e não paga.
    if (lista.length > 0) {
      try {
        const clienteIds = [...new Set(lista.map((r) => String(r.cliente_id)).filter(Boolean))];
        const hoje = new Date().toISOString().slice(0, 10);
        const { data: cobrancas } = await db()
          .from('cobrancas_mensalidade')
          .select('assinatura_id')
          .eq('empresa_id', empresa.id)
          .lt('vencimento', hoje)
          .eq('status', 'pendente');
        const assinaturaIds = [...new Set((cobrancas ?? []).map((c) => String(c.assinatura_id)))];
        const { data: assinaturas } = assinaturaIds.length
          ? await db().from('assinaturas_mensalidade').select('cliente_id').eq('empresa_id', empresa.id).in('id', assinaturaIds).in('cliente_id', clienteIds)
          : { data: [] as Array<{ cliente_id: string }> };
        const atrasados = new Set((assinaturas ?? []).map((c) => String(c.cliente_id)));
        for (const r of lista) r.mensalidade_atrasada = atrasados.has(String(r.cliente_id));
      } catch { /* sem mensalidades, segue sem o aviso */ }
    }
    if (lista.length > 0 && planoDe(empresa.plano).financeiro) {
      try {
        const clienteIds = [...new Set(lista.map((r) => String(r.cliente_id)).filter(Boolean))];
        const { data: pacotesAtivos } = await db()
          .from('pacotes_clientes')
          .select('cliente_id, sessoes_restantes, expira_em, pacotes!inner(servico_id)')
          .eq('empresa_id', empresa.id)
          .eq('status', 'ativo')
          .gt('sessoes_restantes', 0)
          .in('cliente_id', clienteIds);
        const agoraIso = new Date().toISOString();
        for (const r of lista) {
          const servicoId = (r as { servico_id?: string }).servico_id;
          const achado = (pacotesAtivos ?? []).find(
            (pc) => pc.cliente_id === r.cliente_id && (pc.pacotes as unknown as { servico_id: string }).servico_id === servicoId && (!pc.expira_em || pc.expira_em > agoraIso),
          );
          r.pacote_sessoes = achado ? achado.sessoes_restantes : 0;
        }
      } catch {
        /* script 37 ainda não rodado: agenda segue sem pacotes */
      }
    }
    // Status da confirmação de WhatsApp por agendamento (selo + Reenviar na Agenda).
    if (lista.length > 0) {
      try {
        const agIds = lista.map((r) => String(r.id));
        const { data: msgsConf } = await db()
          .from('whatsapp_mensagens')
          .select('agendamento_id, status, criado_em')
          .eq('empresa_id', empresa.id)
          .eq('tipo', 'confirmacao')
          .in('agendamento_id', agIds)
          .order('criado_em', { ascending: false });
        const porAgendamento = new Map<string, string>();
        for (const m of msgsConf ?? []) {
          const chave = String(m.agendamento_id);
          if (!porAgendamento.has(chave)) porAgendamento.set(chave, String(m.status));
        }
        for (const r of lista) r.whatsapp_confirmacao = porAgendamento.get(String(r.id)) ?? null;
      } catch { /* sem mensagens, agenda segue sem o selo */ }
    }
    res.json(lista);
  }),
);

router.put(
  '/:slug/agenda/:id/presenca',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const agendamentoId = String(req.params.id);
    await exigirAgendamentoProprio(req as never, empresa.id, agendamentoId);
    const confirmada = Boolean((req.body as { confirmada?: boolean })?.confirmada);
    const { data, error } = await db()
      .from('agendamentos')
      .update({ presenca_confirmada: confirmada, confirmado_em: confirmada ? new Date().toISOString() : null })
      .eq('id', agendamentoId)
      .eq('empresa_id', empresa.id)
      .select('id, presenca_confirmada')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Agendamento não encontrado');
    res.json({ ok: true, presenca_confirmada: confirmada });
  }),
);

router.post(
  '/:slug/agenda/:id/reenviar-confirmacao',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const agendamentoId = String(req.params.id);
    await exigirAgendamentoProprio(req as never, empresa.id, agendamentoId);
    const { reenviarConfirmacao } = await import('../services/whatsappService');
    await reenviarConfirmacao(empresa.id, agendamentoId);
    res.json({ ok: true });
  }),
);

/* Agendamento manual: o salão cadastra direto na agenda (cliente que marcou pelo WhatsApp/telefone). */
router.post(
  '/:slug/agenda',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        cliente_nome: z.string().trim().min(1),
        cliente_telefone: z.string().min(1),
        profissional_id: z.string().uuid(),
        servico_id: z.string().uuid(),
        data_hora_inicio: z.string().min(1),
        enviar_confirmacao: z.boolean().optional(),
        data_nascimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        repeticao: z.enum(['semanal', 'quinzenal', 'mensal']).optional(),
      })
      .parse(req.body);
    const inicio = new Date(body.data_hora_inicio);
    if (Number.isNaN(inicio.getTime())) throw badRequest('data_hora_inicio inválida');
    const digitos = somenteDigitos(body.cliente_telefone);
    if (!telefoneValido(digitos)) throw badRequest('Informe um telefone válido com DDD');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const admin = (req as never as { admin: { papel: string; profissional_id?: string | null } }).admin;
    if (admin.papel !== 'master' && admin.profissional_id !== body.profissional_id) {
      throw forbidden('Você só pode agendar para você');
    }
    const supabase = db();
    const [{ data: profissional }, { data: servico }, { data: vinculo }, { data: clienteExistente }] = await Promise.all([
      supabase.from('profissionais').select('id, nome').eq('id', body.profissional_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
      supabase.from('servicos').select('id, nome, preco, duracao_minutos, vagas, aula_regular').eq('id', body.servico_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
      supabase.from('profissional_servicos').select('profissional_id, preco, duracao_minutos').eq('profissional_id', body.profissional_id).eq('servico_id', body.servico_id).maybeSingle(),
      supabase.from('clientes').select('id, nome, telefone').eq('empresa_id', empresa.id).eq('telefone', digitos).maybeSingle(),
    ]);
    if (!profissional) throw notFound('Profissional não encontrado');
    if (!servico) throw notFound('Serviço não encontrado');
    if (!vinculo) throw badRequest('Este profissional não realiza este serviço');
    // Telefone é a chave do cliente: se já existe, reaproveita o cadastro.
    let cliente = clienteExistente;
    if (!cliente) {
      const { data: novo, error: erroCliente } = await supabase
        .from('clientes')
        .insert({ empresa_id: empresa.id, nome: body.cliente_nome, telefone: digitos })
        .select('id, nome, telefone')
        .single();
      if (erroCliente) throw erroCliente;
      cliente = novo;
    }
    // Aniversário informado no agendamento manual: guarda no cadastro.
    if (body.data_nascimento && cliente) {
      await supabase.from('clientes').update({ data_nascimento: body.data_nascimento }).eq('id', cliente.id).eq('empresa_id', empresa.id);
    }
    const duracao = vinculo.duracao_minutos ?? servico.duracao_minutos;
    // Retorno: gera as datas do ano inteiro (52 semanas, 26 quinzenas ou 12 meses).
    const inicios: Date[] = [inicio];
    if (body.repeticao === 'semanal' || body.repeticao === 'quinzenal') {
      const passoDias = body.repeticao === 'semanal' ? 7 : 14;
      const total = body.repeticao === 'semanal' ? 52 : 26;
      for (let i = 1; i < total; i++) inicios.push(adicionarMinutos(inicio, i * passoDias * 24 * 60));
    } else if (body.repeticao === 'mensal') {
      // Todo mês no mesmo dia da semana e na mesma semana do mês
      // (ex.: primeira sexta-feira do mês, sempre às 18:00).
      const local = new Date(inicio.getTime() - 3 * 60 * 60_000); // America/Sao_Paulo (UTC-3)
      const diaSemana = local.getUTCDay();
      const semanaDoMes = Math.ceil(local.getUTCDate() / 7);
      const horaLocal = local.getUTCHours();
      const minutoLocal = local.getUTCMinutes();
      for (let i = 1; i < 12; i++) {
        const alvo = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + i, 1));
        const ano = alvo.getUTCFullYear();
        const mes = alvo.getUTCMonth();
        const primeiroDiaSemana = new Date(Date.UTC(ano, mes, 1)).getUTCDay();
        let dia = 1 + ((diaSemana - primeiroDiaSemana + 7) % 7) + (semanaDoMes - 1) * 7;
        const ultimoDia = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
        if (dia > ultimoDia) dia -= 7; // 5ª semana inexistente: usa a última ocorrência
        inicios.push(new Date(Date.UTC(ano, mes, dia, horaLocal + 3, minutoLocal)));
      }
    }
    const criados: Record<string, unknown>[] = [];
    const pulados: { data_hora_inicio: string; motivo: string }[] = [];
    // Agrupa a série do retorno (coluna retorno_id, script 28); sem a coluna, segue sem agrupar.
    const retornoId = inicios.length > 1 ? crypto.randomUUID() : null;
    let retornoSuportado = retornoId !== null;
    for (const [indice, ini] of inicios.entries()) {
      const fim = adicionarMinutos(ini, duracao);
      try {
        await garantirSemColisao(body.profissional_id, ini, fim, empresa.id, { servicoId: body.servico_id, vagas: Number((servico as { vagas?: number }).vagas ?? 1) });
      } catch (err) {
        // No retorno, data ocupada/folga só pula aquela ocorrência.
        if (inicios.length === 1) throw err;
        pulados.push({ data_hora_inicio: ini.toISOString(), motivo: (err as Error).message });
        continue;
      }
      const linha: Record<string, unknown> = {
        empresa_id: empresa.id,
        cliente_id: cliente.id,
        profissional_id: body.profissional_id,
        servico_id: body.servico_id,
        data_hora_inicio: ini.toISOString(),
        data_hora_fim: fim.toISOString(),
        status: 'agendado',
        preco_cobrado: (servico as { aula_regular?: boolean }).aula_regular ? 0 : (vinculo.preco ?? servico.preco),
        ...((servico as { aula_regular?: boolean }).aula_regular ? { pago: true } : {}),
      };
      if (retornoSuportado) linha.retorno_id = retornoId;
      let { data: criado, error } = await supabase.from('agendamentos').insert(linha).select('id, empresa_id, cliente_id, profissional_id, servico_id, data_hora_inicio, data_hora_fim, status, preco_cobrado, criado_em').single();
      if (error && retornoSuportado && /retorno_id/.test(error.message)) {
        retornoSuportado = false;
        delete linha.retorno_id;
        ({ data: criado, error } = await supabase.from('agendamentos').insert(linha).select('id, empresa_id, cliente_id, profissional_id, servico_id, data_hora_inicio, data_hora_fim, status, preco_cobrado, criado_em').single());
      }
      if (error || !criado) {
        if (inicios.length === 1) throw error ?? new Error('Falha ao criar agendamento');
        pulados.push({ data_hora_inicio: ini.toISOString(), motivo: 'Horário já ocupado' });
        continue;
      }
      try {
        const { confirmarCapacidadeTurma } = await import('../services/disponibilidadeService');
        await confirmarCapacidadeTurma(criado.id, body.profissional_id, body.servico_id, ini, fim, Number((servico as { vagas?: number }).vagas ?? 1));
      } catch (err) {
        if (inicios.length === 1) throw err;
        pulados.push({ data_hora_inicio: ini.toISOString(), motivo: 'Turma lotada' });
        continue;
      }
      criados.push(criado);
      // Confirmação só no primeiro; os retornos recebem apenas os lembretes de cada data.
      await enfileirarMensagensAgendamento(empresa, {
        agendamentoId: criado.id,
        clienteId: cliente.id,
        clienteNome: cliente.nome,
        clienteTelefone: cliente.telefone,
        servicoNome: servico.nome,
        profissionalNome: profissional.nome,
        inicioISO: ini.toISOString(),
        somenteLembretes: indice > 0 || body.enviar_confirmacao === false,
      });
    }
    if (criados.length === 0) throw badRequest('Nenhum horário pôde ser agendado (todos ocupados ou em folga).');
    res.status(201).json({ ...criados[0], criados: criados.length, pulados });
  }),
);

router.put(
  '/:slug/agenda/:id/status',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({ status: z.enum(['agendado', 'concluido', 'cancelado', 'faltou']), comissao_valor: z.number().min(0).optional() })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    await exigirAgendamentoProprio(req as never, empresa.id, String(req.params.id));
    const { data, error } = await db()
      .from('agendamentos')
      .update(body)
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Agendamento não encontrado');
    // Estoque (Intermediário+): concluir abate os produtos usados
    // (quantidade editável por atendimento); sair de concluído devolve.
    let avisosEstoque: AvisoEstoque[] = [];
    if (planoDe(empresa.plano).estoqueProdutos) {
      try {
        const supabase = db();
        const atual = data as unknown as { servico_id: string; estoque_baixado?: boolean };
        if (body.status === 'concluido' && !atual.estoque_baixado) {
          const efetivos = await produtosEfetivosAgendamento(supabase, String(req.params.id), atual.servico_id);
          avisosEstoque = await movimentarEstoque(supabase, efetivos, -1);
          await supabase.from('agendamentos').update({ estoque_baixado: true }).eq('id', String(req.params.id));
        } else if (body.status !== 'concluido' && atual.estoque_baixado) {
          const efetivos = await produtosEfetivosAgendamento(supabase, String(req.params.id), atual.servico_id);
          await movimentarEstoque(supabase, efetivos, 1);
          await supabase.from('agendamentos').update({ estoque_baixado: false }).eq('id', String(req.params.id));
        }
      } catch (err) {
        console.error('[estoque] falha na baixa/restauração', err);
      }
    }
    if (body.status === 'cancelado') {
      // Sinal pago: salão cancelando devolve integral.
      const { tratarSinalNoCancelamento } = await import('../services/sinalService');
      await tratarSinalNoCancelamento(String(req.params.id), 'salao');
      // Pacote: cancelar devolve a sessão ao saldo da cliente.
      const { devolverSessaoPacote } = await import('../services/pacotesService');
      await devolverSessaoPacote(String(req.params.id));
      // Lembrete de agendamento cancelado não pode sair.
      await db().from('whatsapp_mensagens').update({ status: 'cancelada' }).eq('agendamento_id', String(req.params.id)).eq('status', 'pendente');
      // Lista de espera (Completo): oferece a vaga liberada.
      const { ofertarVagaLiberada } = await import('../services/listaEsperaService');
      await ofertarVagaLiberada(empresa, {
        profissionalId: String((data as { profissional_id: string }).profissional_id),
        inicio: new Date(String((data as { data_hora_inicio: string }).data_hora_inicio)),
        fim: new Date(String((data as { data_hora_fim: string }).data_hora_fim)),
      });
    }
    res.json({ ...(data as Record<string, unknown>), avisos_estoque: avisosEstoque });
  }),
);

router.get(
  '/:slug/agenda/:id/produtos',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    await exigirAgendamentoProprio(req as never, empresa.id, String(req.params.id));
    const supabase = db();
    const { data: agendamento } = await supabase.from('agendamentos').select('servico_id, status, estoque_baixado').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!agendamento) throw notFound('Agendamento não encontrado');
    res.json(await listarProdutosAgendamento(supabase, String(req.params.id), agendamento.servico_id));
  }),
);

router.put(
  '/:slug/agenda/:id/produtos',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z.object({ produtos: z.array(z.object({ produto_id: z.string().uuid(), quantidade: z.number().min(0) })) }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirProdutos(empresa);
    await exigirAgendamentoProprio(req as never, empresa.id, String(req.params.id));
    const supabase = db();
    const { data: agendamento } = await supabase.from('agendamentos').select('servico_id, status, estoque_baixado').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!agendamento) throw notFound('Agendamento não encontrado');
    const antigos = await produtosEfetivosAgendamento(supabase, String(req.params.id), agendamento.servico_id);
    // Grava as quantidades deste atendimento (script 53). Sem a tabela,
    // mantém o padrão do serviço.
    const { error: delError } = await supabase.from('agendamento_produtos').delete().eq('agendamento_id', String(req.params.id));
    if (!delError && body.produtos.length > 0) {
      await supabase.from('agendamento_produtos').insert(body.produtos.map((p) => ({ agendamento_id: String(req.params.id), produto_id: p.produto_id, quantidade: p.quantidade })));
    }
    const novos = await produtosEfetivosAgendamento(supabase, String(req.params.id), agendamento.servico_id);
    let avisos: AvisoEstoque[] = [];
    if (planoDe(empresa.plano).estoqueProdutos && agendamento.estoque_baixado) {
      // Já baixado: ajusta o estoque pela diferença.
      const delta = new Map<string, number>();
      for (const id of new Set([...antigos.keys(), ...novos.keys()])) {
        const d = (novos.get(id) ?? 0) - (antigos.get(id) ?? 0);
        if (d !== 0) delta.set(id, d);
      }
      avisos = await movimentarEstoque(supabase, delta, -1);
    }
    res.json({ produtos: await listarProdutosAgendamento(supabase, String(req.params.id), agendamento.servico_id), avisos_estoque: avisos });
  }),
);

router.put(
  '/:slug/clientes/:id',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        observacoes: z.string().trim().max(1000).nullable().optional(),
        data_nascimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        fotos: z.array(z.string().url()).max(20).optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db()
      .from('clientes')
      .update(body)
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .select('id, nome, telefone, observacoes, data_nascimento, fotos')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Cliente não encontrado');
    res.json(data);
  }),
);

router.get(
  '/:slug/clientes',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db().from('clientes').select('id, nome, telefone, observacoes, data_nascimento').eq('empresa_id', empresa.id).order('nome').limit(500);
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.get(
  '/:slug/clientes/resumo',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const supabase = db();
    const hoje = new Date();
    const mesAtual = hoje.getMonth() + 1;
    const { data: clientes } = await supabase
      .from('clientes')
      .select('id, nome, telefone, data_nascimento, observacoes')
      .eq('empresa_id', empresa.id)
      .order('nome');
    const aniversariantes = (clientes ?? [])
      .filter((c) => c.data_nascimento && Number(String(c.data_nascimento).slice(5, 7)) === mesAtual)
      .map((c) => ({ ...c, dia: Number(String(c.data_nascimento).slice(8, 10)) }))
      .sort((a, b) => a.dia - b.dia);
    const limite = new Date(Date.now() - 45 * 86_400_000).toISOString();
    const { data: concluidos } = await supabase
      .from('agendamentos')
      .select('cliente_id, data_hora_inicio, servicos(nome)')
      .eq('empresa_id', empresa.id)
      .eq('status', 'concluido')
      .order('data_hora_inicio', { ascending: false })
      .limit(1000);
    const ultimo = new Map<string, { inicio: string; servico: string }>();
    for (const a of concluidos ?? []) {
      if (!ultimo.has(a.cliente_id)) {
        ultimo.set(a.cliente_id, { inicio: a.data_hora_inicio, servico: (a.servicos as unknown as { nome: string } | null)?.nome ?? '' });
      }
    }
    const { data: futuros } = await supabase
      .from('agendamentos')
      .select('cliente_id')
      .eq('empresa_id', empresa.id)
      .eq('status', 'agendado')
      .gte('data_hora_inicio', hoje.toISOString());
    const comFuturo = new Set((futuros ?? []).map((f) => f.cliente_id));
    const sumidas = (clientes ?? [])
      .filter((c) => {
        const u = ultimo.get(c.id);
        return u && u.inicio < limite && !comFuturo.has(c.id);
      })
      .map((c) => ({ ...c, ultimo_atendimento: ultimo.get(c.id)?.inicio, ultimo_servico: ultimo.get(c.id)?.servico }))
      .sort((a, b) => String(a.ultimo_atendimento).localeCompare(String(b.ultimo_atendimento)));
    res.json({ aniversariantes, sumidas });
  }),
);

function exigirPacotes(empresa: { plano: string }): void {
  if (!planoDe(empresa.plano).financeiro) {
    throw forbidden('Os pacotes de serviços estão disponíveis nos planos Intermediário e Completo. Faça upgrade na aba Pagamento.');
  }
}

router.get(
  '/:slug/pacotes',
  requireAba('servicos'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirPacotes(empresa);
    const { data, error } = await db()
      .from('pacotes')
      .select('*, servicos(nome), pacotes_clientes(count)')
      .eq('empresa_id', empresa.id)
      .order('criado_em');
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/pacotes',
  requireAba('servicos'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome: z.string().trim().min(2).max(120),
        servico_id: z.string().uuid(),
        sessoes_total: z.number().int().min(2).max(100),
        preco: z.number().positive().max(100000),
        validade_dias: z.number().int().positive().max(3650).nullable().optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirPacotes(empresa);
    const { data, error } = await db()
      .from('pacotes')
      .insert({ empresa_id: empresa.id, ...body, validade_dias: body.validade_dias ?? null })
      .select('*')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.put(
  '/:slug/pacotes/:id',
  requireAba('servicos'),
  asyncHandler(async (req, res) => {
    const body = z.object({ ativo: z.boolean() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirPacotes(empresa);
    const { data, error } = await db()
      .from('pacotes')
      .update(body)
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Pacote não encontrado');
    res.json(data);
  }),
);

router.post(
  '/:slug/pacotes/:id/vender',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z.object({ cliente_id: z.string().uuid() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirPacotes(empresa);
    const supabase = db();
    const { data: pacote } = await supabase.from('pacotes').select('*').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle();
    if (!pacote) throw notFound('Pacote não encontrado ou inativo');
    const { data: cliente } = await supabase.from('clientes').select('id, nome').eq('id', body.cliente_id).eq('empresa_id', empresa.id).maybeSingle();
    if (!cliente) throw notFound('Cliente não encontrado');
    const expira = pacote.validade_dias ? new Date(Date.now() + Number(pacote.validade_dias) * 86_400_000).toISOString() : null;
    const { data, error } = await supabase
      .from('pacotes_clientes')
      .insert({
        empresa_id: empresa.id,
        pacote_id: pacote.id,
        cliente_id: cliente.id,
        sessoes_restantes: pacote.sessoes_total,
        preco_pago: pacote.preco,
        expira_em: expira,
      })
      .select('*, pacotes(nome)')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.get(
  '/:slug/clientes/:id/pacotes',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db()
      .from('pacotes_clientes')
      .select('id, sessoes_restantes, preco_pago, comprado_em, expira_em, status, pacotes(nome, sessoes_total, servico_id, servicos(nome))')
      .eq('empresa_id', empresa.id)
      .eq('cliente_id', String(req.params.id))
      .order('comprado_em', { ascending: false });
    if (error) throw error;
    res.json(data ?? []);
  }),
);

function exigirComandas(empresa: { plano: string }): void {
  if (!planoDe(empresa.plano).financeiro) {
    throw forbidden('A comanda digital está disponível nos planos Intermediário e Completo. Faça upgrade na aba Pagamento.');
  }
}

const itemComandaSchema = z.object({
  tipo: z.enum(['servico', 'produto', 'outro']),
  descricao: z.string().trim().min(1).max(200),
  quantidade: z.number().positive().max(1000).default(1),
  valor_unitario: z.number().min(0),
  produto_id: z.string().uuid().nullable().optional(),
  servico_id: z.string().uuid().nullable().optional(),
});

// Separa a comanda em serviços e produtos (Christopher, 2026-12-11):
// desconto de serviço só abate serviços; desconto de produto só abate produtos.
function dividirComanda(
  itens: Array<{ tipo?: string | null; quantidade: number; valor_unitario: number }>,
  descontoServicos: number,
  descontoProdutos: number,
  descontoLegadoTotal = false,
): { servicos: number; produtos: number; total: number } {
  let subServicos = 0;
  let subProdutos = 0;
  for (const i of itens) {
    const valor = Number(i.quantidade) * Number(i.valor_unitario);
    if (i.tipo === 'produto') subProdutos += valor;
    else subServicos += valor;
  }
  if (descontoLegadoTotal) {
    // Comandas antigas (um desconto só): distribui proporcional aos subtotais.
    const subtotal = subServicos + subProdutos;
    const descTotal = Math.min(descontoServicos, subtotal);
    const servicos = subtotal > 0 ? Math.max(0, subServicos - descTotal * (subServicos / subtotal)) : 0;
    const produtos = subtotal > 0 ? Math.max(0, subProdutos - descTotal * (subProdutos / subtotal)) : 0;
    return { servicos, produtos, total: servicos + produtos };
  }
  const servicos = Math.max(0, subServicos - descontoServicos);
  const produtos = Math.max(0, subProdutos - descontoProdutos);
  return { servicos, produtos, total: servicos + produtos };
}

async function recalcularComanda(comandaId: string): Promise<number> {
  const supabase = db();
  const { data: itens } = await supabase.from('comanda_itens').select('tipo, quantidade, valor_unitario').eq('comanda_id', comandaId);
  const { data: comanda } = await supabase.from('comandas').select('*').eq('id', comandaId).maybeSingle();
  const temColunaProdutos = comanda !== null && comanda !== undefined && 'desconto_produtos' in (comanda as Record<string, unknown>);
  const { total } = dividirComanda(
    (itens ?? []) as Array<{ tipo?: string | null; quantidade: number; valor_unitario: number }>,
    Number((comanda as { desconto?: number } | null)?.desconto ?? 0),
    Number((comanda as { desconto_produtos?: number } | null)?.desconto_produtos ?? 0),
    !temColunaProdutos,
  );
  await supabase.from('comandas').update({ total }).eq('id', comandaId);
  return total;
}

router.post(
  '/:slug/comandas',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z.object({ agendamento_id: z.string().uuid().optional(), cliente_nome: z.string().trim().max(120).optional() }).parse(req.body ?? {});
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirComandas(empresa);
    const supabase = db();
    let clienteId: string | null = null;
    let profissionalId: string | null = null;
    let clienteNome = body.cliente_nome ?? null;
    const itensIniciais: Record<string, unknown>[] = [];
    if (body.agendamento_id) {
      const { data: agendamento } = await supabase
        .from('agendamentos')
        .select('id, cliente_id, profissional_id, servico_id, preco_cobrado, status, clientes(nome), servicos(nome)')
        .eq('id', body.agendamento_id)
        .eq('empresa_id', empresa.id)
        .maybeSingle();
      if (!agendamento) throw notFound('Agendamento não encontrado');
      const { data: existente } = await supabase.from('comandas').select('id').eq('agendamento_id', body.agendamento_id).eq('status', 'aberta').maybeSingle();
      if (existente) {
        const { data: itens } = await supabase.from('comanda_itens').select('*').eq('comanda_id', existente.id);
        const { data: comanda } = await supabase.from('comandas').select('*').eq('id', existente.id).single();
        res.json({ ...comanda, itens: itens ?? [] });
        return;
      }
      clienteId = agendamento.cliente_id;
      profissionalId = agendamento.profissional_id;
      clienteNome = (agendamento.clientes as unknown as { nome: string } | null)?.nome ?? clienteNome;
      itensIniciais.push({
        tipo: 'servico',
        descricao: (agendamento.servicos as unknown as { nome: string } | null)?.nome ?? 'Serviço',
        quantidade: 1,
        valor_unitario: Number(agendamento.preco_cobrado ?? 0),
        servico_id: agendamento.servico_id,
      });
    }
    const { data: comanda, error } = await supabase
      .from('comandas')
      .insert({ empresa_id: empresa.id, agendamento_id: body.agendamento_id ?? null, cliente_id: clienteId, cliente_nome: clienteNome, profissional_id: profissionalId })
      .select('*')
      .single();
    if (error) throw error;
    if (itensIniciais.length > 0) {
      await supabase.from('comanda_itens').insert(itensIniciais.map((i) => ({ ...i, comanda_id: comanda.id })));
      await recalcularComanda(comanda.id);
    }
    const { data: itens } = await supabase.from('comanda_itens').select('*').eq('comanda_id', comanda.id);
    const { data: atual } = await supabase.from('comandas').select('*').eq('id', comanda.id).single();
    res.status(201).json({ ...atual, itens: itens ?? [] });
  }),
);

router.post(
  '/:slug/comandas/:id/itens',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = itemComandaSchema.parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirComandas(empresa);
    if (body.tipo === 'produto') exigirProdutos(empresa);
    const supabase = db();
    const { data: comanda } = await supabase.from('comandas').select('id, status').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!comanda) throw notFound('Comanda não encontrada');
    if (comanda.status !== 'aberta') throw badRequest('Comanda já fechada');
    let custoUnitario = 0;
    if (body.produto_id) {
      const { data: prod } = await supabase.from('produtos').select('custo').eq('id', body.produto_id).eq('empresa_id', empresa.id).maybeSingle();
      custoUnitario = Number(prod?.custo ?? 0);
    }
    const { data, error } = await supabase
      .from('comanda_itens')
      .insert({ comanda_id: comanda.id, tipo: body.tipo, descricao: body.descricao, quantidade: body.quantidade, valor_unitario: body.valor_unitario, custo_unitario: custoUnitario, produto_id: body.produto_id ?? null, servico_id: body.servico_id ?? null })
      .select('*')
      .single();
    if (error) throw error;
    await recalcularComanda(comanda.id);
    res.status(201).json(data);
  }),
);

router.delete(
  '/:slug/comandas/:id/itens/:itemId',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirComandas(empresa);
    const supabase = db();
    const { data: comanda } = await supabase.from('comandas').select('id, status').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!comanda) throw notFound('Comanda não encontrada');
    if (comanda.status !== 'aberta') throw badRequest('Comanda já fechada');
    await supabase.from('comanda_itens').delete().eq('id', String(req.params.itemId)).eq('comanda_id', comanda.id);
    await recalcularComanda(comanda.id);
    res.json({ ok: true });
  }),
);

router.post(
  '/:slug/comandas/:id/fechar',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z.object({ forma_pagamento: z.enum(['pix', 'cartao', 'dinheiro', 'pacote', 'vale', 'outro']), desconto: z.number().min(0).max(100000).optional(), desconto_servicos: z.number().min(0).max(100000).optional(), desconto_produtos: z.number().min(0).max(100000).optional(), vale_codigo: z.string().trim().max(40).optional() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirComandas(empresa);
    const supabase = db();
    const { data: comanda } = await supabase.from('comandas').select('*').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!comanda) throw notFound('Comanda não encontrada');
    if (comanda.status !== 'aberta') throw badRequest('Comanda já fechada');
    const descServicos = body.desconto_servicos ?? body.desconto;
    const descProdutos = body.desconto_produtos;
    if (descServicos !== undefined || descProdutos !== undefined) {
      const { error: erroDesc } = await supabase.from('comandas').update({ desconto: descServicos ?? 0, desconto_produtos: descProdutos ?? 0 }).eq('id', comanda.id);
      if (erroDesc) { console.error('desconto_produtos update falhou:', erroDesc); await supabase.from('comandas').update({ desconto: (descServicos ?? 0) + (descProdutos ?? 0) }).eq('id', comanda.id); }
    }
    const total = await recalcularComanda(comanda.id);
    if (body.forma_pagamento === 'vale') {
      exigirVales(empresa);
      const codigo = (body.vale_codigo ?? '').trim().toUpperCase();
      const { data: vale } = await supabase.from('vales_presente').select('*').eq('empresa_id', empresa.id).eq('codigo', codigo).eq('status', 'ativo').maybeSingle();
      if (!vale) throw badRequest('Vale-presente não encontrado ou já usado');
      if (Number(vale.saldo) < total) throw badRequest(`Saldo do vale insuficiente: R$ ${Number(vale.saldo).toFixed(2).replace('.', ',')}`);
      const novoSaldo = Number(vale.saldo) - total;
      await supabase.from('vales_presente').update({ saldo: novoSaldo, status: novoSaldo <= 0 ? 'usado' : 'ativo' }).eq('id', vale.id);
    }
    const agora = new Date().toISOString();
    await supabase.from('comandas').update({ status: 'fechada', forma_pagamento: body.forma_pagamento, fechado_em: agora }).eq('id', comanda.id);
    // Estoque (Intermediário+): abate produtos vendidos na comanda.
    let avisosEstoque: AvisoEstoque[] = [];
    if (planoDe(empresa.plano).estoqueProdutos) {
      const { data: itens } = await supabase.from('comanda_itens').select('produto_id, quantidade').eq('comanda_id', comanda.id).not('produto_id', 'is', null);
      const vendidos = new Map<string, number>();
      for (const item of itens ?? []) vendidos.set(item.produto_id, (vendidos.get(item.produto_id) ?? 0) + Number(item.quantidade));
      avisosEstoque = await movimentarEstoque(supabase, vendidos, -1);
    }
    // Agendamento vinculado: conclui e marca pago; a receita passa a
    // ser a da comanda (preco_cobrado zerado para não contar 2x).
    if (comanda.agendamento_id) {
      await supabase
        .from('agendamentos')
        .update({ status: 'concluido', pago: true, pago_em: agora, preco_cobrado: 0 })
        .eq('id', comanda.agendamento_id)
        .eq('empresa_id', empresa.id)
        .neq('status', 'cancelado');
      if (planoDe(empresa.plano).estoqueProdutos) {
        const { data: agendamento } = await supabase.from('agendamentos').select('servico_id, estoque_baixado').eq('id', comanda.agendamento_id).maybeSingle();
        if (agendamento && !agendamento.estoque_baixado) {
          const efetivos = await produtosEfetivosAgendamento(supabase, comanda.agendamento_id, agendamento.servico_id);
          avisosEstoque = [...avisosEstoque, ...(await movimentarEstoque(supabase, efetivos, -1))];
          await supabase.from('agendamentos').update({ estoque_baixado: true }).eq('id', comanda.agendamento_id);
        }
      }
    }
    res.json({ ok: true, total, avisos_estoque: avisosEstoque });
  }),
);

router.get(
  '/:slug/financeiro/caixa',
  requireFinanceiro,
  asyncHandler(async (req, res) => {
    const data = String(req.query.data ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw badRequest('Informe data=YYYY-MM-DD');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const inicio = instanteDeDataHora(data, '00:00');
    const fim = adicionarMinutos(inicio, 24 * 60);
    const { data: comandas } = await db()
      .from('comandas')
      .select('*, comanda_itens(tipo, descricao, quantidade, valor_unitario)')
      .eq('empresa_id', empresa.id)
      .eq('status', 'fechada')
      .gte('fechado_em', inicio.toISOString())
      .lt('fechado_em', fim.toISOString())
      .order('fechado_em');
    const porForma: Record<string, number> = {};
    let total = 0;
    let totalServicos = 0;
    let totalProdutos = 0;
    const comandasDivididas = (comandas ?? []).map((c) => {
      const itensC = ((c.comanda_itens as Array<{ tipo?: string | null; quantidade: number; valor_unitario: number }> | null) ?? []);
      const divisao = dividirComanda(itensC, Number((c as { desconto?: number }).desconto ?? 0), Number((c as { desconto_produtos?: number }).desconto_produtos ?? 0), !('desconto_produtos' in (c as Record<string, unknown>)));
      totalServicos += divisao.servicos;
      totalProdutos += divisao.produtos;
      return { ...c, servicos: divisao.servicos, produtos: divisao.produtos };
    });
    for (const c of comandas ?? []) {
      porForma[c.forma_pagamento ?? 'outro'] = (porForma[c.forma_pagamento ?? 'outro'] ?? 0) + Number(c.total);
      total += Number(c.total);
    }
    // Vendas do dia (geral): comandas + agendamentos pagos + produtos pelo link + crediário.
    let agendamentosPagos = 0;
    let reservasPagas = 0;
    let parcelasPagas = 0;
    try {
      const { data: ags } = await db().from('agendamentos').select('preco_cobrado').eq('empresa_id', empresa.id).eq('pago', true).gte('pago_em', inicio.toISOString()).lt('pago_em', fim.toISOString());
      agendamentosPagos = (ags ?? []).reduce((soma, a) => soma + Number(a.preco_cobrado ?? 0), 0);
    } catch { /* sem agendamentos pagos */ }
    try {
      const { data: reservas } = await db().from('produto_reservas').select('total').eq('empresa_id', empresa.id).in('status', ['pago', 'entregue']).neq('forma_pagamento', 'crediario').gte('pago_em', inicio.toISOString()).lt('pago_em', fim.toISOString());
      reservasPagas = (reservas ?? []).reduce((soma, r) => soma + Number(r.total ?? 0), 0);
    } catch { /* sem reservas */ }
    try {
      const { data: parcelas } = await db().from('produto_parcelas').select('valor, produto_reservas!inner(empresa_id)').eq('produto_reservas.empresa_id', empresa.id).eq('status', 'pago').gte('pago_em', inicio.toISOString()).lt('pago_em', fim.toISOString());
      parcelasPagas = (parcelas ?? []).reduce((soma, p) => soma + Number(p.valor ?? 0), 0);
    } catch { /* sem crediário */ }
    const vendasServicos = totalServicos + agendamentosPagos;
    const vendasProdutos = totalProdutos + reservasPagas + parcelasPagas;
    res.json({
      data,
      total,
      total_servicos: totalServicos,
      total_produtos: totalProdutos,
      por_forma: porForma,
      comandas: comandasDivididas,
      vendas_dia: {
        total: vendasServicos + vendasProdutos,
        servicos: vendasServicos,
        produtos: vendasProdutos,
        detalhes: {
          comandas_servicos: totalServicos,
          comandas_produtos: totalProdutos,
          agendamentos_pagos: agendamentosPagos,
          produtos_link: reservasPagas,
          crediario: parcelasPagas,
        },
      },
    });
  }),
);

router.get(
  '/:slug/mensalidades',
  requireAba('servicos'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirMensalidades(empresa);
    const supabase = db();
    const [{ data: planos }, { data: assinaturas }, { data: cobrancas }] = await Promise.all([
      supabase.from('planos_mensalidade').select('*').eq('empresa_id', empresa.id).order('criado_em'),
      supabase.from('assinaturas_mensalidade').select('id, status, proximo_vencimento, planos_mensalidade(nome, valor), clientes(nome, telefone)').eq('empresa_id', empresa.id).order('proximo_vencimento'),
      supabase.from('cobrancas_mensalidade').select('id, competencia, valor, vencimento, status, pago_em, assinaturas_mensalidade(clientes(nome))').eq('empresa_id', empresa.id).order('vencimento', { ascending: false }).limit(60),
    ]);
    res.json({ planos: planos ?? [], assinaturas: assinaturas ?? [], cobrancas: cobrancas ?? [] });
  }),
);

router.post(
  '/:slug/mensalidades/planos',
  requireAba('servicos'),
  asyncHandler(async (req, res) => {
    const body = z.object({ nome: z.string().trim().min(2).max(120), valor: z.number().positive().max(100000), dia_vencimento: z.number().int().min(1).max(28) }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirMensalidades(empresa);
    const { data, error } = await db().from('planos_mensalidade').insert({ empresa_id: empresa.id, ...body }).select('*').single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.post(
  '/:slug/mensalidades/planos/:id/assinar',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z.object({ cliente_id: z.string().uuid() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirMensalidades(empresa);
    const supabase = db();
    const { data: plano } = await supabase.from('planos_mensalidade').select('*').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle();
    if (!plano) throw notFound('Plano não encontrado');
    // Primeira cobrança já no mês da assinatura (mesmo que o dia de vencimento
    // já tenha passado): quem assina paga o mês corrente, sem mês grátis.
    const hoje = new Date();
    const vencimento = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), plano.dia_vencimento)).toISOString().slice(0, 10);
    const { data, error } = await supabase
      .from('assinaturas_mensalidade')
      .insert({ empresa_id: empresa.id, plano_id: plano.id, cliente_id: body.cliente_id, proximo_vencimento: vencimento })
      .select('*')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.put(
  '/:slug/mensalidades/cobrancas/:id/pago',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirMensalidades(empresa);
    const { data, error } = await db()
      .from('cobrancas_mensalidade')
      .update({ status: 'pago', pago_em: new Date().toISOString() })
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Cobrança não encontrada');
    res.json(data);
  }),
);


// ===== Turmas (etapa 2 dos tipos) =====
const horarioTurmaSchema = z.object({
  dia_semana: z.number().int().min(0).max(6),
  hora_inicio: z.string().regex(/^\d{2}:\d{2}$/),
  duracao_min: z.number().int().min(15).max(480).default(60),
});

async function carregarTurma(empresaId: string, turmaId: string) {
  const { data } = await db().from('turmas').select('*').eq('id', turmaId).eq('empresa_id', empresaId).maybeSingle();
  if (!data) throw notFound('Turma não encontrada');
  return data;
}

router.get(
  '/:slug/turmas',
  requireAba('turmas'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const supabase = db();
    const { data: turmas, error } = await supabase.from('turmas').select('*, profissionais(nome), planos_mensalidade(valor, dia_vencimento)').eq('empresa_id', empresa.id).order('nome');
    if (error) throw error;
    const ids = (turmas ?? []).map((t) => t.id);
    const [{ data: horarios }, { data: alunos }] = await Promise.all([
      ids.length ? supabase.from('turma_horarios').select('*').in('turma_id', ids).order('dia_semana').order('hora_inicio') : Promise.resolve({ data: [] }),
      ids.length ? supabase.from('turma_alunos').select('turma_id, status').in('turma_id', ids) : Promise.resolve({ data: [] }),
    ]);
    res.json((turmas ?? []).map((t) => ({
      ...t,
      horarios: (horarios ?? []).filter((h) => h.turma_id === t.id),
      alunos_ativos: (alunos ?? []).filter((a) => a.turma_id === t.id && a.status === 'ativa').length,
    })));
  }),
);

router.post(
  '/:slug/turmas',
  requireAba('turmas'),
  asyncHandler(async (req, res) => {
    const body = z.object({
      nome: z.string().trim().min(2).max(120),
      profissional_id: z.string().uuid().optional(),
      valor: z.number().positive().max(100000),
      dia_vencimento: z.number().int().min(1).max(28),
      capacidade: z.number().int().min(1).max(500).optional(),
      horarios: z.array(horarioTurmaSchema).min(1).max(14),
    }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const supabase = db();
    const { data: plano, error: erroPlano } = await supabase.from('planos_mensalidade').insert({ empresa_id: empresa.id, nome: body.nome, valor: body.valor, dia_vencimento: body.dia_vencimento }).select('*').single();
    if (erroPlano) throw erroPlano;
    const { data: turma, error } = await supabase.from('turmas').insert({ empresa_id: empresa.id, nome: body.nome, profissional_id: body.profissional_id ?? null, plano_id: plano.id, capacidade: body.capacidade ?? null }).select('*').single();
    if (error) throw error;
    const { error: erroHorarios } = await supabase.from('turma_horarios').insert(body.horarios.map((h) => ({ turma_id: turma.id, ...h })));
    if (erroHorarios) throw erroHorarios;
    res.status(201).json(turma);
  }),
);

router.put(
  '/:slug/turmas/:id',
  requireAba('turmas'),
  asyncHandler(async (req, res) => {
    const body = z.object({
      nome: z.string().trim().min(2).max(120).optional(),
      profissional_id: z.string().uuid().nullable().optional(),
      valor: z.number().positive().max(100000).optional(),
      dia_vencimento: z.number().int().min(1).max(28).optional(),
      capacidade: z.number().int().min(1).max(500).nullable().optional(),
      ativo: z.boolean().optional(),
      horarios: z.array(horarioTurmaSchema).min(1).max(14).optional(),
    }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const turma = await carregarTurma(empresa.id, String(req.params.id));
    const supabase = db();
    if (turma.plano_id && (body.valor !== undefined || body.dia_vencimento !== undefined || body.nome !== undefined)) {
      await supabase.from('planos_mensalidade').update({ ...(body.valor !== undefined ? { valor: body.valor } : {}), ...(body.dia_vencimento !== undefined ? { dia_vencimento: body.dia_vencimento } : {}), ...(body.nome !== undefined ? { nome: body.nome } : {}) }).eq('id', turma.plano_id);
    }
    if (body.horarios) {
      await supabase.from('turma_horarios').delete().eq('turma_id', turma.id);
      const { error } = await supabase.from('turma_horarios').insert(body.horarios.map((h) => ({ turma_id: turma.id, ...h })));
      if (error) throw error;
    }
    const { horarios: _h, valor: _v, dia_vencimento: _d, ...campos } = body;
    const { data, error } = await supabase.from('turmas').update(campos).eq('id', turma.id).select('*').single();
    if (error) throw error;
    res.json(data);
  }),
);

router.get(
  '/:slug/turmas/:id/alunos',
  requireAba('turmas'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const turma = await carregarTurma(empresa.id, String(req.params.id));
    const { data, error } = await db().from('turma_alunos').select('*, clientes(nome, telefone), assinaturas_mensalidade(status, proximo_vencimento, valor_personalizado)').eq('turma_id', turma.id).order('criado_em');
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/turmas/:id/alunos',
  requireAba('turmas'),
  asyncHandler(async (req, res) => {
    const body = z.object({
      nome: z.string().trim().min(2).max(120),
      telefone: z.string().trim().min(8).max(20),
      valor_personalizado: z.number().positive().max(100000).optional(),
    }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const turma = await carregarTurma(empresa.id, String(req.params.id));
    if (!turma.plano_id) throw badRequest('Turma sem mensalidade configurada.');
    const supabase = db();
    const telefone = body.telefone.replace(/\D/g, '');
    let { data: cliente } = await supabase.from('clientes').select('*').eq('empresa_id', empresa.id).eq('telefone', telefone).maybeSingle();
    if (!cliente) {
      const { data, error } = await supabase.from('clientes').insert({ empresa_id: empresa.id, nome: body.nome, telefone }).select('*').single();
      if (error) throw error;
      cliente = data;
    }
    const { data: plano } = await supabase.from('planos_mensalidade').select('*').eq('id', turma.plano_id).single();
    const hoje = new Date();
    const vencimento = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), plano.dia_vencimento)).toISOString().slice(0, 10);
    const { data: assinatura, error: erroAssinatura } = await supabase.from('assinaturas_mensalidade').insert({ empresa_id: empresa.id, plano_id: plano.id, cliente_id: cliente.id, proximo_vencimento: vencimento, valor_personalizado: body.valor_personalizado ?? null }).select('*').single();
    if (erroAssinatura) throw erroAssinatura;
    const { data, error } = await supabase.from('turma_alunos').insert({ turma_id: turma.id, cliente_id: cliente.id, assinatura_id: assinatura.id }).select('*').single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.put(
  '/:slug/turmas/:id/alunos/:alunoId',
  requireAba('turmas'),
  asyncHandler(async (req, res) => {
    const body = z.object({
      valor_personalizado: z.number().positive().max(100000).nullable().optional(),
      status: z.enum(['ativa', 'trancada']).optional(),
    }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const turma = await carregarTurma(empresa.id, String(req.params.id));
    const supabase = db();
    const { data: aluno } = await supabase.from('turma_alunos').select('*').eq('id', String(req.params.alunoId)).eq('turma_id', turma.id).maybeSingle();
    if (!aluno) throw notFound('Aluno não encontrado');
    if (aluno.assinatura_id) {
      const patch: Record<string, unknown> = {};
      if (body.valor_personalizado !== undefined) patch.valor_personalizado = body.valor_personalizado;
      if (body.status === 'trancada') patch.status = 'pausada';
      if (body.status === 'ativa') {
        patch.status = 'ativa';
        const { data: plano } = await supabase.from('planos_mensalidade').select('dia_vencimento').eq('id', turma.plano_id).single();
        const hoje = new Date();
        patch.proximo_vencimento = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), plano?.dia_vencimento ?? 10)).toISOString().slice(0, 10);
      }
      if (Object.keys(patch).length) await supabase.from('assinaturas_mensalidade').update(patch).eq('id', aluno.assinatura_id);
    }
    const { data, error } = await supabase.from('turma_alunos').update(body.status ? { status: body.status } : {}).eq('id', aluno.id).select('*').single();
    if (error) throw error;
    res.json(data);
  }),
);

router.delete(
  '/:slug/turmas/:id/alunos/:alunoId',
  requireAba('turmas'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const turma = await carregarTurma(empresa.id, String(req.params.id));
    const supabase = db();
    const { data: aluno } = await supabase.from('turma_alunos').select('*').eq('id', String(req.params.alunoId)).eq('turma_id', turma.id).maybeSingle();
    if (!aluno) throw notFound('Aluno não encontrado');
    if (aluno.assinatura_id) await supabase.from('assinaturas_mensalidade').update({ status: 'cancelada' }).eq('id', aluno.assinatura_id);
    await supabase.from('turma_alunos').delete().eq('id', aluno.id);
    res.json({ ok: true });
  }),
);

router.get(
  '/:slug/turmas/:id/chamada',
  requireAba('turmas'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const turma = await carregarTurma(empresa.id, String(req.params.id));
    const data = String(req.query.data ?? new Date().toISOString().slice(0, 10));
    const supabase = db();
    const [{ data: alunos }, { data: chamadas }] = await Promise.all([
      supabase.from('turma_alunos').select('cliente_id, status, clientes(nome)').eq('turma_id', turma.id).eq('status', 'ativa'),
      supabase.from('turma_chamadas').select('cliente_id, presente').eq('turma_id', turma.id).eq('data', data),
    ]);
    const mapa = new Map((chamadas ?? []).map((c) => [c.cliente_id, c.presente]));
    res.json({ data, alunos: (alunos ?? []).map((a) => ({ cliente_id: a.cliente_id, nome: (a.clientes as unknown as { nome: string } | null)?.nome ?? '', presente: mapa.has(a.cliente_id) ? mapa.get(a.cliente_id) : null })) });
  }),
);

router.put(
  '/:slug/turmas/:id/chamada',
  requireAba('turmas'),
  asyncHandler(async (req, res) => {
    const body = z.object({
      data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      presencas: z.array(z.object({ cliente_id: z.string().uuid(), presente: z.boolean() })).max(200),
    }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const turma = await carregarTurma(empresa.id, String(req.params.id));
    const { error } = await db().from('turma_chamadas').upsert(body.presencas.map((p) => ({ turma_id: turma.id, cliente_id: p.cliente_id, data: body.data, presente: p.presente })), { onConflict: 'turma_id,cliente_id,data' });
    if (error) throw error;
    res.json({ ok: true });
  }),
);

router.get(
  '/:slug/alunos',
  requireAba('alunos'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const supabase = db();
    const { data: alunos, error } = await supabase.from('turma_alunos').select('*, turmas!inner(nome, empresa_id, planos_mensalidade(valor)), clientes(nome, telefone), assinaturas_mensalidade(status, proximo_vencimento, valor_personalizado)').eq('turmas.empresa_id', empresa.id).order('criado_em');
    if (error) throw error;
    const assinaturaIds = (alunos ?? []).map((a) => a.assinatura_id).filter(Boolean);
    const { data: cobrancas } = assinaturaIds.length ? await supabase.from('cobrancas_mensalidade').select('id, assinatura_id, valor, vencimento, status').in('assinatura_id', assinaturaIds).order('vencimento', { ascending: false }) : { data: [] };
    const hoje = new Date().toISOString().slice(0, 10);
    res.json((alunos ?? []).map((a) => {
      const cobranca = (cobrancas ?? []).find((c) => c.assinatura_id === a.assinatura_id);
      const assinatura = a.assinaturas_mensalidade as unknown as { status: string; proximo_vencimento: string; valor_personalizado: number | null } | null;
      const turma = a.turmas as unknown as { nome: string; planos_mensalidade: { valor: number } | null };
      const situacao = a.status === 'trancada' ? 'trancada' : !cobranca ? 'a_vencer' : cobranca.status === 'pago' ? 'em_dia' : cobranca.vencimento < hoje ? 'vencida' : 'a_vencer';
      return {
        id: a.id, turma_id: a.turma_id, turma_nome: turma.nome, status: a.status,
        cliente: a.clientes, valor: assinatura?.valor_personalizado ?? turma.planos_mensalidade?.valor ?? 0,
        valor_personalizado: assinatura?.valor_personalizado ?? null,
        proximo_vencimento: assinatura?.proximo_vencimento ?? null,
        cobranca_atual: cobranca ?? null, situacao,
      };
    }));
  }),
);

router.put(
  '/:slug/alunos/lembrete',
  requireAba('alunos'),
  asyncHandler(async (req, res) => {
    const body = z.object({ dias: z.number().int().min(-1).max(15).nullable() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db().from('empresas').update({ lembrete_mensalidade_dias: body.dias }).eq('id', empresa.id);
    if (error) throw error;
    res.json({ ok: true });
  }),
);

router.post(
  '/:slug/mensalidades/cobrancas/:id/pix',
  requireAba('alunos'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirMensalidades(empresa);
    const { data: cobranca } = await db().from('cobrancas_mensalidade').select('id, valor, vencimento, status, assinaturas_mensalidade(clientes(nome, telefone))').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!cobranca) throw notFound('Cobrança não encontrada');
    if (cobranca.status === 'pago') throw badRequest('Esta mensalidade já está paga.');
    const pix = await gerarPixCrediario(empresa, Number(cobranca.valor), cobranca.id);
    const cliente = (cobranca.assinaturas_mensalidade as unknown as { clientes: { nome: string; telefone: string } | null } | null)?.clientes;
    res.json({ valor: Number(cobranca.valor), vencimento: cobranca.vencimento, copia_cola: pix.copia_cola, qr_code_url: pix.qr_code_url, cliente_nome: cliente?.nome ?? '', cliente_telefone: cliente?.telefone ?? '' });
  }),
);

router.get(
  '/:slug/financeiro-mensal',
  requireFinanceiro,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const mes = String(req.query.mes ?? new Date().toISOString().slice(0, 7));
    const { data: cobrancas, error } = await db().from('cobrancas_mensalidade').select('id, valor, vencimento, status, pago_em, competencia, assinaturas_mensalidade(clientes(nome), planos_mensalidade(nome))').eq('empresa_id', empresa.id).eq('competencia', mes).order('vencimento');
    if (error) throw error;
    const hoje = new Date().toISOString().slice(0, 10);
    const lista = (cobrancas ?? []).map((c) => ({
      id: c.id, valor: Number(c.valor), vencimento: c.vencimento, status: c.status, pago_em: c.pago_em,
      aluno: (c.assinaturas_mensalidade as unknown as { clientes: { nome: string } | null } | null)?.clientes?.nome ?? '',
      turma: (c.assinaturas_mensalidade as unknown as { planos_mensalidade: { nome: string } | null } | null)?.planos_mensalidade?.nome ?? '',
      situacao: c.status === 'pago' ? 'recebido' : c.vencimento < hoje ? 'atrasado' : 'a_receber',
    }));
    res.json({
      mes,
      recebido: lista.filter((c) => c.situacao === 'recebido').reduce((s, c) => s + c.valor, 0),
      a_receber: lista.filter((c) => c.situacao === 'a_receber').reduce((s, c) => s + c.valor, 0),
      atrasado: lista.filter((c) => c.situacao === 'atrasado').reduce((s, c) => s + c.valor, 0),
      cobrancas: lista,
    });
  }),
);

function exigirVales(empresa: { plano: string }): void {
  if (empresa.plano !== 'completo') {
    throw forbidden('O vale-presente está disponível no plano Completo. Faça upgrade na aba Pagamento.');
  }
}

router.get(
  '/:slug/vales',
  requireAba('servicos'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirVales(empresa);
    const { data, error } = await db().from('vales_presente').select('*').eq('empresa_id', empresa.id).order('criado_em', { ascending: false });
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/vales',
  requireAba('servicos'),
  asyncHandler(async (req, res) => {
    const body = z.object({ valor: z.number().positive().max(100000), comprador_nome: z.string().trim().max(120).optional(), presenteado_nome: z.string().trim().max(120).optional() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirVales(empresa);
    const codigo = `VALE-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Math.floor(1000 + Math.random() * 9000)}`;
    const { data, error } = await db()
      .from('vales_presente')
      .insert({ empresa_id: empresa.id, codigo, valor: body.valor, saldo: body.valor, comprador_nome: body.comprador_nome ?? null, presenteado_nome: body.presenteado_nome ?? null })
      .select('*')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.get(
  '/:slug/financeiro/horarios-pico',
  requireFinanceiro,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const desde = new Date(Date.now() - 90 * 86_400_000).toISOString();
    const { data } = await db()
      .from('agendamentos')
      .select('data_hora_inicio')
      .eq('empresa_id', empresa.id)
      .in('status', ['agendado', 'concluido'])
      .gte('data_hora_inicio', desde);
    const contagem = new Map<string, number>();
    for (const a of data ?? []) {
      const local = new Date(new Date(a.data_hora_inicio).getTime() - 3 * 60 * 60_000);
      const chave = `${local.getUTCDay()}-${String(local.getUTCHours()).padStart(2, '0')}:00`;
      contagem.set(chave, (contagem.get(chave) ?? 0) + 1);
    }
    const dias = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
    const ranking = [...contagem.entries()]
      .map(([chave, total]) => { const [dia, hora] = chave.split('-'); return { dia_semana: dias[Number(dia)], hora, total }; })
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);
    res.json({ ranking });
  }),
);

router.post(
  '/:slug/agenda/:id/usar-pacote',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirPacotes(empresa);
    await exigirAgendamentoProprio(req as never, empresa.id, String(req.params.id));
    try {
      const { usarSessaoPacote } = await import('../services/pacotesService');
      const resultado = await usarSessaoPacote(empresa.id, String(req.params.id));
      res.json({ ok: true, ...resultado });
    } catch (err) {
      throw badRequest(err instanceof Error ? err.message : 'Não foi possível usar o pacote');
    }
  }),
);

router.post(
  '/:slug/agenda/:id/devolver-sinal',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    await exigirAgendamentoProprio(req as never, empresa.id, String(req.params.id));
    const { devolverSinalManual } = await import('../services/sinalService');
    await devolverSinalManual(String(req.params.id));
    res.json({ ok: true });
  }),
);

router.get(
  '/:slug/financeiro/sinais',
  requireAba('financeiro'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { resumoSinais } = await import('../services/sinalService');
    res.json(await resumoSinais(empresa as never));
  }),
);

router.post(
  '/:slug/financeiro/sinais/sacar',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { sacarSinais } = await import('../services/sinalService');
    const valor = await sacarSinais(empresa as never);
    res.json({ ok: true, valor });
  }),
);

/* Cancela este agendamento e todos os próximos do mesmo retorno. */
router.put(
  '/:slug/agenda/:id/cancelar-retorno',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    await exigirAgendamentoProprio(req as never, empresa.id, String(req.params.id));
    const supabase = db();
    let { data: base, error: erroBase } = await supabase
      .from('agendamentos')
      .select('id, cliente_id, profissional_id, servico_id, data_hora_inicio, retorno_id')
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .maybeSingle();
    if (erroBase && /retorno_id/.test(erroBase.message)) {
      ({ data: base, error: erroBase } = await supabase
        .from('agendamentos')
        .select('id, cliente_id, profissional_id, servico_id, data_hora_inicio')
        .eq('id', String(req.params.id))
        .eq('empresa_id', empresa.id)
        .maybeSingle());
    }
    if (erroBase) throw erroBase;
    if (!base) throw notFound('Agendamento não encontrado');
    const agora = new Date().toISOString();
    let query = supabase
      .from('agendamentos')
      .update({ status: 'cancelado', cancelado_motivo: 'retorno_cancelado', cancelado_em: agora })
      .eq('empresa_id', empresa.id)
      .eq('status', 'agendado')
      .gte('data_hora_inicio', base.data_hora_inicio);
    if (base.retorno_id) {
      query = query.eq('retorno_id', base.retorno_id);
    } else {
      // Séries criadas antes do script 28: mesmo cliente/profissional/serviço e mesmo horário.
      query = query.eq('cliente_id', base.cliente_id).eq('profissional_id', base.profissional_id).eq('servico_id', base.servico_id);
    }
    const { data: cancelados, error } = await query.select('id, data_hora_inicio');
    if (error) throw error;
    const ids = (cancelados ?? []).map((c) => c.id);
    if (ids.length > 0) {
      await supabase.from('whatsapp_mensagens').update({ status: 'cancelada' }).in('agendamento_id', ids).eq('status', 'pendente');
    }
    res.json({ cancelados: ids.length });
  }),
);

/* ---------- Lista de espera (plano Completo) ---------- */
function exigirListaEspera(empresa: { plano: string }): void {
  if (!planoDe(empresa.plano).listaEspera) {
    throw forbidden('A lista de espera está disponível no plano Completo. Faça upgrade na aba Pagamento.');
  }
}

router.get(
  '/:slug/lista-espera',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirListaEspera(empresa);
    const { data, error } = await db()
      .from('lista_espera')
      .select('id, data_desejada, status, oferta_inicio, oferta_expira_em, criado_em, clientes(nome, telefone), profissionais(nome), servicos(nome)')
      .eq('empresa_id', empresa.id)
      .in('status', ['aguardando', 'ofertado'])
      .order('criado_em');
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/lista-espera',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        cliente_nome: z.string().trim().min(2),
        cliente_telefone: z.string().trim().min(8),
        profissional_id: z.string().uuid(),
        servico_id: z.string().uuid(),
        data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirListaEspera(empresa);
    const telefone = body.cliente_telefone.replace(/\D/g, '');
    if (telefone.length < 10) throw badRequest('WhatsApp inválido');
    const supabase = db();
    const [{ data: profissional }, { data: servico }] = await Promise.all([
      supabase.from('profissionais').select('id').eq('id', body.profissional_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
      supabase.from('servicos').select('id').eq('id', body.servico_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
    ]);
    if (!profissional) throw notFound('Profissional não encontrado');
    if (!servico) throw notFound('Serviço não encontrado');
    let { data: cliente } = await supabase.from('clientes').select('id').eq('empresa_id', empresa.id).eq('telefone', telefone).maybeSingle();
    if (!cliente) {
      const { data: criado, error } = await supabase.from('clientes').insert({ empresa_id: empresa.id, nome: body.cliente_nome, telefone }).select('id').single();
      if (error) throw error;
      cliente = criado;
    }
    const { data: existente } = await supabase
      .from('lista_espera')
      .select('id')
      .eq('empresa_id', empresa.id)
      .eq('cliente_id', cliente.id)
      .eq('profissional_id', body.profissional_id)
      .eq('servico_id', body.servico_id)
      .eq('data_desejada', body.data)
      .in('status', ['aguardando', 'ofertado'])
      .maybeSingle();
    if (existente) {
      res.status(200).json(existente);
      return;
    }
    const { data: entrada, error } = await supabase
      .from('lista_espera')
      .insert({ empresa_id: empresa.id, cliente_id: cliente.id, profissional_id: body.profissional_id, servico_id: body.servico_id, data_desejada: body.data })
      .select('id, data_desejada, status')
      .single();
    if (error) throw error;
    res.status(201).json(entrada);
  }),
);

router.delete(
  '/:slug/lista-espera/:id',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    exigirListaEspera(empresa);
    const { error } = await db()
      .from('lista_espera')
      .update({ status: 'cancelado', atualizado_em: new Date().toISOString() })
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id);
    if (error) throw error;
    res.json({ ok: true });
  }),
);

/* Marcar/desmarcar pagamento recebido (confirmação manual do Pix). */
router.put(
  '/:slug/agenda/:id/pago',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const body = z.object({ pago: z.boolean() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    await exigirAgendamentoProprio(req as never, empresa.id, String(req.params.id));
    const { data, error } = await db()
      .from('agendamentos')
      .update({ pago: body.pago, pago_em: body.pago ? new Date().toISOString() : null })
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Agendamento não encontrado');
    res.json(data);
  }),
);

async function calcularFinanceiro(empresa: { id: string }, de: string, ate: string, profissionalId: string | null) {
  const inicio = instanteDeDataHora(de, '00:00');
  const fim = adicionarMinutos(instanteDeDataHora(ate, '00:00'), 24 * 60);
  const supabase = db();
  let query = supabase
    .from('agendamentos')
    .select('id, servico_id, profissional_id, data_hora_inicio, preco_cobrado, comissao_valor')
    .eq('empresa_id', empresa.id)
    .eq('status', 'concluido')
    .gte('data_hora_inicio', inicio.toISOString())
    .lt('data_hora_inicio', fim.toISOString());
  if (profissionalId) query = query.eq('profissional_id', profissionalId);
  const { data: concluidos, error } = await query;
  if (error) throw error;

  const servicoIds = [...new Set((concluidos ?? []).map((a) => a.servico_id))];
  let custoPorServico = new Map<string, number>();
  const padraoPorServicoProduto = new Map<string, number>();
  const custoPorProduto = new Map<string, number>();
  if (servicoIds.length > 0) {
    const { data: vinculos, error: vError } = await supabase
      .from('servico_produtos')
      .select('servico_id, produto_id, quantidade, produtos(custo)')
      .in('servico_id', servicoIds);
    if (vError) throw vError;
    for (const v of vinculos ?? []) {
      const custo = Number((v as { produtos?: { custo?: number } }).produtos?.custo ?? 0);
      custoPorServico.set(v.servico_id, (custoPorServico.get(v.servico_id) ?? 0) + custo * Number(v.quantidade));
      padraoPorServicoProduto.set(`${v.servico_id}:${v.produto_id}`, Number(v.quantidade));
      custoPorProduto.set(v.produto_id, custo);
    }
  }
  // Quantidades editadas por atendimento ajustam o custo (script 53).
  const custoPorAgendamento = new Map<string, number>();
  try {
    const agendamentoIds = (concluidos ?? []).map((a) => a.id);
    if (agendamentoIds.length > 0) {
      const { data: editados, error: eError } = await supabase.from('agendamento_produtos').select('agendamento_id, produto_id, quantidade').in('agendamento_id', agendamentoIds);
      if (!eError) {
        const servicoDoAgendamento = new Map((concluidos ?? []).map((a) => [a.id, a.servico_id]));
        for (const e of editados ?? []) {
          const servicoId = servicoDoAgendamento.get(e.agendamento_id);
          const padrao = padraoPorServicoProduto.get(`${servicoId}:${e.produto_id}`) ?? 0;
          const custoUnit = custoPorProduto.get(e.produto_id) ?? 0;
          custoPorAgendamento.set(e.agendamento_id, (custoPorAgendamento.get(e.agendamento_id) ?? 0) + (Number(e.quantidade) - padrao) * custoUnit);
        }
      }
    }
  } catch { /* tabela ainda não criada */ }

  let receita = 0;
  let custoProdutos = 0;
  let comissao = 0;
  const porDia = new Map<string, { servicos: number; receita: number; custo_produtos: number; comissao: number; custo_whatsapp: number; taxa_cartao: number; lucro: number }>();
  for (const a of concluidos ?? []) {
    const preco = Number(a.preco_cobrado ?? 0);
    const custo = (custoPorServico.get(a.servico_id) ?? 0) + (custoPorAgendamento.get(a.id) ?? 0);
    const com = Number(a.comissao_valor ?? 0);
    receita += preco;
    custoProdutos += custo;
    comissao += com;
    const dia = new Date(new Date(a.data_hora_inicio).getTime() - 3 * 60 * 60_000).toISOString().slice(0, 10);
    const atual = porDia.get(dia) ?? { servicos: 0, receita: 0, custo_produtos: 0, comissao: 0, custo_whatsapp: 0, taxa_cartao: 0, lucro: 0 };
    atual.servicos += 1;
    atual.receita += preco;
    atual.custo_produtos += custo;
    atual.comissao += com;
    porDia.set(dia, atual);
  }

  const receitaServicos = receita;
  // WhatsApp é despesa operacional da empresa: entra no lucro
  // pelo fechamento mensal (só mensagens entregues; a franquia
  // de 1.000 grátis conta por mês calendário).
  let custoWhatsapp = 0;
  try {
    const fechamentoPeriodo = await custoWhatsappPeriodo(empresa.id, inicio, fim, profissionalId);
    custoWhatsapp = fechamentoPeriodo.custo_whatsapp;
    for (const [dia, custoDia] of fechamentoPeriodo.por_dia) {
      const atual = porDia.get(dia) ?? { servicos: 0, receita: 0, custo_produtos: 0, comissao: 0, custo_whatsapp: 0, taxa_cartao: 0, lucro: 0 };
      atual.custo_whatsapp += custoDia;
      porDia.set(dia, atual);
    }
  } catch {
    custoWhatsapp = 0; // fechamento indisponível (ex.: script 05 não rodado)
  }
  // Comandas fechadas: receita e custo dos produtos vendidos.
  let receitaCartao = 0;
  const cartaoPorDia = new Map<string, number>();
  let receitaComandas = 0;
  let receitaComandasServicos = 0;
  let receitaComandasProdutos = 0;
  try {
    const { data: comandasFechadas } = await supabase
      .from('comandas')
      .select('*, comanda_itens(tipo, valor_unitario, custo_unitario, quantidade)')
      .eq('empresa_id', empresa.id)
      .eq('status', 'fechada')
      .gte('fechado_em', inicio.toISOString())
      .lt('fechado_em', fim.toISOString());
    for (const c of comandasFechadas ?? []) {
      const total = Number(c.total ?? 0);
      const itensC = ((c.comanda_itens as Array<{ tipo?: string | null; valor_unitario: number; custo_unitario: number; quantidade: number }> | null) ?? []);
      const custoItens = itensC.reduce((soma, i) => soma + Number(i.custo_unitario) * Number(i.quantidade), 0);
      const divisao = dividirComanda(itensC, Number((c as { desconto?: number }).desconto ?? 0), Number((c as { desconto_produtos?: number }).desconto_produtos ?? 0), !('desconto_produtos' in (c as Record<string, unknown>)));
      receitaComandasServicos += divisao.servicos;
      receitaComandasProdutos += divisao.produtos;
      receitaComandas += total;
      custoProdutos += custoItens;
      if (c.forma_pagamento === 'cartao') { receitaCartao += total; const diaCartao = new Date(new Date(c.fechado_em).getTime() - 3 * 60 * 60_000).toISOString().slice(0, 10); cartaoPorDia.set(diaCartao, (cartaoPorDia.get(diaCartao) ?? 0) + total); }
      const dia = new Date(new Date(c.fechado_em).getTime() - 3 * 60 * 60_000).toISOString().slice(0, 10);
      const atual = porDia.get(dia) ?? { servicos: 0, receita: 0, custo_produtos: 0, comissao: 0, custo_whatsapp: 0, taxa_cartao: 0, lucro: 0 };
      atual.receita += total;
      atual.custo_produtos += custoItens;
      porDia.set(dia, atual);
    }
    receita += receitaComandas;
  } catch {
    receitaComandas = 0;
  }
  // Mensalidades pagas no período.
  let receitaMensalidades = 0;
  try {
    const { data: cobrancasPagas } = await supabase
      .from('cobrancas_mensalidade')
      .select('valor, pago_em')
      .eq('empresa_id', empresa.id)
      .eq('status', 'pago')
      .gte('pago_em', inicio.toISOString())
      .lt('pago_em', fim.toISOString());
    for (const c of cobrancasPagas ?? []) {
      receitaMensalidades += Number(c.valor ?? 0);
      const dia = new Date(new Date(c.pago_em).getTime() - 3 * 60 * 60_000).toISOString().slice(0, 10);
      const atual = porDia.get(dia) ?? { servicos: 0, receita: 0, custo_produtos: 0, comissao: 0, custo_whatsapp: 0, taxa_cartao: 0, lucro: 0 };
      atual.receita += Number(c.valor ?? 0);
      porDia.set(dia, atual);
    }
    receita += receitaMensalidades;
  } catch {
    receitaMensalidades = 0;
  }
  // Pacotes: a receita entra na venda (o uso zera o preço do
  // agendamento, então não conta duas vezes).
  let receitaPacotes = 0;
  try {
    const { data: vendidos } = await supabase
      .from('pacotes_clientes')
      .select('preco_pago, comprado_em')
      .eq('empresa_id', empresa.id)
      .gte('comprado_em', inicio.toISOString())
      .lt('comprado_em', fim.toISOString());
    for (const v of vendidos ?? []) {
      const valor = Number(v.preco_pago ?? 0);
      receitaPacotes += valor;
      const dia = new Date(new Date(v.comprado_em).getTime() - 3 * 60 * 60_000).toISOString().slice(0, 10);
      const atual = porDia.get(dia) ?? { servicos: 0, receita: 0, custo_produtos: 0, comissao: 0, custo_whatsapp: 0, taxa_cartao: 0, lucro: 0 };
      atual.receita += valor;
      porDia.set(dia, atual);
    }
    receita += receitaPacotes;
  } catch {
    receitaPacotes = 0;
  }
  // Reservas de produtos pagas no período (venda pelo link).
  // Crediário entra pelas parcelas pagas (abaixo), não pela reserva.
  let receitaReservas = 0;
  try {
    const { data: reservasPagas } = await supabase
      .from('produto_reservas')
      .select('id, total, pago_em, forma_pagamento')
      .eq('empresa_id', empresa.id)
      .neq('forma_pagamento', 'crediario')
      .in('status', ['pago', 'entregue'])
      .gte('pago_em', inicio.toISOString())
      .lt('pago_em', fim.toISOString());
    if ((reservasPagas ?? []).length > 0) {
      const { data: itensReservas } = await supabase.from('produto_reserva_itens').select('reserva_id, quantidade, custo_unitario').in('reserva_id', (reservasPagas ?? []).map((r) => r.id));
      const custoPorReserva = new Map<string, number>();
      for (const item of itensReservas ?? []) custoPorReserva.set(item.reserva_id, (custoPorReserva.get(item.reserva_id) ?? 0) + Number(item.quantidade) * Number(item.custo_unitario ?? 0));
      for (const r of reservasPagas ?? []) {
        const custoReserva = custoPorReserva.get(r.id) ?? 0;
        receitaReservas += Number(r.total ?? 0);
        custoProdutos += custoReserva;
        if (r.forma_pagamento === 'cartao') { receitaCartao += Number(r.total ?? 0); const diaCartao = new Date(new Date(r.pago_em).getTime() - 3 * 60 * 60_000).toISOString().slice(0, 10); cartaoPorDia.set(diaCartao, (cartaoPorDia.get(diaCartao) ?? 0) + Number(r.total ?? 0)); }
        const dia = new Date(new Date(r.pago_em).getTime() - 3 * 60 * 60_000).toISOString().slice(0, 10);
        const atual = porDia.get(dia) ?? { servicos: 0, receita: 0, custo_produtos: 0, comissao: 0, custo_whatsapp: 0, taxa_cartao: 0, lucro: 0 };
        atual.receita += Number(r.total ?? 0);
        atual.custo_produtos += custoReserva;
        porDia.set(dia, atual);
      }
    }
    receita += receitaReservas;
  } catch {
    receitaReservas = 0;
  }
  // Crediário: receita e custo proporcionais às parcelas pagas.
  let receitaParcelas = 0;
  try {
    const { data: parcelasPagas } = await supabase
      .from('produto_parcelas')
      .select('valor, pago_em, reserva_id')
      .eq('status', 'pago')
      .gte('pago_em', inicio.toISOString())
      .lt('pago_em', fim.toISOString());
    const reservaIds = [...new Set((parcelasPagas ?? []).map((p) => p.reserva_id))];
    if (reservaIds.length > 0) {
      const { data: reservas } = await supabase.from('produto_reservas').select('id, total').eq('empresa_id', empresa.id).in('id', reservaIds);
      const { data: itens } = await supabase.from('produto_reserva_itens').select('reserva_id, quantidade, custo_unitario').in('reserva_id', reservaIds);
      const totalPorReserva = new Map((reservas ?? []).map((r) => [r.id, Number(r.total ?? 0)]));
      const custoPorReserva = new Map<string, number>();
      for (const item of itens ?? []) custoPorReserva.set(item.reserva_id, (custoPorReserva.get(item.reserva_id) ?? 0) + Number(item.quantidade) * Number(item.custo_unitario ?? 0));
      for (const p of parcelasPagas ?? []) {
        if (!totalPorReserva.has(p.reserva_id)) continue;
        const totalReserva = totalPorReserva.get(p.reserva_id) ?? 0;
        const proporcao = totalReserva > 0 ? Number(p.valor) / totalReserva : 0;
        const custoParcela = (custoPorReserva.get(p.reserva_id) ?? 0) * proporcao;
        receita += Number(p.valor);
        receitaParcelas += Number(p.valor);
        custoProdutos += custoParcela;
        const dia = new Date(new Date(p.pago_em).getTime() - 3 * 60 * 60_000).toISOString().slice(0, 10);
        const atual = porDia.get(dia) ?? { servicos: 0, receita: 0, custo_produtos: 0, comissao: 0, custo_whatsapp: 0, taxa_cartao: 0, lucro: 0 };
        atual.receita += Number(p.valor);
        atual.custo_produtos += custoParcela;
        porDia.set(dia, atual);
      }
    }
  } catch { /* crediário ainda não ativo */ }
  // Despesas pagas no período (contas a pagar) entram no lucro.
  let totalDespesas = 0;
  const despesasPorCategoria: Record<string, number> = {};
  const despesasPorDia = new Map<string, number>();
  try {
    const { data: despesasPagas } = await supabase
      .from('despesas')
      .select('valor, categoria, pago_em')
      .eq('empresa_id', empresa.id)
      .eq('pago', true)
      .gte('pago_em', de)
      .lte('pago_em', ate);
    for (const d of despesasPagas ?? []) {
      totalDespesas += Number(d.valor ?? 0);
      despesasPorCategoria[d.categoria] = (despesasPorCategoria[d.categoria] ?? 0) + Number(d.valor ?? 0);
      despesasPorDia.set(String(d.pago_em), (despesasPorDia.get(String(d.pago_em)) ?? 0) + Number(d.valor ?? 0));
      if (!porDia.has(String(d.pago_em))) porDia.set(String(d.pago_em), { servicos: 0, receita: 0, custo_produtos: 0, comissao: 0, custo_whatsapp: 0, taxa_cartao: 0, lucro: 0 });
    }
  } catch { /* despesas ainda não ativas */ }
  // Taxa da maquininha: percentual sobre o que entrou no cartão.
  let taxaCartaoPct = 0;
  try {
    const { data: empTaxa } = await supabase.from('empresas').select('taxa_cartao_pct').eq('id', empresa.id).maybeSingle();
    taxaCartaoPct = Number((empTaxa as { taxa_cartao_pct?: number } | null)?.taxa_cartao_pct ?? 0);
  } catch { taxaCartaoPct = 0; }
  let custoTaxaCartao = 0;
  if (taxaCartaoPct > 0) {
    custoTaxaCartao = (receitaCartao * taxaCartaoPct) / 100;
    for (const [dia, valorCartao] of cartaoPorDia.entries()) {
      const atual = porDia.get(dia) ?? { servicos: 0, receita: 0, custo_produtos: 0, comissao: 0, custo_whatsapp: 0, taxa_cartao: 0, lucro: 0 };
      atual.taxa_cartao += (valorCartao * taxaCartaoPct) / 100;
      porDia.set(dia, atual);
    }
  }
  for (const [dia, valores] of porDia.entries()) {
    valores.lucro = valores.receita - valores.custo_produtos - valores.comissao - valores.custo_whatsapp - valores.taxa_cartao - (despesasPorDia.get(dia) ?? 0);
  }

  return {
    concluidosQtd: (concluidos ?? []).length,
    receita, receitaServicos, receitaComandas, receitaComandasServicos, receitaComandasProdutos, receitaPacotes, receitaMensalidades,
    receitaReservas, receitaParcelas, custoProdutos, comissao, custoWhatsapp,
    totalDespesas, despesasPorCategoria, porDia,
    receitaCartao, custoTaxaCartao, taxaCartaoPct,
  };
}

/* ---------- Financeiro (só concluídos) ---------- */
router.get(
  '/:slug/financeiro',
  requireFinanceiro,
  asyncHandler(async (req, res) => {
    const de = String(req.query.de ?? '');
    const ate = String(req.query.ate ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate)) throw badRequest('Informe de=YYYY-MM-DD e ate=YYYY-MM-DD');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (empresa.tipo !== 'loja' && !planoDe(empresa.plano).financeiro) {
      throw forbidden('O Financeiro está disponível nos planos Intermediário e Completo. Faça upgrade na aba Pagamento.');
    }
    const profissionalId = filtroProfissional(req as never);
    const r = await calcularFinanceiro(empresa as never, de, ate, profissionalId);
    const { receita, receitaPacotes, receitaComandas, receitaMensalidades, custoProdutos, comissao, custoWhatsapp, totalDespesas, despesasPorCategoria, porDia } = r;
    res.json({
      periodo: { de, ate },
      total: {
        servicos_concluidos: r.concluidosQtd,
        receita,
        receita_pacotes: receitaPacotes,
        receita_comandas: receitaComandas,
        receita_mensalidades: receitaMensalidades,
        custo_produtos: custoProdutos,
        comissao,
        custo_whatsapp: custoWhatsapp,
        taxa_cartao_pct: r.taxaCartaoPct,
        receita_cartao: r.receitaCartao,
        custo_taxa_cartao: r.custoTaxaCartao,
        despesas: totalDespesas,
        despesas_por_categoria: despesasPorCategoria,
        lucro: receita - custoProdutos - comissao - custoWhatsapp - r.custoTaxaCartao - totalDespesas,
      },
      por_dia: [...porDia.entries()].map(([dia, valores]) => ({ dia, ...valores })).sort((a, b) => a.dia.localeCompare(b.dia)),
    });
  }),
);

/* ---------- Despesas, contas a pagar e demonstrativo ---------- */

// Gera as instâncias do mês para despesas recorrentes (modelo = linha
// com recorrente=true e origem_id nulo).
async function gerarDespesasRecorrentesDoMes(empresaId: string, mes: string) {
  const supabase = db();
  const [ano, mesNum] = mes.split('-').map(Number);
  const inicioMes = `${mes}-01`;
  const ultimoDia = new Date(Date.UTC(ano, mesNum, 0)).getUTCDate();
  const fimMes = `${mes}-${String(ultimoDia).padStart(2, '0')}`;
  const { data: modelos } = await supabase
    .from('despesas')
    .select('id, descricao, categoria, valor, vencimento')
    .eq('empresa_id', empresaId)
    .eq('recorrente', true)
    .is('origem_id', null)
    .lte('vencimento', fimMes);
  for (const modelo of modelos ?? []) {
    const dia = Math.min(Number(String(modelo.vencimento).slice(8, 10)), ultimoDia);
    const vencimento = `${mes}-${String(dia).padStart(2, '0')}`;
    const { data: existe } = await supabase
      .from('despesas')
      .select('id')
      .eq('empresa_id', empresaId)
      .or(`id.eq.${modelo.id},origem_id.eq.${modelo.id}`)
      .gte('vencimento', inicioMes)
      .lte('vencimento', fimMes)
      .limit(1);
    if (!existe || existe.length === 0) {
      await supabase.from('despesas').insert({
        empresa_id: empresaId,
        descricao: modelo.descricao,
        categoria: modelo.categoria,
        valor: modelo.valor,
        vencimento,
        recorrente: false,
        origem_id: modelo.id,
      });
    }
  }
}

router.get(
  '/:slug/despesas',
  requireFinanceiro,
  asyncHandler(async (req, res) => {
    const mes = String(req.query.mes ?? '');
    if (!/^\d{4}-\d{2}$/.test(mes)) throw badRequest('Informe mes=YYYY-MM');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (empresa.tipo !== 'loja' && !planoDe(empresa.plano).financeiro) throw forbidden('O Financeiro está disponível nos planos Intermediário e Completo. Faça upgrade na aba Pagamento.');
    await gerarDespesasRecorrentesDoMes(empresa.id, mes).catch(() => undefined);
    const [ano, mesNum] = mes.split('-').map(Number);
    const ultimoDia = new Date(Date.UTC(ano, mesNum, 0)).getUTCDate();
    const { data, error } = await db()
      .from('despesas')
      .select('*')
      .eq('empresa_id', empresa.id)
      .gte('vencimento', `${mes}-01`)
      .lte('vencimento', `${mes}-${String(ultimoDia).padStart(2, '0')}`)
      .order('vencimento', { ascending: true });
    if (error) throw error;
    res.json({ despesas: data ?? [] });
  }),
);

const despesaSchema = z.object({
  descricao: z.string().min(1).max(120),
  categoria: z.string().min(1).max(60).default('Outros'),
  valor: z.number().min(0),
  vencimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recorrente: z.boolean().default(false),
  pago: z.boolean().default(false),
});

router.post(
  '/:slug/despesas',
  requireFinanceiro,
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = despesaSchema.parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (empresa.tipo !== 'loja' && !planoDe(empresa.plano).financeiro) throw forbidden('O Financeiro está disponível nos planos Intermediário e Completo. Faça upgrade na aba Pagamento.');
    const { data, error } = await db()
      .from('despesas')
      .insert({
        empresa_id: empresa.id,
        descricao: body.descricao,
        categoria: body.categoria,
        valor: body.valor,
        vencimento: body.vencimento,
        recorrente: body.recorrente,
        pago: body.pago,
        pago_em: body.pago ? body.vencimento : null,
      })
      .select('*')
      .maybeSingle();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

router.put(
  '/:slug/despesas/:id',
  requireFinanceiro,
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        descricao: z.string().min(1).max(120).optional(),
        categoria: z.string().min(1).max(60).optional(),
        valor: z.number().min(0).optional(),
        vencimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        pago: z.boolean().optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const supabase = db();
    const { data: atual } = await supabase.from('despesas').select('id, pago_em').eq('id', String(req.params.id)).eq('empresa_id', empresa.id).maybeSingle();
    if (!atual) throw notFound('Despesa não encontrada');
    const hoje = new Date(Date.now() - 3 * 60 * 60_000).toISOString().slice(0, 10);
    const { data, error } = await supabase
      .from('despesas')
      .update({
        ...(body.descricao !== undefined ? { descricao: body.descricao } : {}),
        ...(body.categoria !== undefined ? { categoria: body.categoria } : {}),
        ...(body.valor !== undefined ? { valor: body.valor } : {}),
        ...(body.vencimento !== undefined ? { vencimento: body.vencimento } : {}),
        ...(body.pago !== undefined ? { pago: body.pago, pago_em: body.pago ? hoje : null } : {}),
      })
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    res.json(data);
  }),
);

router.delete(
  '/:slug/despesas/:id',
  requireFinanceiro,
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db().from('despesas').delete().eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    if (error) throw error;
    res.json({ ok: true });
  }),
);

router.get(
  '/:slug/financeiro/demonstrativo',
  requireFinanceiro,
  asyncHandler(async (req, res) => {
    const mes = String(req.query.mes ?? '');
    if (!/^\d{4}-\d{2}$/.test(mes)) throw badRequest('Informe mes=YYYY-MM');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (empresa.tipo !== 'loja' && !planoDe(empresa.plano).financeiro) throw forbidden('O Financeiro está disponível nos planos Intermediário e Completo. Faça upgrade na aba Pagamento.');
    const [ano, mesNum] = mes.split('-').map(Number);
    const ultimoDia = new Date(Date.UTC(ano, mesNum, 0)).getUTCDate();
    const de = `${mes}-01`;
    const ate = `${mes}-${String(ultimoDia).padStart(2, '0')}`;
    const r = await calcularFinanceiro(empresa as never, de, ate, null);
    const supabase = db();
    // A receber: parcelas de crediário pendentes + reservas aguardando confirmação.
    let aReceber = 0;
    try {
      const { data: reservas } = await supabase.from('produto_reservas').select('id, total, status, forma_pagamento').eq('empresa_id', empresa.id).in('status', ['reservado', 'entregue']);
      const crediarioIds = (reservas ?? []).filter((x) => x.forma_pagamento === 'crediario').map((x) => x.id);
      aReceber += (reservas ?? []).filter((x) => x.status === 'reservado' && x.forma_pagamento !== 'crediario').reduce((soma, x) => soma + Number(x.total ?? 0), 0);
      if (crediarioIds.length > 0) {
        const { data: pendentes } = await supabase.from('produto_parcelas').select('valor').in('reserva_id', crediarioIds).eq('status', 'pendente');
        aReceber += (pendentes ?? []).reduce((soma, p) => soma + Number(p.valor ?? 0), 0);
      }
    } catch { /* sem crediário ainda */ }
    // A pagar: despesas pendentes vencendo no mês.
    let aPagar = 0;
    try {
      await gerarDespesasRecorrentesDoMes(empresa.id, mes).catch(() => undefined);
      const { data: pendentes } = await supabase.from('despesas').select('valor').eq('empresa_id', empresa.id).eq('pago', false).gte('vencimento', de).lte('vencimento', ate);
      aPagar = (pendentes ?? []).reduce((soma, d) => soma + Number(d.valor ?? 0), 0);
    } catch { /* sem despesas ainda */ }
    const receitas = {
      servicos: r.receitaServicos + r.receitaComandasServicos,
      produtos: r.receitaComandasProdutos + r.receitaReservas + r.receitaParcelas,
      comandas: r.receitaComandas,
      produtos_link: r.receitaReservas + r.receitaParcelas,
      pacotes: r.receitaPacotes,
      mensalidades: r.receitaMensalidades,
    };
    const receitaTotal = receitas.servicos + receitas.produtos + receitas.pacotes + receitas.mensalidades;
    const custos = {
      produtos: r.custoProdutos,
      comissoes: r.comissao,
      whatsapp: r.custoWhatsapp,
      taxa_cartao: r.custoTaxaCartao,
    };
    const custosTotal = Object.values(custos).reduce((soma, v) => soma + v, 0);
    res.json({
      mes,
      receitas,
      receita_total: receitaTotal,
      custos,
      custos_total: custosTotal,
      despesas_por_categoria: r.despesasPorCategoria,
      despesas_total: r.totalDespesas,
      resultado: receitaTotal - custosTotal - r.totalDespesas,
      a_receber: aReceber,
      a_pagar: aPagar,
      servicos_concluidos: r.concluidosQtd,
      taxa_cartao_pct: r.taxaCartaoPct,
      ticket_medio: r.concluidosQtd > 0 ? receitaTotal / r.concluidosQtd : 0,
    });
  }),
);

router.put(
  '/:slug/taxa-cartao',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z.object({ taxa_cartao_pct: z.number().min(0).max(30) }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db().from('empresas').update({ taxa_cartao_pct: body.taxa_cartao_pct }).eq('id', empresa.id);
    if (error) throw badRequest('Não consegui salvar a taxa agora. Tente de novo em instantes.');
    res.json({ ok: true, taxa_cartao_pct: body.taxa_cartao_pct });
  }),
);

router.get(
  '/:slug/financeiro/indicadores',
  requireFinanceiro,
  asyncHandler(async (req, res) => {
    const mes = String(req.query.mes ?? '');
    if (!/^\d{4}-\d{2}$/.test(mes)) throw badRequest('Informe mes=YYYY-MM');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (empresa.tipo !== 'loja' && !planoDe(empresa.plano).financeiro) throw forbidden('O Financeiro está disponível nos planos Intermediário e Completo. Faça upgrade na aba Pagamento.');
    const supabase = db();
    const [ano, mesNum] = mes.split('-').map(Number);
    const ultimoDia = new Date(Date.UTC(ano, mesNum, 0)).getUTCDate();
    const de = `${mes}-01`;
    const ate = `${mes}-${String(ultimoDia).padStart(2, '0')}`;
    const inicio = instanteDeDataHora(de, '00:00');
    const fim = adicionarMinutos(instanteDeDataHora(ate, '00:00'), 24 * 60);

    const { data: concluidos } = await supabase
      .from('agendamentos')
      .select('servico_id, profissional_id, cliente_id, data_hora_inicio, preco_cobrado, servicos(nome), profissionais(nome), clientes(nome)')
      .eq('empresa_id', empresa.id)
      .eq('status', 'concluido')
      .gte('data_hora_inicio', inicio.toISOString())
      .lt('data_hora_inicio', fim.toISOString());
    const lista = concluidos ?? [];

    const porServico = new Map<string, { nome: string; quantidade: number; receita: number }>();
    const porProfissional = new Map<string, { nome: string; quantidade: number; receita: number }>();
    const porCliente = new Map<string, { nome: string; visitas: number; gasto: number }>();
    const diasSemana = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'].map((nome) => ({ nome, atendimentos: 0, receita: 0 }));
    for (const a of lista) {
      const preco = Number(a.preco_cobrado ?? 0);
      const nomeServico = (a.servicos as unknown as { nome: string } | null)?.nome ?? 'Serviço';
      const sv = porServico.get(a.servico_id) ?? { nome: nomeServico, quantidade: 0, receita: 0 };
      sv.quantidade += 1; sv.receita += preco; porServico.set(a.servico_id, sv);
      const nomeProf = (a.profissionais as unknown as { nome: string } | null)?.nome ?? 'Profissional';
      const pf = porProfissional.get(a.profissional_id) ?? { nome: nomeProf, quantidade: 0, receita: 0 };
      pf.quantidade += 1; pf.receita += preco; porProfissional.set(a.profissional_id, pf);
      const nomeCliente = (a.clientes as unknown as { nome: string } | null)?.nome ?? 'Cliente';
      const cl = porCliente.get(a.cliente_id) ?? { nome: nomeCliente, visitas: 0, gasto: 0 };
      cl.visitas += 1; cl.gasto += preco; porCliente.set(a.cliente_id, cl);
      const diaSemana = new Date(new Date(a.data_hora_inicio).getTime() - 3 * 60 * 60_000).getUTCDay();
      diasSemana[diaSemana].atendimentos += 1;
      diasSemana[diaSemana].receita += preco;
    }

    // Produtos que mais saem: comandas fechadas + reservas do link pagas.
    const porProduto = new Map<string, { nome: string; quantidade: number; receita: number; custo: number }>();
    try {
      const { data: comandas } = await supabase
        .from('comandas')
        .select('comanda_itens(descricao, quantidade, valor_unitario, custo_unitario, produto_id)')
        .eq('empresa_id', empresa.id)
        .eq('status', 'fechada')
        .gte('fechado_em', inicio.toISOString())
        .lt('fechado_em', fim.toISOString());
      for (const c of comandas ?? []) {
        for (const item of (c.comanda_itens as Array<{ descricao: string; quantidade: number; valor_unitario: number; custo_unitario: number; produto_id: string | null }> | null) ?? []) {
          if (!item.produto_id) continue;
          const atual = porProduto.get(item.descricao) ?? { nome: item.descricao, quantidade: 0, receita: 0, custo: 0 };
          atual.quantidade += Number(item.quantidade);
          atual.receita += Number(item.valor_unitario) * Number(item.quantidade);
          atual.custo += Number(item.custo_unitario ?? 0) * Number(item.quantidade);
          porProduto.set(item.descricao, atual);
        }
      }
      const { data: reservas } = await supabase
        .from('produto_reservas')
        .select('id')
        .eq('empresa_id', empresa.id)
        .in('status', ['pago', 'entregue'])
        .gte('pago_em', inicio.toISOString())
        .lt('pago_em', fim.toISOString());
      if ((reservas ?? []).length > 0) {
        const { data: itens } = await supabase.from('produto_reserva_itens').select('nome, quantidade, valor_unitario, custo_unitario').in('reserva_id', (reservas ?? []).map((r) => r.id));
        for (const item of itens ?? []) {
          const atual = porProduto.get(item.nome) ?? { nome: item.nome, quantidade: 0, receita: 0, custo: 0 };
          atual.quantidade += Number(item.quantidade);
          atual.receita += Number(item.valor_unitario ?? 0) * Number(item.quantidade);
          atual.custo += Number(item.custo_unitario ?? 0) * Number(item.quantidade);
          porProduto.set(item.nome, atual);
        }
      }
    } catch { /* produtos ainda não ativos */ }

    // Faltas e cancelamentos no mês.
    const { data: todosStatus } = await supabase
      .from('agendamentos')
      .select('status')
      .eq('empresa_id', empresa.id)
      .gte('data_hora_inicio', inicio.toISOString())
      .lt('data_hora_inicio', fim.toISOString());
    const totalAgendamentos = (todosStatus ?? []).length;
    const faltas = (todosStatus ?? []).filter((a) => a.status === 'faltou').length;
    const cancelamentos = (todosStatus ?? []).filter((a) => a.status === 'cancelado').length;

    res.json({
      mes,
      servicos_top: [...porServico.values()].sort((a, b) => b.quantidade - a.quantidade).slice(0, 5),
      produtos_top: [...porProduto.values()].map((p) => ({ ...p, lucro: p.receita - p.custo })).sort((a, b) => b.quantidade - a.quantidade).slice(0, 5),
      dias_semana: diasSemana,
      profissionais: [...porProfissional.values()].sort((a, b) => b.receita - a.receita),
      clientes_top: [...porCliente.values()].sort((a, b) => b.gasto - a.gasto).slice(0, 5),
      faltas: { total: totalAgendamentos, faltas, cancelamentos, taxa_faltas: totalAgendamentos > 0 ? (faltas / totalAgendamentos) * 100 : 0, taxa_cancelamentos: totalAgendamentos > 0 ? (cancelamentos / totalAgendamentos) * 100 : 0 },
    });
  }),
);

router.get(
  '/:slug/clientes/:id/gastos',
  requireAba('agenda'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const supabase = db();
    const clienteId = String(req.params.id);
    const { data: cliente } = await supabase.from('clientes').select('id, telefone').eq('id', clienteId).eq('empresa_id', empresa.id).maybeSingle();
    if (!cliente) throw notFound('Cliente não encontrado');
    const { data: concluidos } = await supabase
      .from('agendamentos')
      .select('preco_cobrado, data_hora_inicio')
      .eq('empresa_id', empresa.id)
      .eq('cliente_id', clienteId)
      .eq('status', 'concluido')
      .order('data_hora_inicio', { ascending: false });
    let totalGasto = (concluidos ?? []).reduce((soma, a) => soma + Number(a.preco_cobrado ?? 0), 0);
    const visitas = (concluidos ?? []).length;
    const ultimaVisita = (concluidos ?? [])[0]?.data_hora_inicio ?? null;
    try {
      const { data: reservas } = await supabase
        .from('produto_reservas')
        .select('total')
        .eq('empresa_id', empresa.id)
        .eq('cliente_telefone', cliente.telefone)
        .in('status', ['pago', 'entregue']);
      totalGasto += (reservas ?? []).reduce((soma, r) => soma + Number(r.total ?? 0), 0);
    } catch { /* sem reservas */ }
    res.json({ total_gasto: totalGasto, visitas, ultima_visita: ultimaVisita });
  }),
);

/* ---------- Perfil da empresa ---------- */
router.get(
  '/:slug/empresa',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    res.json(empresa);
  }),
);

router.put(
  '/:slug/empresa',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome_exibicao: z.string().trim().min(1).optional(),
        imagem_url: z.string().nullable().optional(),
        cor_primaria: z.string().nullable().optional(),
        cor_secundaria: z.string().nullable().optional(),
        pix_qr_code_url: z.string().nullable().optional(),
        pix_copia_cola: z.string().nullable().optional(),
        pix_chave: z.string().trim().max(77, 'Chave Pix muito longa').nullable().optional(),
        pix_nome_recebedor: z.string().trim().max(60).nullable().optional(),
        pix_cidade: z.string().trim().max(30).nullable().optional(),
        whatsapp_telefone: z.string().nullable().optional(),
        whatsapp_modo: z.enum(['link', 'perguntar']).optional(),
        lembrete_1_dia_ativo: z.boolean().optional(),
        lembrete_manha_ativo: z.boolean().optional(),
        sinal_ativo: z.boolean().optional(),
        sinal_tipo: z.enum(['fixo', 'percentual']).optional(),
        sinal_valor: z.number().min(0).max(100000).optional(),
        sinal_prazo_min: z.number().int().min(5).max(60).optional(),
        sinal_devolucao_horas: z.number().int().min(0).max(168).optional(),
        aniversario_ativo: z.boolean().optional(),
        retorno_ativo: z.boolean().optional(),
        retorno_dias: z.number().int().min(7).max(365).optional(),
        avaliacao_ativo: z.boolean().optional(),
        avaliacao_horas_apos: z.number().int().min(1).max(72).optional(),
        google_avaliacao_url: z.string().trim().max(500).nullable().optional(),
        aniversario_frase: z.string().trim().max(300).nullable().optional(),
        endereco: z.string().trim().max(300).nullable().optional(),
        retorno_frase: z.string().trim().max(300).nullable().optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (
      !planoDe(empresa.plano).lembretesWhatsapp &&
      (body.lembrete_1_dia_ativo === true || body.lembrete_manha_ativo === true ||
        body.aniversario_ativo === true || body.retorno_ativo === true || body.avaliacao_ativo === true)
    ) {
      throw forbidden('Lembretes de WhatsApp não estão incluídos no plano Básico. Faça upgrade para o Intermediário ou Completo.');
    }
    if (body.sinal_ativo === true) {
      if (!planoDe(empresa.plano).sinalPix) {
        throw forbidden('O sinal via Pix com confirmação automática está nos planos Intermediário e Completo. Faça upgrade para ativar.');
      }
      const chavePix = body.pix_chave ?? empresa.pix_chave;
      if (!chavePix) throw badRequest('Cadastre a chave Pix acima para ativar o sinal: é nela que o sinal é recebido.');
      const tipo = body.sinal_tipo ?? (empresa as { sinal_tipo?: string }).sinal_tipo ?? 'fixo';
      const valor = body.sinal_valor ?? Number((empresa as { sinal_valor?: number }).sinal_valor ?? 15);
      if (tipo === 'fixo' && valor < 5) throw badRequest('O sinal fixo mínimo é R$ 5,00.');
      if (tipo === 'percentual' && (valor < 5 || valor > 100)) throw badRequest('O sinal em percentual deve ficar entre 5% e 100%.');
    }
    if (body.sinal_ativo === true) {
      if (!planoDe(empresa.plano).sinalPix) {
        throw forbidden('O sinal via Pix com confirmação automática está nos planos Intermediário e Completo. Faça upgrade para ativar.');
      }
      const chavePix = body.pix_chave ?? empresa.pix_chave;
      if (!chavePix) throw badRequest('Cadastre a chave Pix acima para ativar o sinal: é nela que o sinal é recebido.');
      const tipo = body.sinal_tipo ?? (empresa as { sinal_tipo?: string }).sinal_tipo ?? 'fixo';
      const valor = body.sinal_valor ?? Number((empresa as { sinal_valor?: number }).sinal_valor ?? 15);
      if (tipo === 'fixo' && valor < 5) throw badRequest('O sinal fixo mínimo é R$ 5,00.');
      if (tipo === 'percentual' && (valor < 5 || valor > 100)) throw badRequest('O sinal em percentual deve ficar entre 5% e 100%.');
    }
    if ((empresa as { demo?: boolean }).demo) {
      const fixos: [string, unknown][] = [
        ['pix_chave', empresa.pix_chave ?? null], ['pix_copia_cola', empresa.pix_copia_cola ?? null],
        ['pix_qr_code_url', empresa.pix_qr_code_url ?? null], ['pix_nome_recebedor', empresa.pix_nome_recebedor ?? null],
        ['pix_cidade', empresa.pix_cidade ?? null], ['whatsapp_telefone', empresa.whatsapp_telefone ?? null],
      ];
      for (const [campo, atual] of fixos) {
        const novo = (body as Record<string, unknown>)[campo];
        if (novo !== undefined && novo !== atual) throw forbidden(MSG_DEMO);
      }
    }
    if (body.whatsapp_telefone) {
      const normalizado = normalizarWhatsapp(body.whatsapp_telefone);
      if (!normalizado) throw badRequest('WhatsApp da empresa inválido: informe DDD + número');
      body.whatsapp_telefone = normalizado;
    }
    const { data, error } = await db().from('empresas').update(body).eq('id', empresa.id).select('*').single();
    if (error) throw error;
    if (body.sinal_ativo === true && data.pix_chave && !(data as { woovi_subconta_criada?: boolean }).woovi_subconta_criada) {
      const { garantirSubcontaWoovi, wooviConfigurada } = await import('../services/wooviService');
      if (wooviConfigurada()) {
        await garantirSubcontaWoovi(data.nome_exibicao, String(data.pix_chave)).catch((e) =>
          console.error('[sinal] falha ao criar subconta Woovi', e),
        );
        await db().from('empresas').update({ woovi_subconta_criada: true }).eq('id', empresa.id);
      }
    }
    res.json(data);
  }),
);

/* ---------- WhatsApp da empresa ---------- */
// Os envios saem pelo número desta empresa. Aqui o master guarda
// como esse número está conectado (sem token em texto puro).
router.get(
  '/:slug/whatsapp',
  requireAba('whatsapp'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const conexao = await buscarConexao(empresa.id);
    const plano = planoDe(empresa.plano);
    res.json({
      whatsapp_telefone: empresa.whatsapp_telefone,
      plano: empresa.plano,
      plano_nome: plano.nome,
      lembretes_permitidos: plano.lembretesWhatsapp,
      lembrete_1_dia_ativo: empresa.lembrete_1_dia_ativo,
      lembrete_manha_ativo: empresa.lembrete_manha_ativo,
      whatsapp_modo: (empresa as { whatsapp_modo?: string }).whatsapp_modo ?? 'link',
      conexao,
    });
  }),
);

router.get(
  '/:slug/whatsapp/uso',
  requireAba('whatsapp'),
  asyncHandler(async (req, res) => {
    const mes = String(req.query.mes ?? competenciaDe().slice(0, 7));
    if (!/^\d{4}-\d{2}$/.test(mes)) throw badRequest('Informe mes=YYYY-MM');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    res.json(await usoWhatsappMes(empresa.id, mes));
  }),
);

/* Contador de uso do Atendente IA (mês atual + excedente do mês anterior). */
router.get(
  '/:slug/ia-uso',
  requireAba('whatsapp'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { usoIaMes } = await import('../services/atendenteIaService');
    const mes = competenciaDe().slice(0, 7);
    const mesAnterior = somarMesesStr(mes, -1);
    const [atual, anterior] = await Promise.all([usoIaMes(empresa.id, mes), usoIaMes(empresa.id, mesAnterior)]);
    res.json({ mes, ...atual, mes_anterior: mesAnterior, excedente_mes_anterior: anterior.excedente });
  }),
);

/* Conversas do Atendente IA: quem está com a IA e quem a equipe assumiu. */
router.get(
  '/:slug/ia-conversas',
  requireAba('whatsapp'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db()
      .from('ia_conversas')
      .select('telefone_cliente, historico, atualizado_em')
      .eq('empresa_id', empresa.id)
      .order('atualizado_em', { ascending: false })
      .limit(20);
    if (error) throw error;
    let fluxos = new Map<string, { etapa?: string; pausado_ate?: string }>();
    try {
      const { data: comFluxo } = await db().from('ia_conversas').select('telefone_cliente, fluxo').eq('empresa_id', empresa.id);
      fluxos = new Map(((comFluxo ?? []) as Array<{ telefone_cliente: string; fluxo?: { etapa?: string; pausado_ate?: string } | null }>).map((c) => [c.telefone_cliente, c.fluxo ?? {}]));
    } catch { /* script 62 pendente */ }
    const agora = Date.now();
    res.json(((data ?? []) as Array<{ telefone_cliente: string; historico: Array<{ papel: string; texto: string }>; atualizado_em: string }>).map((c) => {
      const fluxo = fluxos.get(c.telefone_cliente);
      const humano = fluxo?.etapa === 'humano' && fluxo?.pausado_ate ? new Date(fluxo.pausado_ate).getTime() > agora : false;
      const ultima = [...(c.historico ?? [])].reverse().find((h) => h.papel === 'cliente');
      return {
        telefone: c.telefone_cliente,
        ultima_mensagem: ultima?.texto?.slice(0, 120) ?? '',
        atualizado_em: c.atualizado_em,
        humano,
        pausado_ate: humano ? fluxo?.pausado_ate : null,
      };
    }));
  }),
);

router.post(
  '/:slug/ia-conversas/:telefone/pausar',
  requireAba('whatsapp'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { pausarIaHumano } = await import('../services/atendenteIaService');
    await pausarIaHumano(empresa.id, String(req.params.telefone));
    res.json({ ok: true });
  }),
);

router.post(
  '/:slug/ia-conversas/:telefone/retomar',
  requireAba('whatsapp'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { retomarIaHumano } = await import('../services/atendenteIaService');
    await retomarIaHumano(empresa.id, String(req.params.telefone));
    res.json({ ok: true });
  }),
);

router.post(
  '/:slug/whatsapp/conectar',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if ((empresa as { demo?: boolean }).demo) throw badRequest('Empresa de demonstração não conecta WhatsApp próprio.');
    const body = z
      .object({
        code: z.string().min(1),
        phone_number_id: z.string().min(1),
        waba_id: z.string().min(1),
      })
      .parse(req.body);
    const { conectarEmpresaWhatsapp } = await import('../services/conectarWhatsappService');
    const resultado = await conectarEmpresaWhatsapp(empresa.id, {
      code: body.code,
      phoneNumberId: body.phone_number_id,
      wabaId: body.waba_id,
    });
    res.json({ ok: true, ...resultado });
  }),
);

router.put(
  '/:slug/whatsapp',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        whatsapp_telefone: z.string().nullable().optional(),
        provedor: z.enum(['meta_cloud', 'evolution', 'zapi']).optional(),
        meta_phone_number_id: z.string().nullable().optional(),
        meta_waba_id: z.string().nullable().optional(),
        instancia_id: z.string().nullable().optional(),
        status: z.enum(['nao_conectado', 'conectado', 'erro', 'desconectado']).optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (body.whatsapp_telefone !== undefined) {
      let telefone: string | null = null;
      if (body.whatsapp_telefone) {
        telefone = normalizarWhatsapp(body.whatsapp_telefone);
        if (!telefone) throw badRequest('WhatsApp da empresa inválido: informe DDD + número');
      }
      const { error } = await db().from('empresas').update({ whatsapp_telefone: telefone }).eq('id', empresa.id);
      if (error) throw error;
    }
    const { whatsapp_telefone: _ignorado, ...conexaoBody } = body;
    const { data, error } = await db()
      .from('whatsapp_conexoes')
      .upsert(
        {
          empresa_id: empresa.id,
          ...conexaoBody,
          conectado_em: conexaoBody.status === 'conectado' ? new Date().toISOString() : undefined,
          atualizado_em: new Date().toISOString(),
        },
        { onConflict: 'empresa_id' },
      )
      .select('*')
      .single();
    if (error) throw error;
    res.json(data);
  }),
);

router.get(
  '/:slug/whatsapp/mensagens',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db()
      .from('whatsapp_mensagens')
      .select('id, telefone_destino, tipo, template_nome, status, erro, agendado_para, enviado_em, criado_em, agendamento_id')
      .eq('empresa_id', empresa.id)
      .order('criado_em', { ascending: false })
      .limit(100);
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/whatsapp/processar',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const resultado = await processarFilaEmpresa(empresa.id);
    res.json(resultado);
  }),
);

/* ---------- Domínio próprio ---------- */

router.get(
  '/:slug/dominio',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const emp = empresa as typeof empresa & { dominio?: string | null; dominio_tipo?: string | null; dominio_vencimento?: string | null; dominio_pendente?: boolean | null };
    res.json({
      dominio: emp.dominio ?? null,
      tipo: emp.dominio_tipo ?? null,
      vencimento: emp.dominio_vencimento ?? null,
      pendente: Boolean(emp.dominio_pendente),
      endereco_atual: emp.dominio ? emp.dominio : `pw.tec.br/${empresa.slug}/site`,
    });
  }),
);

router.post(
  '/:slug/dominio',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        dominio: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Informe o domínio, ex.: salaodamaria.com.br'),
        tipo: z.enum(['plinweb', 'proprio']),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db()
      .from('empresas')
      .update({
        dominio: body.dominio,
        dominio_tipo: body.tipo,
        dominio_pendente: body.tipo === 'plinweb',
        dominio_vencimento: body.tipo === 'plinweb' ? null : undefined,
        dominio_lembrete_14: false,
        dominio_lembrete_7: false,
        dominio_contratado_em: new Date().toISOString(),
      })
      .eq('id', empresa.id);
    if (error) throw badRequest('Não consegui salvar o domínio agora. Tente de novo em instantes.');
    if (body.tipo === 'plinweb') {
      const atualizada = await buscarEmpresaPorSlug(slugDe(req));
      const { avisarContratacaoDominio } = await import('../services/dominioService');
      await avisarContratacaoDominio(atualizada as never).catch(() => undefined);
    }
    res.json({ ok: true });
  }),
);

/* ---------- Pagamento da assinatura (mensalidade) ---------- */
router.get(
  '/:slug/pagamento',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const assinatura = await situacaoAssinatura(empresa);
    // Sem pagamento adiantado: a fatura é sempre a do mês
    // atual, que abre no dia 1º com o fechamento do mês
    // anterior. O histórico mostra os meses já pagos.
    const pagamento = assinatura.pagamento;
    const meses = await listarMesesAssinatura(empresa);
    const config = await buscarConfigPlataforma();
    const plano = planoDe(empresa.plano);
    // Com a chave Pix do recebedor cadastrada, o QR da mensalidade
    // já sai com o valor exato do mês (plano + WhatsApp).
    const pixGerado = config.pix_chave && pagamento && Number(pagamento.valor) > 0
      ? await gerarPixComValor({
          chave: config.pix_chave,
          nomeRecebedor: config.pix_nome_recebedor || config.nome_recebedor || 'AGENDIFY',
          cidade: config.pix_cidade || 'BRASIL',
          valor: Number(pagamento.valor),
          txid: `ASS${pagamento.competencia.replace(/-/g, '')}${String(empresa.id).replace(/-/g, '').slice(0, 8)}`,
        })
      : null;
    res.json({
      situacao: assinatura.situacao,
      bloqueada: assinatura.bloqueada,
      bloqueio_manual: assinatura.bloqueio_manual,
      teste_meses: assinatura.teste_meses,
      teste_ate: assinatura.teste_ate,
      primeiro_mes_pago: assinatura.primeiro_mes_pago,
      vencimento: assinatura.vencimento,
      tolerancia_ate: assinatura.tolerancia_ate,
      plano: empresa.plano,
      plano_nome: plano.nome,
      valor_mensal: plano.precoMensal,
      valor_plano: pagamento?.valor_plano ?? plano.precoMensal,
      valor_whatsapp: pagamento?.valor_whatsapp ?? 0,
      valor_site: pagamento?.valor_site ?? 0,
      valor_ia: pagamento?.valor_ia ?? ((empresa as { atendente_ia_ativo?: boolean }).atendente_ia_ativo ? 49.9 : 0),
      valor_dominio: pagamento?.valor_dominio ?? 0,
      site_ativo: await siteAdicionalAtivo(empresa.id),
      valor_total: pagamento?.valor ?? plano.precoMensal,
      whatsapp_detalhes: pagamento?.whatsapp_detalhes ?? {},
      pagamento,
      meses,
      limite_absorcao_whatsapp_teste: await limiteAbsorcaoWhatsappTeste(),
      recebedor: {
        nome_recebedor: config.nome_recebedor,
        pix_qr_code_url: pixGerado?.qr_code_url ?? config.pix_qr_code_url,
        pix_copia_cola: pixGerado?.copia_cola ?? config.pix_copia_cola,
        valor_fixo: Boolean(pixGerado),
      },
    });
  }),
);

/* ---------- Upload de imagem pública (logo, QR Pix, foto) ---------- */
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
  '/:slug/upload-imagem',
  requireMaster,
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
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const url = await uploadImagemPublica(req.file, empresa.id);
    res.status(201).json({ url });
  }),
);

const uploadComprovante = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Envie uma imagem (PNG/JPG/WEBP) ou PDF'));
  },
});

router.post(
  '/:slug/pagamento/comprovante',
  requireMaster,
  (req, res, next) => {
    uploadComprovante.single('comprovante')(req, res, (err: unknown) => {
      if (err) {
        const msg = err instanceof Error ? err.message : 'Arquivo inválido';
        next(badRequest(msg.includes('File too large') ? 'Arquivo maior que 5MB' : msg));
        return;
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Envie o arquivo do comprovante no campo "comprovante"');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const assinatura = await situacaoAssinatura(empresa);
    const pagamento = assinatura.pagamento;
    if (!pagamento || Number(pagamento.valor) <= 0) {
      throw badRequest('Não há fatura em aberto neste mês.');
    }
    if (pagamento.status === 'aguardando_confirmacao') {
      throw badRequest('Você já enviou um comprovante e ele está aguardando conferência. Aguarde a análise; se houver algum problema, a gente te avisa por aqui.');
    }
    if (pagamento.status === 'confirmado') {
      throw badRequest('A mensalidade deste mês já está confirmada. Não é necessário enviar outro comprovante.');
    }
    const ext = (req.file.originalname.split('.').pop() ?? 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    const caminho = `${empresa.id}/${pagamento.competencia}/${Date.now()}.${ext}`;
    const { error: upError } = await db().storage.from('comprovantes').upload(caminho, req.file.buffer, {
      contentType: req.file.mimetype,
      upsert: true,
    });
    if (upError) throw unavailable('Storage de comprovantes indisponível. Confira o bucket "comprovantes" no Supabase.');
    const { data, error } = await db()
      .from('pagamentos_assinatura')
      .update({
        comprovante_path: caminho,
        status: 'aguardando_confirmacao',
        pago_em: new Date().toISOString(),
        confirmado_em: null,
        confirmado_por: null,
        observacao: null,
      })
      .eq('id', pagamento.id)
      .select('*')
      .single();
    if (error) throw error;
    res.json(data);
  }),
);

/* ---------- Notificações ---------- */
router.get(
  '/:slug/notificacoes',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db()
      .from('notificacoes')
      .select('*')
      .eq('empresa_id', empresa.id)
      .order('lida', { ascending: true })
      .order('criado_em', { ascending: false })
      .limit(50);
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.post(
  '/:slug/notificacoes/:id/lida',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db()
      .from('notificacoes')
      .update({ lida: true })
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Notificação não encontrada');
    res.json(data);
  }),
);

/* ---------- Suporte (historico_chat) ---------- */
router.get(
  '/:slug/suporte',
  requireAba('suporte'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    let q = db()
      .from('historico_chat')
      .select('id, mensagem, resposta, criado_em, usuario_admin_id')
      .eq('empresa_id', empresa.id)
      .order('criado_em', { ascending: false })
      .limit(100);
    // Profissional vê apenas as próprias conversas de suporte.
    if (req.admin?.papel !== 'master') q = q.eq('usuario_admin_id', req.admin?.sub ?? '');
    const { data, error } = await q;
    if (error) throw error;
    res.json(data ?? []);
  }),
);

/* Suporte guiado: a IA responde com base nos tutoriais da aba. */
router.post(
  '/:slug/suporte/ia',
  requireAba('suporte'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        aba: z.string().trim().max(60),
        aba_titulo: z.string().trim().max(120),
        mensagem: z.string().trim().min(1).max(1000),
        contexto: z.string().trim().max(12000),
      })
      .parse(req.body);
    await buscarEmpresaPorSlug(slugDe(req));
    const chave = process.env.IA_API_KEY;
    if (!chave) {
      res.json({ resposta: null, escalou: false, sem_ia: true });
      return;
    }
    const url = process.env.IA_API_URL ?? 'https://api.openai.com/v1/chat/completions';
    const modelo = process.env.IA_MODELO ?? 'gpt-4o-mini';
    const sistema = `Você é o suporte da PlinWeb ajudando o dono de um salão a usar o painel, na aba "${body.aba_titulo}". Responda em português brasileiro, de forma curta e passo a passo, usando SOMENTE o conteúdo dos tutoriais abaixo. Se o conteúdo responder à dúvida, explique e termine indicando o tópico do tutorial (pelo título exato) para a pessoa assistir ao vídeo curto. Se o conteúdo NÃO responder, responda apenas: NAO_SEI.

Tutoriais da aba ${body.aba_titulo}:
${body.contexto}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chave}` },
      body: JSON.stringify({ model: modelo, messages: [{ role: 'system', content: sistema }, { role: 'user', content: body.mensagem }], temperature: 0.3 }),
    }).catch(() => null);
    if (!resp || !resp.ok) {
      res.json({ resposta: null, escalou: false, sem_ia: true });
      return;
    }
    const corpo = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const texto = (corpo.choices?.[0]?.message?.content ?? '').trim();
    if (!texto || texto.startsWith('NAO_SEI')) {
      res.json({ resposta: null, escalou: false });
      return;
    }
    res.json({ resposta: texto, escalou: false });
  }),
);

/* Escalação: a dúvida vira caso para o Christopher e futura pauta de vídeo. */
router.post(
  '/:slug/suporte/escalar',
  requireAba('suporte'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        aba: z.string().trim().max(60).optional(),
        topico: z.string().trim().max(200).optional(),
        duvida: z.string().trim().min(1).max(2000),
        resposta_ia: z.string().trim().max(4000).optional(),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db()
      .from('suporte_casos')
      .insert({ empresa_id: empresa.id, usuario_admin_id: req.admin!.sub, aba: body.aba ?? null, topico: body.topico ?? null, duvida: body.duvida, resposta_ia: body.resposta_ia ?? null })
      .select('*')
      .single();
    if (error) throw error;
    await db().from('historico_chat').insert({ empresa_id: empresa.id, usuario_admin_id: req.admin!.sub, mensagem: body.duvida, resposta: 'Sua dúvida foi enviada para a equipe PlinWeb. Respondemos em breve.' });
    try {
      const { enviarEmail } = await import('../services/emailService');
      await enviarEmail({
        para: 'contato@pw.tec.br',
        assunto: `[Suporte PlinWeb] ${empresa.nome_exibicao}: dúvida na aba ${body.aba ?? '-'}`,
        texto: `Empresa: ${empresa.nome_exibicao} (${empresa.slug})
Aba: ${body.aba ?? '-'}
Tópico: ${body.topico ?? '-'}

Dúvida:
${body.duvida}

Caso #${data.id} — responda pelo Master, aba Suporte.`,
      });
    } catch (err) {
      console.error('[suporte] falha ao enviar e-mail de escalação', err);
    }
    res.status(201).json(data);
  }),
);


router.post(
  '/:slug/suporte/extras',
  requireAba('suporte'),
  asyncHandler(async (req, res) => {
    const body = z.object({ produtos: z.boolean().optional(), turmas: z.boolean().optional() }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const tipo = (empresa as { tipo?: string }).tipo ?? 'agendamento';
    if (empresa.plano === 'basico') throw badRequest('No plano Básico entra só o serviço principal. Para adicionar um serviço adicional, fale com o técnico sobre o Intermediário.');
    const atuais = ((empresa as { extras?: { produtos?: boolean; turmas?: boolean } }).extras ?? {}) as { produtos?: boolean; turmas?: boolean };
    const novos: { produtos?: boolean; turmas?: boolean } = { ...atuais };
    if (body.produtos !== undefined) novos.produtos = body.produtos;
    if (body.turmas !== undefined) novos.turmas = body.turmas;
    // Intermediário: principal + 1 adicional. Se pedir os dois, fica o recém-pedido.
    if (empresa.plano === 'intermediario' && tipo !== 'turmas' && novos.produtos && novos.turmas) {
      if (body.turmas) novos.produtos = false;
      else novos.turmas = false;
    }
    const { error } = await db().from('empresas').update({ extras: novos }).eq('id', empresa.id);
    if (error) throw error;
    const ativados = [novos.turmas && !atuais.turmas ? 'Turmas' : null, novos.produtos && !atuais.produtos ? 'Produtos' : null].filter(Boolean);
    const desativados = [!novos.turmas && atuais.turmas ? 'Turmas' : null, !novos.produtos && atuais.produtos ? 'Produtos' : null].filter(Boolean);
    const resumo = [...ativados.map((a) => `ativou ${a}`), ...desativados.map((a) => `desativou ${a}`)].join('; ') || 'sem mudança';
    await db().from('suporte_casos').insert({ empresa_id: empresa.id, usuario_admin_id: req.admin!.sub, aba: 'suporte', topico: 'Serviço adicional', duvida: `Ativação automática pelo suporte: ${resumo}.` }).then(() => undefined, () => undefined);
    try {
      const { enviarEmail } = await import('../services/emailService');
      await enviarEmail({
        para: 'contato@pw.tec.br',
        assunto: `[PlinWeb] ${empresa.nome_exibicao} ${resumo} pelo suporte`,
        texto: `Empresa: ${empresa.nome_exibicao} (${empresa.slug})\nPlano: ${empresa.plano}\nAção: ${resumo}\n\nAtivação automática pela aba Suporte, dentro da regra do plano. Nada a fazer.`,
      });
    } catch (err) {
      console.error('[suporte/extras] falha no e-mail de aviso', err);
    }
    res.json({ ok: true, extras: novos, ativados, desativados });
  }),
);

router.post(
  '/:slug/suporte',
  requireAba('suporte'),
  asyncHandler(async (req, res) => {
    const body = z.object({ mensagem: z.string().trim().min(1) }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    // A resposta automática da IA e o escalonamento para o WhatsApp são pendentes;
    // aqui só registramos a mensagem no histórico, sem fingir uma resposta.
    const { data, error } = await db()
      .from('historico_chat')
      .insert({ empresa_id: empresa.id, usuario_admin_id: req.admin!.sub, mensagem: body.mensagem, resposta: null })
      .select('*')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  }),
);

export default router;

// ---- Site da empresa (adicional) ----
router.get(
  '/:slug/site',
  requireAba('site'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data } = await db().from('sites_empresa').select('*').eq('empresa_id', empresa.id).maybeSingle();
    const info = await siteInfo(empresa.id);
    const assinatura = await situacaoAssinatura(empresa);
    const componentes = await carregarComponentesSite(empresa.id);
    res.json({ site_ativo: info.ativo, cobrar_no_teste: info.cobrarNoTeste, site_bloqueado: Boolean(assinatura.bloqueada || assinatura.site_bloqueada), conteudo: data ?? null, ...componentes });
  }),
);

const siteSchema = z.object({
  titulo: z.string().max(120).nullable().optional(),
  sobre: z.string().max(3000).nullable().optional(),
  foto_capa_url: z.string().max(2000).nullable().optional(),
  fotos: z.array(z.string().max(2000)).max(8).optional(),
  instagram: z.string().max(200).nullable().optional(),
  endereco: z.string().max(300).nullable().optional(),
  tema: z.enum(['a', 'c', 'd', 'e']).optional(),
  horarios_funcionamento: z.array(z.object({
    dia_semana: z.number().int().min(0).max(6),
    aberto: z.boolean(),
    abre: z.string().max(5).nullable().optional(),
    fecha: z.string().max(5).nullable().optional(),
  })).max(7).nullable().optional(),
  facebook: z.string().max(200).nullable().optional(),
  tiktok: z.string().max(200).nullable().optional(),
  youtube: z.string().max(200).nullable().optional(),
  sobre_titulo: z.string().max(120).nullable().optional(),
  foto_fachada_url: z.string().max(500).nullable().optional(),
  email_contato: z.string().max(200).nullable().optional(),
  depoimentos: z.array(z.object({ nome: z.string().max(80), texto: z.string().max(400), foto_url: z.string().max(2000).nullable().optional() })).max(6).optional(),
  avaliacao: z.string().max(20).nullable().optional(),
  promocoes_ativo: z.boolean().optional(),
  combos_ativo: z.boolean().optional(),
  destaques_ativo: z.boolean().optional(),
  produtos_ativo: z.boolean().optional(),
});

router.put(
  '/:slug/site',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (!(await siteAdicionalAtivo(empresa.id))) {
      throw forbidden('O site é um adicional de R$ 9,90/mês. Fale com o suporte para ativar.');
    }
    const body = siteSchema.parse(req.body);
    // Se alguma coluna nova ainda não existir no banco (script pendente),
    // remove só a coluna citada no erro e tenta de novo — sem descartar as demais.
    const dados: Record<string, unknown> = { ...body };
    let resultado = await db()
      .from('sites_empresa')
      .upsert({ empresa_id: empresa.id, ...dados, atualizado_em: new Date().toISOString() }, { onConflict: 'empresa_id' })
      .select('*')
      .single();
    for (let tentativa = 0; tentativa < 8 && resultado.error && (resultado.error.code === '42703' || resultado.error.code === 'PGRST204'); tentativa++) {
      const coluna = /'([^']+)' column|column "([^"]+)"/.exec(resultado.error.message ?? '');
      const nome = coluna?.[1] ?? coluna?.[2];
      if (!nome || !(nome in dados)) break;
      delete dados[nome];
      resultado = await db()
        .from('sites_empresa')
        .upsert({ empresa_id: empresa.id, ...dados, atualizado_em: new Date().toISOString() }, { onConflict: 'empresa_id' })
        .select('*')
        .single();
    }
    const { data, error } = resultado;
    if (error) throw error;
    res.json(data);
  }),
);


/* ---- Componentes do site: promoções, combos e destaques ---- */
async function carregarComponentesSite(empresaId: string) {
  const vazio = { promocoes: [] as unknown[], combos: [] as unknown[], destaques: [] as unknown[] };
  try {
    const { data: promocoes, error: e1 } = await db().from('promocoes').select('id, servico_id, titulo, descricao, preco_promocional, ordem, servicos(nome)').eq('empresa_id', empresaId).order('ordem').order('criado_em');
    if (e1) return vazio;
    const { data: combos } = await db().from('combos').select('id, titulo, descricao, preco, ordem, combo_servicos(servico_id, servicos(nome))').eq('empresa_id', empresaId).order('ordem').order('criado_em');
    const { data: destaques } = await db().from('instagram_destaques').select('id, imagem_url, categoria, legenda, link, ordem').eq('empresa_id', empresaId).order('ordem').order('criado_em');
    return {
      promocoes: (promocoes ?? []).map((p) => ({ id: p.id, servico_id: p.servico_id, servico_nome: (p.servicos as { nome?: string } | null)?.nome ?? '', titulo: p.titulo, descricao: p.descricao, preco_promocional: Number(p.preco_promocional) })),
      combos: (combos ?? []).map((c) => ({
        id: c.id, titulo: c.titulo, descricao: c.descricao, preco: Number(c.preco),
        servicos: ((c.combo_servicos as { servico_id: string; servicos?: { nome?: string } | null }[] | null) ?? []).map((cs) => ({ id: cs.servico_id, nome: cs.servicos?.nome ?? '' })),
      })),
      destaques: destaques ?? [],
    };
  } catch {
    return vazio;
  }
}

async function garantirServicosDaEmpresa(empresaId: string, servicoIds: string[]) {
  const { data } = await db().from('servicos').select('id').eq('empresa_id', empresaId).in('id', servicoIds);
  if (!data || data.length !== new Set(servicoIds).size) throw badRequest('Escolha apenas serviços cadastrados da sua empresa.');
}

router.post(
  '/:slug/site/promocoes',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z.object({
      servico_id: z.string().uuid(),
      titulo: z.string().trim().min(1).max(120),
      descricao: z.string().trim().max(400).optional(),
      preco_promocional: z.number().min(0).max(100000),
    }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    await garantirServicosDaEmpresa(empresa.id, [body.servico_id]);
    const { data, error } = await db().from('promocoes').insert({ empresa_id: empresa.id, servico_id: body.servico_id, titulo: body.titulo, descricao: body.descricao ?? '', preco_promocional: body.preco_promocional }).select('id').single();
    if (error) throw unavailable('Rode o script 25-componentes-site.sql no Supabase para ativar as promoções.');
    res.status(201).json({ id: data.id });
  }),
);

router.delete(
  '/:slug/site/promocoes/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db().from('promocoes').delete().eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    if (error) throw error;
    res.json({ ok: true });
  }),
);

router.post(
  '/:slug/site/combos',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z.object({
      titulo: z.string().trim().min(1).max(120),
      descricao: z.string().trim().max(400).optional(),
      preco: z.number().min(0).max(100000),
      servico_ids: z.array(z.string().uuid()).min(1).max(10),
    }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    await garantirServicosDaEmpresa(empresa.id, body.servico_ids);
    const { data, error } = await db().from('combos').insert({ empresa_id: empresa.id, titulo: body.titulo, descricao: body.descricao ?? '', preco: body.preco }).select('id').single();
    if (error) throw unavailable('Rode o script 25-componentes-site.sql no Supabase para ativar os combos.');
    const { error: erroVinculos } = await db().from('combo_servicos').insert(body.servico_ids.map((servico_id) => ({ combo_id: data.id, servico_id })));
    if (erroVinculos) throw erroVinculos;
    res.status(201).json({ id: data.id });
  }),
);

router.delete(
  '/:slug/site/combos/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db().from('combos').delete().eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    if (error) throw error;
    res.json({ ok: true });
  }),
);

router.post(
  '/:slug/site/destaques',
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z.object({
      imagem_url: z.string().trim().min(1).max(2000),
      categoria: z.string().trim().max(60).optional(),
      legenda: z.string().trim().max(300).optional(),
      link: z.string().trim().max(500).optional(),
    }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { data, error } = await db().from('instagram_destaques').insert({ empresa_id: empresa.id, imagem_url: body.imagem_url, categoria: body.categoria ?? '', legenda: body.legenda ?? '', link: body.link ?? '' }).select('id').single();
    if (error) throw unavailable('Rode o script 25-componentes-site.sql no Supabase para ativar os destaques.');
    res.status(201).json({ id: data.id });
  }),
);

router.delete(
  '/:slug/site/destaques/:id',
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db().from('instagram_destaques').delete().eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    if (error) throw error;
    res.json({ ok: true });
  }),
);


/* ---------- Férias e folgas ---------- */
router.get(
  '/:slug/folgas',
  authAdmin,
  requireAba('folgas'),
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    let q = db().from('folgas').select('id, profissional_id, data_inicio, data_fim, hora_inicio, hora_fim, motivo, criado_em, profissionais(nome)').eq('empresa_id', empresa.id).order('data_inicio');
    if (req.admin?.papel !== 'master') {
      const pid = req.admin?.profissional_id;
      q = pid ? q.or(`profissional_id.is.null,profissional_id.eq.${pid}`) : q.is('profissional_id', null);
    }
    const { data, error } = await q;
    if (error) throw unavailable('Rode o script 24-folgas.sql no Supabase para ativar férias e folgas.');
    res.json({ folgas: data ?? [] });
  }),
);

router.post(
  '/:slug/folgas',
  authAdmin,
  requireMaster,
  asyncHandler(async (req, res) => {
    const body = z.object({
      profissional_id: z.string().uuid().nullable().optional(),
      data_inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      data_fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      hora_inicio: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
      hora_fim: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
      motivo: z.string().trim().max(120).optional(),
    }).parse(req.body);
    if (body.data_fim < body.data_inicio) throw badRequest('A data final não pode ser antes da inicial.');
    if ((body.hora_inicio && !body.hora_fim) || (!body.hora_inicio && body.hora_fim)) throw badRequest('Informe o horário inicial e o final da folga parcial.');
    if (body.hora_inicio && body.hora_fim && body.hora_fim <= body.hora_inicio) throw badRequest('O horário final precisa ser depois do inicial.');
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    if (body.profissional_id) {
      const { data: prof } = await db().from('profissionais').select('id').eq('id', body.profissional_id).eq('empresa_id', empresa.id).maybeSingle();
      if (!prof) throw notFound('Profissional não encontrado');
    }
    const { data: folga, error } = await db().from('folgas').insert({
      empresa_id: empresa.id,
      profissional_id: body.profissional_id ?? null,
      data_inicio: body.data_inicio,
      data_fim: body.hora_inicio ? body.data_inicio : body.data_fim,
      hora_inicio: body.hora_inicio ?? null,
      hora_fim: body.hora_fim ?? null,
      motivo: body.motivo ?? '',
    }).select('*').single();
    if (error) throw unavailable('Rode o script 24-folgas.sql no Supabase para ativar férias e folgas.');
    // Avisa se já existem agendamentos no período (não cancela nada sozinho).
    const inicio = instanteDeDataHora(body.data_inicio, body.hora_inicio ?? '00:00');
    const fim = body.hora_fim ? instanteDeDataHora(body.data_inicio, body.hora_fim) : adicionarMinutos(instanteDeDataHora(body.data_fim, '00:00'), 24 * 60);
    let q = db().from('agendamentos').select('id', { count: 'exact', head: true }).eq('empresa_id', empresa.id).in('status', ['agendado']).lt('data_hora_inicio', fim.toISOString()).gt('data_hora_fim', inicio.toISOString());
    if (body.profissional_id) q = q.eq('profissional_id', body.profissional_id);
    const { count } = await q;
    res.status(201).json({ folga, agendamentos_no_periodo: count ?? 0 });
  }),
);

router.delete(
  '/:slug/folgas/:id',
  authAdmin,
  requireMaster,
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(slugDe(req));
    const { error } = await db().from('folgas').delete().eq('id', String(req.params.id)).eq('empresa_id', empresa.id);
    if (error) throw error;
    res.json({ ok: true });
  }),
);
