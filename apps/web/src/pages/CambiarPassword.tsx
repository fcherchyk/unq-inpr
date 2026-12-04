import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { post, type Usuario } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Logo } from '../components/Logo.tsx';

export function CambiarPassword() {
  const { usuario, setUsuario, cargando } = useAuth();
  const nav = useNavigate();
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [error, setError] = useState('');
  if (!cargando && !usuario) return <Navigate to="/login" replace />;

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (nueva !== repetida) return setError('Las contraseñas nuevas no coinciden.');
    try {
      const r = await post<{ usuario: Usuario }>('/api/auth/cambiar-password', { actual, nueva });
      setUsuario(r.usuario);
      nav('/');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="auth">
      <form onSubmit={enviar} className="card">
        <div className="auth-logo"><Logo size={56} /></div>
        <h1>Elegí tu contraseña</h1>
        {usuario?.password_temporal && <p className="muted">Estás usando una contraseña temporal. Antes de seguir, elegí una propia (mínimo 8 caracteres, con letras y números).</p>}
        <label>
          Contraseña actual
          <input type="password" autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} required />
        </label>
        <label>
          Contraseña nueva
          <input type="password" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} required minLength={8} />
        </label>
        <label>
          Repetila
          <input type="password" autoComplete="new-password" value={repetida} onChange={(e) => setRepetida(e.target.value)} required />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary">Guardar</button>
      </form>
    </div>
  );
}
