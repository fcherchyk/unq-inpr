import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { post, type Usuario } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Logo } from '../components/Logo.tsx';
import { TituloTerminal } from '../components/TituloTerminal.tsx';

export function Login() {
  const { usuario, setUsuario } = useAuth();
  const nav = useNavigate();
  const [identificador, setIdentificador] = useState('');
  const [params] = useSearchParams();
  const motivo = params.get('motivo');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  if (usuario && !usuario.password_temporal) return <Navigate to="/" replace />;

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setEnviando(true);
    try {
      const r = await post<{ usuario: Usuario }>('/api/auth/login', { usuario: identificador, password });
      setUsuario(r.usuario);
      nav(r.usuario.password_temporal ? '/cambiar-password' : '/');
    } catch (err) {
      setError((err as Error).message);
      setPassword('');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="auth">
      {/* the browser should not remember who logged in: no autocomplete on any field */}
      <form onSubmit={enviar} className="card" autoComplete="off">
        <div className="auth-logo"><Logo size={56} /></div>
        <TituloTerminal como="h1" texto="Introducción a la Programación" className="auth-titulo" />
        {motivo === 'inactividad' && <p className="aviso">Se cerró tu sesión después de 30 minutos sin actividad. Volvé a entrar.</p>}
        {motivo === 'sesion' && <p className="aviso">Tu sesión terminó. Volvé a entrar.</p>}
        <p className="muted centrado">Entrá con tu usuario o tu email.</p>
        <label>
          Usuario o email
          <input
            type="text"
            name="identificador-ingreso"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={identificador}
            onChange={(e) => setIdentificador(e.target.value)}
            required
            autoFocus
          />
        </label>
        <label>
          Contraseña
          <input type="password" name="clave-ingreso" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
        <p className="centrado small"><Link to="/olvide">Olvidé mi contraseña</Link></p>
      </form>
    </div>
  );
}
