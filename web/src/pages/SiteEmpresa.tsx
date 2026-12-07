import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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
  } | null;
  profissionais: { id: string; nome: string; especialidade: string | null; foto_url: string | null; descricao?: string | null }[];
  servicos: { id: string; nome: string; descricao: string | null; preco: number; duracao_minutos: number }[];
  vinculos: { profissional_id: string; servico_id: string; preco: number | null; duracao_minutos: number | null }[];
  horarios: { profissional_id: string; dia_semana: number; hora_inicio: string; hora_fim: string }[];
}

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export default function SiteEmpresa() {
  const { empresa: slug = '' } = useParams();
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
  const precoDe = (servicoId: string, fallback: number) => {
    const precos = vinculos.filter((v) => v.servico_id === servicoId && v.preco != null).map((v) => Number(v.preco));
    return precos.length ? Math.min(...precos) : fallback;
  };
  const horariosTexto = (profId: string) => {
    const hs = horarios.filter((h) => h.profissional_id === profId);
    if (!hs.length) return null;
    return hs.map((h) => `${DIAS[h.dia_semana]} ${h.hora_inicio.slice(0, 5)}–${h.hora_fim.slice(0, 5)}`).join(' · ');
  };

  return (
    <div className="site-empresa" style={{ '--cor-primaria': primaria } as React.CSSProperties}>
      <header className="site-capa" style={conteudo?.foto_capa_url ? { backgroundImage: `linear-gradient(rgba(0,0,0,.45), rgba(0,0,0,.45)), url(${conteudo.foto_capa_url})` } : { background: `linear-gradient(140deg, ${primaria}, ${empresa.cor_secundaria ?? '#EC4899'})` }}>
        {empresa.imagem_url && <img className="site-logo" src={empresa.imagem_url} alt={empresa.nome_exibicao} />}
        <h1>{conteudo?.titulo || empresa.nome_exibicao}</h1>
        <p>Agende seu horário online, em menos de um minuto.</p>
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
            <div className="site-grade">
              {servicos.map((s) => (
                <article className="site-card" key={s.id}>
                  <h3>{s.nome}</h3>
                  {s.descricao && <p>{s.descricao}</p>}
                  <p className="site-preco">a partir de {formatarPreco(precoDe(s.id, Number(s.preco)))}</p>
                  <Link className="btn" to={`/${slug}`}>Agendar</Link>
                </article>
              ))}
            </div>
          </section>
        )}

        {profissionais.length > 0 && (
          <section>
            <h2>Nossa equipe</h2>
            <div className="site-grade">
              {profissionais.map((p) => (
                <article className="site-card site-prof" key={p.id}>
                  {p.foto_url && <img src={p.foto_url} alt={p.nome} />}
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

        {conteudo?.fotos && conteudo.fotos.length > 0 && (
          <section>
            <h2>Nosso trabalho</h2>
            <div className="site-fotos">
              {conteudo.fotos.map((f, i) => <img key={i} src={f} alt={`Foto ${i + 1} de ${empresa.nome_exibicao}`} loading="lazy" />)}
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
          </div>
        </section>
      </main>

      <footer className="site-rodape">
        <p>{empresa.nome_exibicao} · Agendamento online com <a href="/">PlinWeb</a></p>
      </footer>
    </div>
  );
}
