import { useMemo, useState } from 'react';

/** Cores básicas da prancheta (nome amigável + matiz). */
const CORES_BASICAS: { nome: string; hex: string }[] = [
  { nome: 'Roxo', hex: '#7C3AED' },
  { nome: 'Rosa', hex: '#EC4899' },
  { nome: 'Vermelho', hex: '#DC2626' },
  { nome: 'Laranja', hex: '#EA580C' },
  { nome: 'Amarelo', hex: '#EAB308' },
  { nome: 'Verde', hex: '#16A34A' },
  { nome: 'Verde-água', hex: '#0D9488' },
  { nome: 'Azul', hex: '#2563EB' },
  { nome: 'Azul-claro', hex: '#0284C7' },
  { nome: 'Marrom', hex: '#92400E' },
  { nome: 'Cinza', hex: '#6B7280' },
  { nome: 'Preto', hex: '#111827' },
];

function hexParaHsl(hex: string): [number, number, number] {
  const limpo = hex.replace('#', '');
  const r = parseInt(limpo.slice(0, 2), 16) / 255;
  const g = parseInt(limpo.slice(2, 4), 16) / 255;
  const b = parseInt(limpo.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return [h, s * 100, l * 100];
}

function hslParaHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const para = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${para(r)}${para(g)}${para(b)}`;
}

/** Variações (do clarinho ao escuro) de uma cor básica. */
function variacoes(hex: string): string[] {
  const [h, s] = hexParaHsl(hex);
  const saturacao = Math.max(s, 45);
  return [88, 76, 64, 52, 42, 32, 22].map((l) => hslParaHex(h, saturacao, l));
}

interface Props {
  rotulo: string;
  valor: string;
  aoMudar: (hex: string) => void;
}

/**
 * Seletor de cor pensado pra quem não sabe o código da cor:
 * clica no campo, abre a prancheta de cores básicas; clicando numa
 * cor, aparecem as variações dela; clicando numa variação, ela fica
 * salva e o campo mostra a cor escolhida.
 */
export default function CampoCor({ rotulo, valor, aoMudar }: Props) {
  const [aberto, setAberto] = useState(false);
  const [basica, setBasica] = useState<string | null>(null);
  const corAtual = /^#[0-9A-Fa-f]{6}$/.test(valor) ? valor.toUpperCase() : '#7C3AED';
  const tons = useMemo(() => (basica ? variacoes(basica) : []), [basica]);

  function escolher(hex: string) {
    aoMudar(hex);
    setAberto(false);
    setBasica(null);
  }

  return (
    <div className="campo-cor">
      <label>{rotulo}</label>
      <button type="button" className="campo-cor-botao" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
        <span className="campo-cor-amostra" style={{ background: corAtual }} />
        <span>{corAtual}</span>
        <span className="campo-cor-seta" aria-hidden="true">▾</span>
      </button>
      {aberto && (
        <div className="campo-cor-prancheta">
          {!basica ? (
            <>
              <p className="campo-cor-titulo">Escolha uma cor</p>
              <div className="campo-cor-grade">
                {CORES_BASICAS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    className="campo-cor-item"
                    title={c.nome}
                    aria-label={c.nome}
                    style={{ background: c.hex }}
                    onClick={() => setBasica(c.hex)}
                  />
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="campo-cor-titulo">Agora escolha o tom</p>
              <div className="campo-cor-grade">
                {tons.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`campo-cor-item${hex === corAtual ? ' selecionada' : ''}`}
                    title={hex}
                    aria-label={`Tom ${hex}`}
                    style={{ background: hex }}
                    onClick={() => escolher(hex)}
                  />
                ))}
              </div>
              <button type="button" className="link-texto" onClick={() => setBasica(null)}>← Voltar pras cores</button>
            </>
          )}
          <div className="campo-cor-manual">
            <span>Ou escolha qualquer cor:</span>
            <input type="color" value={corAtual} onChange={(e) => escolher(e.target.value.toUpperCase())} aria-label="Escolher qualquer cor" />
          </div>
        </div>
      )}
    </div>
  );
}
