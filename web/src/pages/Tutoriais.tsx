import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { GUIAS, slugTopico } from '../tutoriaisConteudo';

type Tutorial = { chave: string; titulo: string; descricao: string; video_url: string | null; ordem: number };
type VideoTopico = { chave: string; topico: string; video_url: string };

/** Guias escritos de cada aba (complementam os vídeos). */

export default function Tutoriais() {
  const { chave: chaveUrl } = useParams();
  const navigate = useNavigate();
  const [tutoriais, setTutoriais] = useState<Tutorial[]>([]);
  const [videos, setVideos] = useState<VideoTopico[]>([]);
  const [videoAberto, setVideoAberto] = useState('');
  const [ativo, setAtivo] = useState<string>('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    api<{ tutoriais: Tutorial[]; videos?: VideoTopico[] }>('/api/tutoriais')
      .then((r) => {
        setTutoriais(r.tutoriais);
        setVideos(r.videos ?? []);
        const inicial = r.tutoriais.find((t) => t.chave === chaveUrl) ?? r.tutoriais[0];
        if (inicial) setAtivo(inicial.chave);
      })
      .catch(() => setTutoriais([]))
      .finally(() => setCarregando(false));
    }, [chaveUrl]);

  function trocarAba(chave: string) {
    setAtivo(chave);
    navigate(`/tutoriais/${chave}`, { replace: true });
  }

  const atual = tutoriais.find((t) => t.chave === ativo);
  const videoDoTopico = (chave: string, topico: string) => videos.find((v) => v.chave === chave && v.topico === topico)?.video_url;

  useEffect(() => {
    if (!ativo) return;
    const hash = window.location.hash.replace('#', '');
    if (!hash) return;
    const alvo = document.getElementById(hash);
    if (alvo) window.setTimeout(() => alvo.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  }, [ativo, videos]);

  return (
    <div className="landing">
      <header className="landing-topo">
        <a className="landing-logo" href="/"><img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796675331297-5cf89d73.png" alt="PlinWeb" /></a>
        <nav className="landing-nav">
          <a href="/">Início</a>
          <a href="/#planos">Planos</a>
          <a href="/#perguntas">Perguntas</a>
        </nav>
        <Link className="btn" to="/cadastro">Cadastrar minha empresa</Link>
      </header>

      <main className="tutoriais-main">
        <p className="landing-eyebrow">Aprenda a usar</p>
        <h1 className="tutoriais-titulo">Tutoriais</h1>
        <p className="tutoriais-sub">Cada aba do painel é dividida em assuntos, e cada assunto tem um vídeo curto e a explicação escrita. Assista só o que você precisa.</p>

        {carregando ? (
          <p className="muted" style={{ textAlign: 'center' }}>Carregando tutoriais…</p>
        ) : tutoriais.length === 0 ? (
          <div className="card" style={{ textAlign: 'center' }}>
            <p>Os vídeos de tutorial estão sendo preparados. Volte em breve!</p>
          </div>
        ) : (
          <>
            <div className="abas tutoriais-abas">
              {tutoriais.map((t) => (
                <button key={t.chave} className={ativo === t.chave ? 'ativa' : ''} onClick={() => trocarAba(t.chave)}>
                  {t.titulo}
                </button>
              ))}
            </div>
            {atual && (
              <section className="card tutoriais-cartao">
                <h2>{atual.titulo}</h2>
                <p className="muted">{atual.descricao}</p>
                {GUIAS[atual.chave] && (
                  <div className="tutoriais-guia">
                    <p>{GUIAS[atual.chave].intro}</p>
                    <p className="muted">Cada assunto tem um vídeo curto e a explicação escrita logo abaixo. Toque no assunto que você procura:</p>
                    <div className="abas" style={{ flexWrap: 'wrap' }}>
                      {GUIAS[atual.chave].secoes.map((s) => (
                        <button key={s.titulo} onClick={() => document.getElementById(slugTopico(s.titulo))?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{s.titulo}</button>
                      ))}
                    </div>
                    {GUIAS[atual.chave].secoes.map((s, i) => {
                      const slug = slugTopico(s.titulo);
                      const video = videoDoTopico(atual.chave, slug);
                      return (
                      <div key={slug} id={slug} className="tutoriais-topico" style={{ scrollMarginTop: 90 }}>
                        <h4>{i + 1}. {s.titulo}</h4>
                        {video ? (
                          videoAberto === slug ? (
                            <video key={video} className="tutoriais-video" src={video} controls playsInline autoPlay preload="metadata" />
                          ) : (
                            <button className="tutoriais-em-breve" style={{ width: '100%', cursor: 'pointer', border: 'none' }} onClick={() => setVideoAberto(slug)}>
                              <span className="tutoriais-play">▶</span>
                              <p><strong>Assistir ao vídeo curto</strong></p>
                              <p className="muted">Toque para carregar e assistir — o vídeo só baixa quando você pede.</p>
                            </button>
                          )
                        ) : (
                          <div className="tutoriais-em-breve">
                            <span className="tutoriais-play">▶</span>
                            <p><strong>Vídeo em breve</strong></p>
                            <p className="muted">Enquanto o vídeo não sai, a explicação escrita abaixo resolve.</p>
                          </div>
                        )}
                        <div className={i % 2 === 1 ? 'tutoriais-secao invertida' : 'tutoriais-secao'}>
                          <div className="tutoriais-secao-texto">
                            <p>{s.texto}</p>
                          </div>
                          {s.imagem && (
                            <figure className="tutoriais-figura">
                              <img src={s.imagem} alt={s.legenda ?? s.titulo} loading="lazy" />
                              {s.legenda && <figcaption>{s.legenda}</figcaption>}
                            </figure>
                          )}
                        </div>
                      </div>
                      );
                    })}
                    {GUIAS[atual.chave].dica && <p className="tutoriais-dica"><strong>Dica:</strong> {GUIAS[atual.chave].dica}</p>}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      <footer className="landing-rodape">
        <p><strong>PlinWeb</strong> — sistema de agendamento online para negócios que trabalham com horário marcado.</p>
        <p className="muted">Plin Web · pw.tec.br</p>
      </footer>
    </div>
  );
}
