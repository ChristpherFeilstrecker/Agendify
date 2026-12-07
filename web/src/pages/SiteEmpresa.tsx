import { useEffect, useState } from 'react';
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
  };
  conteudo: {
    titulo: string | null;
    sobre: string | null;
    foto_capa_url: string | null;
    fotos: string[];
    instagram: string | null;
    endereco: string | null;
    tema?: string | null;
    depoimentos?: { nome: string; texto: string }[] | null;
    avaliacao?: string | null;
  } | null;
  profissionais: { id: string; nome: string; especialidade: string | null; foto_url: string | null; descricao?: string | null }[];
  servicos: { id: string; nome: string; descricao: string | null; preco: number; duracao_minutos: number }[];
  vinculos: { profissional_id: string; servico_id: string; preco: number | null; duracao_minutos: number | null }[];
  horarios: { profissional_id: string; dia_semana: number; hora_inicio: string; hora_fim: string }[];
}

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export default function SiteEmpresa() {
  const { empresa: slug = '' } = useParams();
  const [busca] = useSearchParams();
  const [site, setSite] = useState<SitePublico | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    api<SitePublico>(`/api/${slug}/site`)
      .then((s) => {
        setSite(s);
        salvarBrandingCache(slug, s.empresa);
        document.title = `${s.empresa.nome_exibicao} | Agendamento online`;
      })
      .catch((err: Error) => setErro(err.message));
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
    if (cache) {
      return (
        <div className="site-empresa" style={{ '--cor-primaria': cache.cor_primaria || '#7C3AED' } as React.CSSProperties}>
          <header className="site-capa" style={{ background: `linear-gradient(140deg, ${cache.cor_primaria || '#7C3AED'}, ${cache.cor_secundaria || '#EC4899'})` }}>
            {cache.imagem_url && <img className="site-logo" src={cache.imagem_url} alt={cache.nome_exibicao} />}
            <h1>{cache.nome_exibicao}</h1>
            <p>Agende seu horário online, em menos de um minuto.</p>
          </header>
          <main className="site-corpo"><p className="muted">Carregando…</p></main>
        </div>
      );
    }
    return <div className="container"><div className="card"><p>Carregando…</p></div></div>;
  }

  const { empresa, conteudo, profissionais, servicos, vinculos, horarios } = site;
  const primaria = empresa.cor_primaria ?? '#7C3AED';
  const secundaria = empresa.cor_secundaria ?? '#EC4899';
  const modeloPreview = busca.get('modelo');
  const tema = modeloPreview === 'c' || modeloPreview === 'd' || modeloPreview === 'a'
    ? modeloPreview
    : conteudo?.tema === 'c' || conteudo?.tema === 'd' ? conteudo.tema : 'a';
  const depoimentos = conteudo?.depoimentos ?? [];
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
  const horariosGerais = (() => {
    const porDia = new Map<number, { ini: string; fim: string }>();
    for (const h of horarios) {
      const atual = porDia.get(h.dia_semana);
      if (!atual) porDia.set(h.dia_semana, { ini: h.hora_inicio, fim: h.hora_fim });
      else {
        if (h.hora_inicio < atual.ini) atual.ini = h.hora_inicio;
        if (h.hora_fim > atual.fim) atual.fim = h.hora_fim;
      }
    }
    return [1, 2, 3, 4, 5, 6, 0]
      .filter((d) => porDia.has(d))
      .map((d) => ({ dia: DIAS[d], faixa: `${porDia.get(d)!.ini.slice(0, 5)}–${porDia.get(d)!.fim.slice(0, 5)}` }));
  })();
  const capasPadrao: Record<string, string> = { a: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796638733947-05587be0.jpg', c: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796638736315-75219d11.jpg', d: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796638738247-3d4abc33.jpg' };
  const capaPadrao = capasPadrao[tema];
  const capaStyle = { backgroundImage: `linear-gradient(rgba(0,0,0,.5), rgba(0,0,0,.55)), url(${conteudo?.foto_capa_url || capaPadrao})` };
  const fotosExibidas = conteudo?.fotos && conteudo.fotos.length > 0 ? conteudo.fotos : ['https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796638740272-d62bf313.jpg', 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796638742576-9d3955e8.jpg', 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796638744691-74f981f2.jpg'];

  return (
    <div className={`site-empresa site-tema-${tema}`} style={{ '--cor-primaria': primaria, '--cor-secundaria': secundaria } as React.CSSProperties}>
      <header className="site-topo">
        {empresa.imagem_url && <img className="site-topo-logo" src={empresa.imagem_url} alt={empresa.nome_exibicao} />}
        <strong>{empresa.nome_exibicao}</strong>
        <Link className="btn site-topo-btn" to={`/${slug}`}>Agendar</Link>
      </header>

      <header className="site-capa" style={capaStyle}>
        {empresa.imagem_url && <img className="site-logo" src={empresa.imagem_url} alt={empresa.nome_exibicao} />}
        <h1>{conteudo?.titulo || empresa.nome_exibicao}</h1>
        <p>Agende seu horário online, em menos de um minuto.</p>
        {conteudo?.avaliacao && <p className="site-avaliacao">★ {conteudo.avaliacao} · avaliação das nossas clientes</p>}
        <Link className="btn btn-grande" to={`/${slug}`}>Agendar agora</Link>
      </header>

      <main className="site-corpo">
        {conteudo?.sobre && (
          <section>
            <h2>Sobre nós</h2>
            <p style={{ whiteSpace: 'pre-line' }}>{conteudo.sobre}</p>
          </section>
        )}

        {servicos.length > 0 && (
          <section>
            <h2>Serviços e preços</h2>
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
                    <h3>{s.nome}</h3>
                    {s.descricao && <p>{s.descricao}</p>}
                    <p className="site-preco">a partir de {formatarPreco(precoDe(s.id, Number(s.preco)))}</p>
                    <p className="muted">{duracaoDe(s.id, Number(s.duracao_minutos))} min</p>
                    <Link className="btn" to={`/${slug}`}>Agendar</Link>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {profissionais.length > 0 && (
          <section>
            <h2>Nossa equipe</h2>
            <div className="site-grade">
              {profissionais.map((p) => (
                <article className="site-card site-prof" key={p.id}>
                  {p.foto_url ? <img src={p.foto_url} alt={p.nome} /> : <span className="site-prof-inicial" aria-hidden="true">{p.nome.charAt(0)}</span>}
                  <h3>{p.nome}</h3>
                  {p.especialidade && <p>{p.especialidade}</p>}
                  {p.descricao && <p className="site-prof-descricao">{p.descricao}</p>}
                  {horariosTexto(p.id) && <p className="muted">{horariosTexto(p.id)}</p>}
                  <Link className="btn" to={`/${slug}`}>Agendar com {p.nome.split(' ')[0]}</Link>
                </article>
              ))}
            </div>
          </section>
        )}

        <section>
          <h2>Nosso trabalho</h2>
          <div className="site-fotos">
            {fotosExibidas.map((f, i) => <img key={i} src={f} alt={`Foto ${i + 1} de ${empresa.nome_exibicao}`} loading="lazy" />)}
          </div>
        </section>

        {depoimentos.length > 0 && (
          <section>
            <h2>O que dizem nossas clientes</h2>
            <div className="site-grade">
              {depoimentos.map((d, i) => (
                <article className="site-card site-depoimento" key={i}>
                  <p className="site-estrelas" aria-label="5 estrelas">★★★★★</p>
                  <p>“{d.texto}”</p>
                  <p className="site-depoimento-nome">{d.nome}</p>
                </article>
              ))}
            </div>
          </section>
        )}

        {horariosGerais.length > 0 && (
          <section>
            <h2>Horários de funcionamento</h2>
            <div className="site-horarios">
              {horariosGerais.map((h) => (
                <p key={h.dia}><span>{h.dia}</span><strong>{h.faixa}</strong></p>
              ))}
            </div>
          </section>
        )}

        <section className="site-contato">
          <h2>Contato</h2>
          {conteudo?.endereco && <p>{conteudo.endereco}</p>}
          {conteudo?.instagram && <p>Instagram: {conteudo.instagram}</p>}
          <div className="landing-ctas">
            <Link className="btn btn-grande" to={`/${slug}`}>Agendar agora</Link>
            {empresa.whatsapp_telefone && (
              <a className="btn btn-secundario btn-grande" href={`https://wa.me/${empresa.whatsapp_telefone}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>
            )}
            {conteudo?.endereco && (
              <a className="btn btn-secundario btn-grande" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(conteudo.endereco)}`} target="_blank" rel="noreferrer">Ver no mapa</a>
            )}
          </div>
        </section>
      </main>

      <footer className="site-rodape">
        <p>{empresa.nome_exibicao} · Agendamento online com <a href="/">PlinWeb</a></p>
      </footer>

      <div className="site-cta-fixo">
        <Link className="btn btn-grande" to={`/${slug}`}>Agendar agora</Link>
        {empresa.whatsapp_telefone && (
          <a className="site-whats-flutuante" href={`https://wa.me/${empresa.whatsapp_telefone}`} target="_blank" rel="noreferrer" aria-label="Chamar no WhatsApp">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2Z" /></svg>
          </a>
        )}
      </div>
    </div>
  );
}
