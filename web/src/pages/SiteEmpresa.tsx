import { useEffect, useState } from 'react';
import { esconderSplash } from '../splash';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, formatarPreco, lerBrandingCache, salvarBrandingCache } from '../api';

interface SitePublico {
  empresa: {
    slug: string;
    nome_exibicao: string;
    imagem_url: string | null;
    cor_primaria: string | null;
    cor_secundaria: string | null;
    whatsapp_telefone: string | null;
    email?: string | null;
    tipo?: string | null;
  };
  conteudo: {
    titulo: string | null;
    sobre: string | null;
    foto_capa_url: string | null;
    fotos: string[];
    instagram: string | null;
    endereco: string | null;
    tema?: string | null;
    depoimentos?: { nome: string; texto: string; foto_url?: string | null }[] | null;
    promocoes_ativo?: boolean | null;
    combos_ativo?: boolean | null;
    destaques_ativo?: boolean | null;
    avaliacao?: string | null;
    horarios_funcionamento?: { dia_semana: number; aberto: boolean; abre?: string | null; fecha?: string | null }[] | null;
    facebook?: string | null;
    tiktok?: string | null;
    youtube?: string | null;
    sobre_titulo?: string | null;
    foto_fachada_url?: string | null;
    email_contato?: string | null;
  } | null;
  profissionais: { id: string; nome: string; especialidade: string | null; foto_url: string | null; descricao?: string | null }[];
  servicos: { id: string; nome: string; descricao: string | null; preco: number; duracao_minutos: number; aula_regular?: boolean; vagas?: number }[];
  vinculos: { profissional_id: string; servico_id: string; preco: number | null; duracao_minutos: number | null }[];
  horarios: { profissional_id: string; dia_semana: number; hora_inicio: string; hora_fim: string }[];
  promocoes?: { id: string; servico_id: string; servico_nome: string; titulo: string; descricao: string; preco_promocional: number }[];
  combos?: { id: string; titulo: string; descricao: string; preco: number; servicos: { id: string; nome: string }[] }[];
  planos_mensalidade?: { id: string; nome: string; valor: number }[];
  produtos?: { id: string; nome: string; preco: number; imagem_url: string | null; descricao?: string | null }[];
  destaques?: { id: string; imagem_url: string; categoria: string; legenda: string; link: string }[];
}

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

function formatarTelefone(digitos: string): string {
  const d = digitos.replace(/\D/g, '');
  const nacional = d.startsWith('55') ? d.slice(2) : d;
  if (nacional.length === 11) return `(${nacional.slice(0, 2)}) ${nacional.slice(2, 7)}-${nacional.slice(7)}`;
  if (nacional.length === 10) return `(${nacional.slice(0, 2)}) ${nacional.slice(2, 6)}-${nacional.slice(6)}`;
  return digitos;
}


const SOBRE_PADRAO: Record<string, { titulo: string; texto: string }> = {
  a: {
    titulo: 'Nossa história',
    texto: 'Nascemos do desejo de cuidar da beleza de cada cliente com carinho, técnica e atenção aos detalhes. Aqui, cada atendimento é pensado para você se sentir bem, confiante e renovada. Venha nos conhecer: será um prazer receber você.',
  },
  c: {
    titulo: 'Sobre nós',
    texto: 'Um espaço feito para você relaxar e se cuidar. Trabalhamos com produtos de qualidade e um atendimento próximo, do jeitinho que você merece. Agende seu horário e venha nos visitar.',
  },
  d: {
    titulo: 'Quem somos',
    texto: 'Estilo, atitude e técnica. Somos apaixonadas pelo que fazemos e levamos cada detalhe a sério para entregar o resultado que você procura. Chega mais: seu próximo visual começa aqui.',
  },
  e: {
    titulo: 'A academia',
    texto: 'Aqui o treino é sério e o ambiente é de família. Turmas para iniciantes e avançados, professores que acompanham sua evolução de perto e um tatame onde respeito vem antes de tudo. Agende sua aula experimental e venha sentir o clima.',
  },
};

export default function SiteEmpresa() {
  const { empresa: slug = '' } = useParams();
  const [busca] = useSearchParams();
  // Mostra o site na hora a partir do cache deste salão e atualiza em seguida.
  const [site, setSite] = useState<SitePublico | null>(() => {
    try {
      const bruto = localStorage.getItem(`plinweb-site-${slug}`);
      return bruto ? (JSON.parse(bruto) as SitePublico) : null;
    } catch {
      return null;
    }
  });
  const [erro, setErro] = useState('');
  const [categoriaDestaque, setCategoriaDestaque] = useState('');

  useEffect(() => {
    api<SitePublico>(`/api/${slug}/site`)
      .then((s) => {
        setSite(s);
        salvarBrandingCache(slug, s.empresa);
        try { localStorage.setItem(`plinweb-site-${slug}`, JSON.stringify(s)); } catch { /* cache é opcional */ }
        document.title = s.empresa.nome_exibicao;
        try { localStorage.setItem(`plinweb-nome-${slug}`, s.empresa.nome_exibicao); } catch { /* ignore */ }
      })
      .catch((err: Error) => { if (!site) setErro(err.message); })
      .finally(() => esconderSplash());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  if (erro) {
    return (
      <div className="container">
        <div className="card">
          <h1>{erro.includes('indisponível') ? 'Site temporariamente indisponível' : 'Página não encontrada'}</h1>
          <p className="erro">{erro}</p>
          {erro.includes('indisponível') && <p>Você ainda pode agendar seu horário normalmente:</p>}
          <p><Link to={`/${slug}`}>Ir para o agendamento</Link></p>
        </div>
      </div>
    );
  }
  if (!site) {
    const cache = lerBrandingCache(slug);
    return (
      <div
        className="site-carregando"
        role="status"
        style={cache ? { background: `linear-gradient(135deg, ${cache.cor_primaria ?? '#7C3AED'}, ${cache.cor_secundaria ?? '#EC4899'})`, color: '#fff' } : undefined}
      >
        {cache?.imagem_url && <img className="site-logo" src={cache.imagem_url} alt={cache.nome_exibicao} />}
        {cache?.nome_exibicao && <p className="site-carregando-nome">{cache.nome_exibicao}</p>}
        <span className="spinner" />
        <p>Carregando…</p>
      </div>
    );
  }

  const { empresa, conteudo, profissionais, servicos, vinculos, horarios } = site;
  const primaria = empresa.cor_primaria ?? '#7C3AED';
  const secundaria = empresa.cor_secundaria ?? '#EC4899';
  const modeloPreview = busca.get('modelo');
  const tema = modeloPreview === 'c' || modeloPreview === 'd' || modeloPreview === 'a' || modeloPreview === 'e'
    ? modeloPreview
    : conteudo?.tema === 'c' || conteudo?.tema === 'd' || conteudo?.tema === 'e' ? conteudo.tema : 'a';
  const academia = tema === 'e';
  const loja = empresa.tipo === 'comercio' || empresa.tipo === 'loja';
  const produtosSite = loja ? (site.produtos ?? []) : [];
  const whatsDigitos = (empresa.whatsapp_telefone ?? '').replace(/\D/g, '');
  const linkPedir = (texto: string) => `https://wa.me/${whatsDigitos}?text=${encodeURIComponent(texto)}`;
  const ctaPrincipal = loja
    ? (whatsDigitos
      ? <a className="btn btn-grande" href={linkPedir(`Olá! Vi o site da ${empresa.nome_exibicao} e quero pedir um produto.`)} target="_blank" rel="noreferrer">Pedir pelo WhatsApp</a>
      : <Link className="btn btn-grande" to={`/${slug}`}>Ver produtos</Link>)
    : <Link className="btn btn-grande" to={`/${slug}`}>{academia ? 'Agendar aula experimental' : 'Agendar agora'}</Link>;
  const depoimentos = conteudo?.depoimentos ?? [];
  const promocoes = conteudo?.promocoes_ativo ? (site.promocoes ?? []) : [];
  const combos = conteudo?.combos_ativo ? (site.combos ?? []) : [];
  const planosMensalidade = site.planos_mensalidade ?? [];
  const destaques = conteudo?.destaques_ativo ? (site.destaques ?? []) : [];
  const categoriasDestaques = [...new Set(destaques.map((d) => d.categoria).filter(Boolean))];
  const destaquesExibidos = categoriaDestaque ? destaques.filter((d) => d.categoria === categoriaDestaque) : destaques;
  const precoOriginalServico = (servicoId: string) => {
    const s = servicos.find((x) => x.id === servicoId);
    return s ? precoDe(s.id, Number(s.preco)) : null;
  };
  const precoDe = (servicoId: string, fallback: number) => {
    const precos = vinculos.filter((v) => v.servico_id === servicoId && v.preco != null).map((v) => Number(v.preco));
    return precos.length ? Math.min(...precos) : fallback;
  };
  const duracaoDe = (servicoId: string, fallback: number) => {
    const ds = vinculos.filter((v) => v.servico_id === servicoId && v.duracao_minutos != null).map((v) => Number(v.duracao_minutos));
    return ds.length ? Math.min(...ds) : fallback;
  };
  const horariosTexto = (profId: string) => {
    const hs = horarios.filter((h) => h.profissional_id === profId);
    if (!hs.length) return null;
    return hs.map((h) => `${DIAS[h.dia_semana]} ${h.hora_inicio.slice(0, 5)}–${h.hora_fim.slice(0, 5)}`).join(' · ');
  };
  // Horário de funcionamento: o editável da aba Site manda; sem ele, usa os horários das profissionais.
  const horariosPorDia: { dia: number; faixa: string }[] = (() => {
    const editavel = conteudo?.horarios_funcionamento;
    if (editavel && editavel.length > 0) {
      return [1, 2, 3, 4, 5, 6, 0].map((d) => {
        const h = editavel.find((x) => x.dia_semana === d);
        return { dia: d, faixa: h?.aberto && h.abre && h.fecha ? `${h.abre}–${h.fecha}` : 'Fechado' };
      });
    }
    const porDia = new Map<number, { ini: string; fim: string }>();
    for (const h of horarios) {
      const atual = porDia.get(h.dia_semana);
      if (!atual) porDia.set(h.dia_semana, { ini: h.hora_inicio, fim: h.hora_fim });
      else {
        if (h.hora_inicio < atual.ini) atual.ini = h.hora_inicio;
        if (h.hora_fim > atual.fim) atual.fim = h.hora_fim;
      }
    }
    return [1, 2, 3, 4, 5, 6, 0].map((d) => ({
      dia: d,
      faixa: porDia.has(d) ? `${porDia.get(d)!.ini.slice(0, 5)}–${porDia.get(d)!.fim.slice(0, 5)}` : 'Fechado',
    }));
  })();
  // Agrupa dias seguidos com o mesmo horário: "Segunda a sexta", "Sábado", "Domingo".
  const horariosAgrupados: { rotulo: string; faixa: string }[] = (() => {
    const grupos: { dias: number[]; faixa: string }[] = [];
    for (const h of horariosPorDia) {
      const ultimo = grupos[grupos.length - 1];
      if (ultimo && ultimo.faixa === h.faixa) ultimo.dias.push(h.dia);
      else grupos.push({ dias: [h.dia], faixa: h.faixa });
    }
    return grupos.map((g) => ({
      rotulo: g.dias.length === 1 ? DIAS[g.dias[0]] : g.dias.length === 2 ? `${DIAS[g.dias[0]]} e ${DIAS[g.dias[1]].toLowerCase()}` : `${DIAS[g.dias[0]]} a ${DIAS[g.dias[g.dias.length - 1]].toLowerCase()}`,
      faixa: g.faixa,
    }));
  })();
  // Grade de horários da academia: por dia, as modalidades com professor
  // e os horários de início das aulas (janela do professor ÷ duração).
  const gradeAcademia: { dia: number; itens: { modalidade: string; professor: string; faixa: string }[] }[] = [1, 2, 3, 4, 5, 6, 0].map((d) => ({
    dia: d,
    itens: horarios
      .filter((h) => h.dia_semana === d)
      .flatMap((h) => {
        const prof = profissionais.find((p) => p.id === h.profissional_id);
        const servs = vinculos
          .filter((v) => v.profissional_id === h.profissional_id)
          .map((v) => servicos.find((sv) => sv.id === v.servico_id))
          .filter(Boolean) as typeof servicos;
        return servs.map((sv) => {
          const duracao = Number(sv.duracao_minutos) || 60;
          const [hi, mi] = h.hora_inicio.split(':').map(Number);
          const [hf, mf] = h.hora_fim.split(':').map(Number);
          const ini = hi * 60 + mi;
          const fim = hf * 60 + mf;
          const inicios: string[] = [];
          for (let t = ini; t + duracao <= fim && inicios.length < 8; t += duracao) {
            inicios.push(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
          }
          return { modalidade: sv.nome, professor: prof?.nome ?? '', faixa: inicios.length > 0 ? inicios.join(' · ') : `${h.hora_inicio.slice(0, 5)}–${h.hora_fim.slice(0, 5)}` };
        });
      }),
  })).filter((g) => g.itens.length > 0);
  const redesSociais = [
    conteudo?.instagram ? { nome: 'Instagram', url: conteudo.instagram.startsWith('http') ? conteudo.instagram : `https://instagram.com/${conteudo.instagram.replace('@', '')}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="2" width="20" height="20" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg> } : null,
    conteudo?.facebook ? { nome: 'Facebook', url: conteudo.facebook.startsWith('http') ? conteudo.facebook : `https://facebook.com/${conteudo.facebook.replace('@', '')}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M14 9h3l-.5 3H14v9h-3.5v-9H8V9h2.5V7.1C10.5 4.6 12 3 14.6 3H17v3h-1.8c-.9 0-1.2.4-1.2 1.2V9Z" /></svg> } : null,
    conteudo?.tiktok ? { nome: 'TikTok', url: conteudo.tiktok.startsWith('http') ? conteudo.tiktok : `https://tiktok.com/@${conteudo.tiktok.replace('@', '')}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16.6 3c.4 2 1.8 3.6 3.9 3.9v3c-1.5 0-2.9-.5-3.9-1.3v6.6c0 3.4-2.4 5.8-5.6 5.8A5.5 5.5 0 0 1 5.5 15c0-3.2 2.6-5.6 5.9-5.4v3.1c-1.5-.3-2.8.7-2.8 2.3 0 1.4 1.1 2.5 2.5 2.5 1.5 0 2.5-1.1 2.5-2.8V3h3Z" /></svg> } : null,
    conteudo?.youtube ? { nome: 'YouTube', url: conteudo.youtube.startsWith('http') ? conteudo.youtube : `https://youtube.com/@${conteudo.youtube.replace('@', '')}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M22 12s0-3.3-.4-4.8a2.5 2.5 0 0 0-1.8-1.8C18.3 5 12 5 12 5s-6.3 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2C2 8.7 2 12 2 12s0 3.3.4 4.8c.2.9.9 1.6 1.8 1.8 1.5.4 7.8.4 7.8.4s6.3 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.5.4-4.8.4-4.8ZM10 15.5v-7l6 3.5-6 3.5Z" /></svg> } : null,
    empresa.whatsapp_telefone ? { nome: 'WhatsApp', url: `https://wa.me/${empresa.whatsapp_telefone}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2Z" /></svg> } : null,
  ].filter(Boolean) as { nome: string; url: string; icone: React.ReactNode }[];
  const capasPadrao: Record<string, string> = { e: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796680713941-c11a8a53.jpg', a: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796680710441-f003b774.jpg', c: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796680712555-2f28a475.jpg', d: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796680713941-c11a8a53.jpg' };
  const capaPadrao = capasPadrao[tema];
  const capaUrl = conteudo?.foto_capa_url || capaPadrao;
  const fotosExibidas = conteudo?.fotos ?? [];

  return (
    <div className={`site-empresa site-tema-${tema}`} style={{ '--cor-primaria': primaria, '--cor-secundaria': secundaria } as React.CSSProperties}>
      <div className="site-topo">
        <strong>{empresa.nome_exibicao}</strong>
      </div>
      <header className="site-capa">
        <img className="site-capa-img" src={capaUrl} alt="" fetchPriority="high" />
        <div className="site-capa-conteudo">
          {empresa.imagem_url && <img className="site-logo" src={empresa.imagem_url} alt={empresa.nome_exibicao} />}
          <h1>{empresa.nome_exibicao}</h1>
          <p>{conteudo?.titulo || (loja ? 'Conheça nossos produtos e peça pelo WhatsApp.' : academia ? 'Modalidades para todas as idades. Agende sua aula experimental e venha treinar com a gente.' : 'Agende seu horário online, em menos de um minuto.')}</p>
          {conteudo?.avaliacao && <p className="site-avaliacao">★ {conteudo.avaliacao} · avaliação {academia ? 'dos nossos alunos' : 'das nossas clientes'}</p>}
          {ctaPrincipal}
        </div>
      </header>

      <main className="site-corpo">
        <section>
          <div className="site-sobre-nos">
            {(conteudo?.foto_fachada_url || (academia && conteudo?.foto_capa_url)) && (
              <img src={conteudo?.foto_fachada_url || conteudo?.foto_capa_url || ''} alt={`Fachada de ${empresa.nome_exibicao}`} loading="lazy" />
            )}
            <div className="site-sobre-texto">
              <h2>{conteudo?.sobre_titulo || SOBRE_PADRAO[tema].titulo}</h2>
              <p style={{ whiteSpace: 'pre-line' }}>{conteudo?.sobre || SOBRE_PADRAO[tema].texto}</p>
            </div>
          </div>
        </section>

        {produtosSite.length > 0 && (
          <section>
            <h2>Nossos produtos</h2>
            <div className="site-grade">
              {produtosSite.map((p) => (
                <article className="site-card" key={p.id}>
                  {p.imagem_url && <img src={p.imagem_url} alt={p.nome} loading="lazy" style={{ width: '100%', borderRadius: 12, marginBottom: 10 }} />}
                  <h3>{p.nome}</h3>
                  {p.descricao && <p style={{ whiteSpace: 'pre-line' }}>{p.descricao}</p>}
                  <p className="site-preco">{formatarPreco(p.preco)}</p>
                  {whatsDigitos
                    ? <a className="btn" href={linkPedir(`Olá! Quero pedir: ${p.nome} (${formatarPreco(p.preco)}).`)} target="_blank" rel="noreferrer">Pedir pelo WhatsApp</a>
                    : <Link className="btn" to={`/${slug}`}>Pedir</Link>}
                </article>
              ))}
            </div>
          </section>
        )}

        {promocoes.length > 0 && (
          <section>
            <h2>{academia ? 'Planos e ofertas' : 'Promoções'}</h2>
            <div className="site-grade">
              {promocoes.map((p) => {
                const original = precoOriginalServico(p.servico_id);
                return (
                  <article className="site-card site-promocao" key={p.id}>
                    <span className="site-promo-selo">Promoção</span>
                    <h3>{p.titulo}</h3>
                    <p className="site-promo-servico">{p.servico_nome}</p>
                    {p.descricao && <p>{p.descricao}</p>}
                    <p className="site-preco">
                      {original != null && original > p.preco_promocional && <span className="site-preco-antigo">{formatarPreco(original)}</span>}
                      {formatarPreco(p.preco_promocional)}
                    </p>
                    <Link className="btn" to={`/servicos/${slug}?servico=${p.servico_id}&promocao=${p.id}`}>Agendar</Link>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {servicos.length > 0 && (
          <section>
            <h2>{academia ? 'Modalidades' : 'Serviços e preços'}</h2>
            {tema === 'c' ? (
              <div className="site-menu">
                {servicos.map((s) => (
                  <Link className="site-menu-linha" to={`/${slug}`} key={s.id}>
                    <span className="site-menu-nome">{s.nome}<small>{duracaoDe(s.id, Number(s.duracao_minutos))} min</small></span>
                    <span className="site-menu-pontos" aria-hidden="true" />
                    <span className="site-preco">{formatarPreco(precoDe(s.id, Number(s.preco)))}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="site-grade">
                {servicos.map((s) => (
                  <article className="site-card" key={s.id}>
                    <h3 className="site-servico-titulo">{s.nome} <small className="muted">{duracaoDe(s.id, Number(s.duracao_minutos))} min</small></h3>
                    {s.descricao && <p>{s.descricao}</p>}
                    {academia && (() => { const dias = [...new Set(horarios.filter((h) => vinculos.some((v) => v.servico_id === s.id && v.profissional_id === h.profissional_id)).map((h) => DIAS[h.dia_semana]))]; return dias.length ? <p className="muted">{dias.join(' · ')}</p> : null; })()}
                    <div className="site-servico-rodape">
                      <p className="site-preco">{s.aula_regular ? (planosMensalidade.length > 0 ? `a partir de ${formatarPreco(Math.min(...planosMensalidade.map((p) => Number(p.valor))))}/mês` : 'Mensalidade') : `a partir de ${formatarPreco(precoDe(s.id, Number(s.preco)))}`}</p>
                      <Link className="btn" to={`/${slug}`}>{academia ? 'Aula experimental' : 'Agendar'}</Link>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {academia && gradeAcademia.length > 0 && (
          <section>
            <h2>Grade de horários</h2>
            <div className="site-grade-horarios">
              {gradeAcademia.map((g) => (
                <div className="site-grade-dia" key={g.dia}>
                  <h3>{DIAS[g.dia]}</h3>
                  {g.itens.map((it, i) => (
                    <p key={i}><span>{it.modalidade}{it.professor ? ` · ${it.professor.split(' ')[0]}` : ''}</span><strong>{it.faixa}</strong></p>
                  ))}
                </div>
              ))}
            </div>
            <p className="site-seguir"><Link className="btn btn-grande" to={`/${slug}`}>Agendar aula experimental</Link></p>
          </section>
        )}

        {(combos.length > 0 || (academia && planosMensalidade.length > 0)) && (
          <section>
            <h2>{academia ? 'Planos' : 'Combos especiais'}</h2>
            <div className="site-grade">
              {academia && planosMensalidade.map((p) => (
                <article className="site-card site-combo" key={p.id}>
                  <h3>{p.nome}</h3>
                  <p className="site-preco">{formatarPreco(p.valor)}/mês</p>
                  {empresa.whatsapp_telefone ? (
                    <a className="btn" href={`https://wa.me/${empresa.whatsapp_telefone}?text=${encodeURIComponent(`Olá! Quero o plano "${p.nome}" (${formatarPreco(p.valor)}/mês).`)}`} target="_blank" rel="noreferrer">Quero esse plano</a>
                  ) : (
                    <Link className="btn" to={`/${slug}`}>Quero esse plano</Link>
                  )}
                </article>
              ))}
              {combos.map((c) => (
                <article className="site-card site-combo" key={c.id}>
                  <h3>{c.titulo}</h3>
                  {c.descricao && <p>{c.descricao}</p>}
                  <ul className="site-combo-servicos">
                    {c.servicos.map((s) => <li key={s.id}>{s.nome}</li>)}
                  </ul>
                  <p className="site-preco">{formatarPreco(c.preco)}</p>
                  {empresa.whatsapp_telefone ? (
                    <a className="btn" href={`https://wa.me/${empresa.whatsapp_telefone}?text=${encodeURIComponent(`Olá! Quero agendar o combo "${c.titulo}" (${formatarPreco(c.preco)}).`)}`} target="_blank" rel="noreferrer">Agendar combo</a>
                  ) : (
                    <Link className="btn" to={`/${slug}`}>Agendar</Link>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {profissionais.length > 0 && (
          <section>
            <h2>{academia ? (profissionais.length === 1 ? 'Seu professor' : 'Professores') : profissionais.length === 1 ? 'Sobre mim' : 'Nossa equipe'}</h2>
            <div className="site-grade">
              {profissionais.map((p) => (
                <article className="site-card site-prof" key={p.id}>
                  {p.foto_url ? <img src={p.foto_url} alt={p.nome} /> : <span className="site-prof-inicial" aria-hidden="true">{p.nome.charAt(0)}</span>}
                  <div className="site-prof-texto">
                    <h3>{p.nome}</h3>
                    {p.especialidade && <p>{p.especialidade}</p>}
                    {p.descricao && <p className="site-prof-descricao">{p.descricao}</p>}
                    <Link className="btn" to={`/${slug}`}>{academia ? 'Aula experimental' : profissionais.length === 1 ? 'Agendar' : `Agendar com ${p.nome.split(' ')[0]}`}</Link>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {destaques.length > 0 && (
          <section>
            <h2>Destaques do Instagram</h2>
            {categoriasDestaques.length > 1 && (
              <div className="site-filtros">
                <button type="button" className={`site-filtro ${!categoriaDestaque ? 'ativo' : ''}`} onClick={() => setCategoriaDestaque('')}>Todas</button>
                {categoriasDestaques.map((c) => (
                  <button type="button" key={c} className={`site-filtro ${categoriaDestaque === c ? 'ativo' : ''}`} onClick={() => setCategoriaDestaque(c)}>{c}</button>
                ))}
              </div>
            )}
            <div className="site-destaques">
              {destaquesExibidos.map((d) => {
                const conteudoCard = (
                  <>
                    <img src={d.imagem_url} alt={d.legenda || 'Publicação no Instagram'} loading="lazy" />
                    {d.legenda && <p>{d.legenda}</p>}
                  </>
                );
                return d.link ? (
                  <a className="site-destaque" key={d.id} href={d.link} target="_blank" rel="noreferrer">{conteudoCard}</a>
                ) : (
                  <figure className="site-destaque" key={d.id}>{conteudoCard}</figure>
                );
              })}
            </div>
            {conteudo?.instagram && (
              <p className="site-seguir">
                <a className="btn" href={conteudo.instagram.startsWith('http') ? conteudo.instagram : `https://instagram.com/${conteudo.instagram.replace('@', '')}`} target="_blank" rel="noreferrer">Seguir no Instagram</a>
              </p>
            )}
          </section>
        )}

        {fotosExibidas.length > 0 && (
        <section>
          <h2>{academia ? 'O tatame' : loja ? 'Galeria de fotos' : 'Nosso trabalho'}</h2>
          <div className="site-fotos">
            {fotosExibidas.map((f, i) => <img key={i} src={f} alt={`Foto ${i + 1} de ${empresa.nome_exibicao}`} loading="lazy" />)}
          </div>
        </section>
        )}

        {depoimentos.length > 0 && (
          <section>
            <h2>{academia ? 'Quem treina aqui' : 'O que dizem os clientes'}</h2>
            <div className="site-grade">
              {depoimentos.map((d, i) => (
                <article className="site-card site-depoimento" key={i}>
                  <p className="site-estrelas" aria-label="5 estrelas">★★★★★</p>
                  <p>“{d.texto}”</p>
                  <p className="site-depoimento-nome">
                    {d.foto_url && <img className="site-depoimento-foto" src={d.foto_url} alt={d.nome} loading="lazy" />}
                    {d.nome}
                  </p>
                </article>
              ))}
            </div>
          </section>
        )}

        <section className="site-contato">
          <div className="landing-ctas">
            {ctaPrincipal}
          </div>
        </section>
        {conteudo?.endereco && (
          <section className="site-mapa">
            <iframe
              title={`Mapa de ${empresa.nome_exibicao}`}
              src={`https://www.google.com/maps?q=${encodeURIComponent(conteudo.endereco)}&output=embed`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </section>
        )}
      </main>

      <footer className="site-rodape">
        <div className="site-rodape-colunas">
          {conteudo?.endereco && (
            <div className="site-rodape-contato">
              <strong>Endereço</strong>
              <p><a className="site-endereco-rodape site-endereco-mapa" href={`https://www.google.com/maps/search/${encodeURIComponent(conteudo.endereco)}`} target="_blank" rel="noreferrer"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" /></svg>{conteudo.endereco}</a></p>
            </div>
          )}
          {redesSociais.length > 0 && (
            <div className="site-rodape-contato">
              <strong>Redes Sociais</strong>
              <div className="site-redes">
                {redesSociais.map((r) => (
                  <a key={r.nome} href={r.url} target="_blank" rel="noreferrer" aria-label={r.nome} title={r.nome}>{r.icone}</a>
                ))}
              </div>
            </div>
          )}
          <div className="site-rodape-contato">
            <strong>Contato</strong>
            {empresa.whatsapp_telefone && <p><span>Telefone</span><a className="site-endereco-rodape" href={`tel:+${empresa.whatsapp_telefone}`}>{formatarTelefone(empresa.whatsapp_telefone)}</a></p>}
            {(conteudo?.email_contato || empresa.email) && <p><span>E-mail</span><a className="site-endereco-rodape" href={`mailto:${conteudo?.email_contato || empresa.email}`}>{conteudo?.email_contato || empresa.email}</a></p>}
          </div>
          {horariosAgrupados.some((h) => h.faixa !== 'Fechado') && (
          <div>
            <strong>Horários de funcionamento</strong>
            <div className="site-horarios">
              {horariosAgrupados.map((h) => (
                <p key={h.rotulo}><span>{h.rotulo}</span><strong>{h.faixa}</strong></p>
              ))}
            </div>
          </div>
          )}
        </div>
        <p className="site-credito">Desenvolvido por <a href="/">Plin Web</a></p>
      </footer>

      <div className="site-cta-fixo">
        {empresa.whatsapp_telefone && (
          <a className="site-whats-flutuante" href={`https://wa.me/${empresa.whatsapp_telefone}`} target="_blank" rel="noreferrer" aria-label="Chamar no WhatsApp">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2Z" /></svg>
          </a>
        )}
      </div>
    </div>
  );
}
