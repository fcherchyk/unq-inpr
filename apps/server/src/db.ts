import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

/** Minimal database interface, compatible with `pg` so production can swap PGlite for a real Postgres. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
  transaction<T>(fn: (tx: Pick<Db, 'query'>) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** dataDir undefined → in-memory database (tests). */
export async function openPglite(dataDir?: string): Promise<Db> {
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  return {
    query: (sql, params) => pg.query(sql, params) as never,
    exec: (sql) => pg.exec(sql),
    transaction: (fn) => pg.transaction((tx) => fn({ query: (sql, params) => tx.query(sql, params) as never })),
    close: () => pg.close(),
  };
}

/** A real Postgres (production): `DATABASE_URL=postgres://user:pass@host:5432/db`. */
export async function openPostgres(url: string): Promise<Db> {
  const ssl = /[?&]sslmode=(require|verify)/.test(url) ? { rejectUnauthorized: !/sslmode=require/.test(url) } : undefined;
  const pool = new pg.Pool({ connectionString: url, ssl, max: Number(process.env.DB_POOL ?? 10) });
  await pool.query('SELECT 1');
  return {
    query: (sql, params) => pool.query(sql, params as unknown[]) as never,
    exec: (sql) => pool.query(sql),
    async transaction(fn) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const r = await fn({ query: (sql, params) => c.query(sql, params as unknown[]) as never });
        await c.query('COMMIT');
        return r;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    close: () => pool.end(),
  };
}

const MIGRATIONS: string[] = [
  /* 001 */ `
  CREATE TABLE usuarios (
    id serial PRIMARY KEY,
    email text NOT NULL UNIQUE,
    nombre text NOT NULL,
    rol text NOT NULL CHECK (rol IN ('alumno','ayudante','docente','admin')),
    password_hash text,
    password_temporal boolean NOT NULL DEFAULT true,
    password_expira timestamptz,
    activo boolean NOT NULL DEFAULT true,
    creado timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE sesiones (
    token text PRIMARY KEY,
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    expira timestamptz NOT NULL
  );
  CREATE TABLE contenido_versiones (
    id serial PRIMARY KEY,
    guia jsonb NOT NULL,
    creado timestamptz NOT NULL DEFAULT now(),
    creado_por int REFERENCES usuarios(id)
  );
  CREATE TABLE herramientas_habilitadas (
    herramienta text PRIMARY KEY,
    habilitada timestamptz NOT NULL DEFAULT now(),
    habilitada_por int REFERENCES usuarios(id)
  );
  CREATE TABLE progreso (
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ejercicio text NOT NULL,
    estado text NOT NULL CHECK (estado IN ('en_progreso','tests_fallidos','tests_ok')),
    revision text CHECK (revision IN ('to_review','reviewed_ok','commented','rework')),
    entregas int NOT NULL DEFAULT 0,
    actualizado timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_id, ejercicio)
  );
  CREATE TABLE borradores (
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ejercicio text NOT NULL,
    codigo text NOT NULL,
    actualizado timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_id, ejercicio)
  );
  CREATE TABLE entregas (
    id serial PRIMARY KEY,
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ejercicio text NOT NULL,
    codigo text NOT NULL,
    aprobada boolean NOT NULL,
    resultado jsonb NOT NULL,
    creado timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX entregas_usuario_ejercicio ON entregas (usuario_id, ejercicio, id DESC);
  CREATE TABLE pedidos_revision (
    id serial PRIMARY KEY,
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ejercicio text NOT NULL,
    unidad text NOT NULL,
    creado timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE historial_revision (
    id serial PRIMARY KEY,
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ejercicio text NOT NULL,
    revision text,
    por int NOT NULL REFERENCES usuarios(id),
    creado timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE comentarios (
    id serial PRIMARY KEY,
    alumno_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ejercicio text NOT NULL,
    autor_id int NOT NULL REFERENCES usuarios(id),
    entrega_id int REFERENCES entregas(id) ON DELETE SET NULL,
    tipo text NOT NULL CHECK (tipo IN ('linea','bloque','ejercicio')),
    linea_desde int,
    linea_hasta int,
    texto text NOT NULL,
    creado timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX comentarios_alumno_ejercicio ON comentarios (alumno_id, ejercicio);
  `,
  /* 002: un usuario puede tener varios perfiles; se recuerda el último elegido */ `
  CREATE TABLE perfiles (
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    rol text NOT NULL CHECK (rol IN ('alumno','ayudante','docente','admin')),
    creado timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_id, rol)
  );
  INSERT INTO perfiles (usuario_id, rol) SELECT id, rol FROM usuarios;
  ALTER TABLE usuarios RENAME COLUMN rol TO perfil_actual;
  ALTER TABLE usuarios ALTER COLUMN perfil_actual DROP NOT NULL;
  `,
  /* 003: cursos — solo agrupan alumnos (para filtrar progreso y bandeja); todo el staff ve todos */ `
  CREATE TABLE cursos (
    id serial PRIMARY KEY,
    nombre text NOT NULL UNIQUE,
    creado timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE alumnos_cursos (
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    curso_id int NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
    PRIMARY KEY (usuario_id, curso_id)
  );
  CREATE INDEX alumnos_cursos_curso ON alumnos_cursos (curso_id);
  `,
  /* 004: "olvidé mi contraseña" — se guarda solo el hash del token del enlace */ `
  CREATE TABLE restablecer_password (
    token_hash text PRIMARY KEY,
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    expira timestamptz NOT NULL,
    usado timestamptz,
    creado timestamptz NOT NULL DEFAULT now()
  );
  `,
  /* 005: nombre de usuario opcional para entrar (además del email); el email deja de ser obligatorio */ `
  ALTER TABLE usuarios ADD COLUMN usuario text UNIQUE;
  ALTER TABLE usuarios ALTER COLUMN email DROP NOT NULL;
  ALTER TABLE usuarios ADD CONSTRAINT usuarios_identificable CHECK (email IS NOT NULL OR usuario IS NOT NULL);
  `,
  /* 006: respuestas a los comentarios de revisión, y avisos (dentro de la app y, si la persona quiere, por mail) */ `
  CREATE TABLE respuestas (
    id serial PRIMARY KEY,
    comentario_id int NOT NULL REFERENCES comentarios(id) ON DELETE CASCADE,
    autor_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    texto text NOT NULL,
    creado timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX respuestas_comentario ON respuestas (comentario_id, id);
  CREATE TABLE avisos (
    id serial PRIMARY KEY,
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    tipo text NOT NULL CHECK (tipo IN ('comentario', 'respuesta', 'revision')),
    texto text NOT NULL,
    link text NOT NULL,
    mail boolean NOT NULL DEFAULT false,
    creado timestamptz NOT NULL DEFAULT now(),
    leido timestamptz
  );
  CREATE INDEX avisos_usuario ON avisos (usuario_id, id DESC);
  ALTER TABLE usuarios ADD COLUMN avisos_mail boolean NOT NULL DEFAULT true;
  `,
  /* 007: pistas que vio cada alumno/a en cada ejercicio (antes quedaban solo en el navegador) */ `
  CREATE TABLE pistas_vistas (
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ejercicio text NOT NULL,
    pista int NOT NULL,
    vista timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_id, ejercicio, pista)
  );
  `,
  /* 008: páginas de texto (bienvenida, accesos, reglamento, novedades), resoluciones compartidas y clases en vivo */ `
  CREATE TABLE paginas (
    slug text PRIMARY KEY,
    titulo text NOT NULL,
    texto text NOT NULL DEFAULT '',
    orden int NOT NULL DEFAULT 0,
    actualizado timestamptz NOT NULL DEFAULT now(),
    actualizado_por int REFERENCES usuarios(id) ON DELETE SET NULL
  );
  INSERT INTO paginas (slug, titulo, orden) VALUES
    ('bienvenida', 'Bienvenida', 1),
    ('accesos', 'Accesos y canales de comunicación', 2),
    ('reglamento', 'Reglamento de la cursada', 3),
    ('novedades', 'Novedades', 0);
  CREATE TABLE compartidos (
    id serial PRIMARY KEY,
    autor_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ejercicio text NOT NULL,
    codigo text NOT NULL,
    creado timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX compartidos_ejercicio ON compartidos (ejercicio);
  CREATE TABLE compartidos_con (
    compartido_id int NOT NULL REFERENCES compartidos(id) ON DELETE CASCADE,
    usuario_id int REFERENCES usuarios(id) ON DELETE CASCADE,
    curso_id int REFERENCES cursos(id) ON DELETE CASCADE,
    CHECK ((usuario_id IS NULL) <> (curso_id IS NULL))
  );
  CREATE INDEX compartidos_con_compartido ON compartidos_con (compartido_id);
  CREATE TABLE vivo (
    id serial PRIMARY KEY,
    docente_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ejercicio text NOT NULL,
    codigo text NOT NULL DEFAULT '',
    version int NOT NULL DEFAULT 0,
    control_id int REFERENCES usuarios(id) ON DELETE SET NULL,
    activa boolean NOT NULL DEFAULT true,
    creado timestamptz NOT NULL DEFAULT now(),
    terminada timestamptz
  );
  CREATE TABLE vivo_invitados (
    vivo_id int NOT NULL REFERENCES vivo(id) ON DELETE CASCADE,
    usuario_id int REFERENCES usuarios(id) ON DELETE CASCADE,
    curso_id int REFERENCES cursos(id) ON DELETE CASCADE,
    CHECK ((usuario_id IS NULL) <> (curso_id IS NULL))
  );
  CREATE INDEX vivo_invitados_vivo ON vivo_invitados (vivo_id);
  CREATE TABLE vivo_presentes (
    vivo_id int NOT NULL REFERENCES vivo(id) ON DELETE CASCADE,
    usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    visto timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (vivo_id, usuario_id)
  );
  ALTER TABLE avisos DROP CONSTRAINT avisos_tipo_check;
  ALTER TABLE avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN ('comentario', 'respuesta', 'revision', 'compartido', 'vivo'));
  `,
];

export async function migrate(db: Db): Promise<void> {
  await db.exec(`CREATE TABLE IF NOT EXISTS migraciones (n int PRIMARY KEY, aplicada timestamptz NOT NULL DEFAULT now())`);
  const { rows } = await db.query<{ n: number }>('SELECT n FROM migraciones');
  const done = new Set(rows.map((r) => r.n));
  for (let i = 0; i < MIGRATIONS.length; i++) {
    if (done.has(i + 1)) continue;
    await db.exec(`BEGIN; ${MIGRATIONS[i]}; INSERT INTO migraciones (n) VALUES (${i + 1}); COMMIT;`);
  }
}
