import { useState } from 'react';

interface Props {
  value: string;
  onChange: (valor: string) => void;
  required?: boolean;
  minLength?: number;
  autoComplete?: string;
  /** Indicador ao final do campo (usado no "confirmar senha"):
   *  'ok' mostra o check verde, 'erro' o X vermelho. */
  indicador?: 'ok' | 'erro' | null;
}

function IconeOlho({ aberto }: { aberto: boolean }) {
  return aberto ? (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ) : (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

/** Campo de senha com botão de olho para mostrar/ocultar o texto. */
export default function CampoSenha({ value, onChange, required, minLength, autoComplete, indicador }: Props) {
  const [visivel, setVisivel] = useState(false);
  return (
    <div className="campo-senha">
      <input
        type={visivel ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        minLength={minLength}
        autoComplete={autoComplete}
      />
      {indicador === 'ok' && (
        <span className="check-senha ok" title="As senhas conferem" aria-label="As senhas conferem">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </span>
      )}
      {indicador === 'erro' && (
        <span className="check-senha erro" title="As senhas não conferem" aria-label="As senhas não conferem">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </span>
      )}
      <button
        type="button"
        className="olho-senha"
        onClick={() => setVisivel((v) => !v)}
        aria-label={visivel ? 'Ocultar senha' : 'Mostrar senha'}
        title={visivel ? 'Ocultar senha' : 'Mostrar senha'}
      >
        <IconeOlho aberto={visivel} />
      </button>
    </div>
  );
}
