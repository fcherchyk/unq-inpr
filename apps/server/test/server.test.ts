import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, sincronizarContenido } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';
import { migrate, openPglite, openPostgres, type Db } from '../src/db.ts';
import { memoryMailer } from '../src/mailer.ts';
import { ADMIN_INICIAL, seedAdminInicial, upsertUser } from '../src/seed.ts';

const root = resolve(import.meta.dirname, '../../..');
const contenidoReal = join(root, 'content');
// the text-exercise tests assume the guide without the Gobstones Jr blocks activities (imported separately)
const contentDir = mkdtempSync(join(tmpdir(), 'contenido-'));
cpSync(contenidoReal, contentDir, { recursive: true, filter: (f) => !/[/\\](00|90)-jr-[^/\\]*$|[/\\]media[/\\]jr$/.test(f) });
const sol = (f: string) => readFileSync(join(contentDir, 'unidades', f + '.solucion.gbs'), 'utf8');

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const mailer = memoryMailer();

async function user(email: string, rol: string, password = 'clave-1234') {
  const { rows } = await db.query<{ id: number }>(
    'INSERT INTO usuarios (email, nombre, perfil_actual, password_hash, password_temporal) VALUES ($1, $2, $3, $4, false) RETURNING id',
    [email, email.split('@')[0], rol, await hashPassword(password)],
  );
  await db.query('INSERT INTO perfiles (usuario_id, rol) VALUES ($1, $2)', [rows[0]!.id, rol]);
}

async function login(email: string, password = 'clave-1234') {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
  expect(r.statusCode, r.body).toBe(200);
  const c = r.cookies.find((c) => c.name === 'sid')!;
  return (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, cookies: { sid: c.value } });
}

/** With TEST_DATABASE_URL the suite runs against a real Postgres (CI), starting from an empty schema. */
async function abrirBase(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return openPglite();
  const pg = await openPostgres(url);
  await pg.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  return pg;
}

beforeAll(async () => {
  db = await abrirBase();
  await migrate(db);
  app = await buildApp({ db, mailer, contentDir });
  await user('admin@x.test', 'admin');
  await user('docente@x.test', 'docente');
  await user('ayudante@x.test', 'ayudante');
  await user('ana@x.test', 'alumno');
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.close();
});

describe('auth', () => {
  it('rejects a wrong password', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'ana@x.test', password: 'nope' } });
    expect(r.statusCode).toBe(401);
  });

  it('imports students by CSV, mails a temporary password and forces a change', async () => {
    const admin = await login('admin@x.test');
    const r = await admin('POST', '/api/admin/usuarios/importar', { csv: 'email,nombre\nbeto@x.test,Beto\nmal-email,Nadie\nana@x.test,Ana' });
    expect(r.json()).toMatchObject({ creados: ['beto@x.test'], existentes: ['ana@x.test'] });
    expect(r.json().errores).toHaveLength(1);
    const mail = mailer.sent.find((m) => m.to === 'beto@x.test')!;
    const temp = /^\s{4}(\S+)$/m.exec(mail.text)![1]!;

    const beto = await login('beto@x.test', temp);
    expect((await beto('GET', '/api/guia')).json().code).toBe('DEBE_CAMBIAR_PASSWORD');
    expect((await beto('POST', '/api/auth/cambiar-password', { actual: temp, nueva: 'corta' })).statusCode).toBe(400);
    expect((await beto('POST', '/api/auth/cambiar-password', { actual: temp, nueva: 'nueva-clave-1' })).statusCode).toBe(200);
    const beto2 = await login('beto@x.test', 'nueva-clave-1');
    expect((await beto2('GET', '/api/guia')).statusCode).toBe(200);
  });

  it('expired temporary passwords cannot log in', async () => {
    const admin = await login('admin@x.test');
    await admin('POST', '/api/admin/usuarios', { email: 'caro@x.test', nombre: 'Caro' });
    const temp = /^\s{4}(\S+)$/m.exec(mailer.sent.at(-1)!.text)![1]!;
    await db.query(`UPDATE usuarios SET password_expira = now() - interval '1 day' WHERE email = 'caro@x.test'`);
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'caro@x.test', password: temp } });
    expect(r.json().code).toBe('PASSWORD_VENCIDA');
  });
});

describe('profiles', () => {
  it('a user with several profiles switches between them and the last choice is remembered on the next login', async () => {
    const admin = await login('admin@x.test');
    // importing an existing email with another role adds the profile instead of creating a user
    const imp = (await admin('POST', '/api/admin/usuarios/importar', { csv: 'docente@x.test,Docente,alumno' })).json();
    expect(imp.perfilesAgregados).toEqual(['docente@x.test']);

    let doc = await login('docente@x.test');
    let me = (await doc('GET', '/api/auth/me')).json().usuario;
    expect(me.perfiles).toEqual(['alumno', 'docente']);
    expect(me.rol).toBe('docente');
    expect((await doc('POST', '/api/auth/perfil', { rol: 'admin' })).statusCode).toBe(403);
    expect((await doc('POST', '/api/auth/perfil', { rol: 'alumno' })).json().usuario.rol).toBe('alumno');
    // as a student: student endpoints work, staff ones do not
    expect((await doc('GET', '/api/staff/bandeja')).statusCode).toBe(403);
    expect((await doc('GET', '/api/guia')).json().unidades[0].ejercicios[0].estado).toBe('disponible');

    doc = await login('docente@x.test');
    me = (await doc('GET', '/api/auth/me')).json().usuario;
    expect(me.rol).toBe('alumno');
    await doc('POST', '/api/auth/perfil', { rol: 'docente' });

    // removing a profile; the last one cannot be removed
    const id = me.id;
    expect((await admin('DELETE', `/api/admin/usuarios/${id}/perfiles/alumno`)).statusCode).toBe(200);
    expect((await admin('DELETE', `/api/admin/usuarios/${id}/perfiles/docente`)).statusCode).toBe(400);
  });
});

describe('progression', () => {
  it('only the first exercise is available at the start; the rest are locked', async () => {
    const ana = await login('ana@x.test');
    const g = (await ana('GET', '/api/guia')).json();
    const ej = g.unidades[0].ejercicios;
    expect(ej[0].estado).toBe('disponible');
    expect(ej[1].estado).toBe('bloqueado');
    expect(g.unidades[1].ejercicios[0].estado).toBe('bloqueado');
    expect((await ana('GET', '/api/ejercicios/p1-moviendo-bolitas')).statusCode).toBe(403);
  });

  it('disponible → en_progreso → tests_fallidos → tests_ok, which unlocks the next', async () => {
    const ana = await login('ana@x.test');
    const slug = 'p1-reemplazando-bolitas';
    let r = await ana('PUT', `/api/ejercicios/${slug}/borrador`, { codigo: 'program {\n  Sacar(Rojo)\n}' });
    expect(r.json().estado).toBe('en_progreso');

    r = await ana('POST', `/api/ejercicios/${slug}/entregas`, { codigo: 'program {\n  Sacar(Rojo)\n}' });
    expect(r.json()).toMatchObject({ aprobada: false, estado: { estado: 'tests_fallidos' }, siguiente: { estado: 'bloqueado' } });
    // hidden tests do not reveal the expected board
    expect(r.json().resultado.tests.find((t: { oculto: boolean }) => t.oculto).esperado).toBeUndefined();

    r = await ana('POST', `/api/ejercicios/${slug}/entregas`, { codigo: sol('01-programas-y-contratos/ejercicios/01-p1-reemplazando-bolitas') });
    expect(r.json()).toMatchObject({ aprobada: true, estado: { estado: 'tests_ok', entregas: 2 }, siguiente: { slug: 'p1-moviendo-bolitas', estado: 'disponible' } });

    // a later failing submission does not lose the pass
    r = await ana('POST', `/api/ejercicios/${slug}/entregas`, { codigo: 'program { }' });
    expect(r.json().estado.estado).toBe('tests_ok');
    expect((await ana('GET', '/api/ejercicios/p1-moviendo-bolitas')).statusCode).toBe(200);
  });

  it('locked tools are rejected by the server and units stay closed until their tools are unlocked', async () => {
    const ana = await login('ana@x.test');
    const r = await ana('POST', '/api/ejercicios/p1-moviendo-bolitas/entregas', {
      codigo: 'program { Mover1() }\nprocedure Mover1() { Sacar(Negro) Mover(Este) Poner(Negro) }',
    });
    expect(r.json().aprobada).toBe(false);
    expect(r.json().resultado.diagnostics[0].code).toBe('TOOL_LOCKED');

    // pass all of unit 1: unit 2 is still closed because "procedimientos" is locked
    for (const f of ['02-p1-moviendo-bolitas', '03-p1-poniendo-en-vecinas', '04-p1-cuadrados-verdes', '04b-p1-sacando-cuadrados-verdes', '06-p1-sacando-un-cuadrado']) {
      const slug = f.replace(/^\d+b?-/, '');
      const res = await ana('POST', `/api/ejercicios/${slug}/entregas`, { codigo: sol('01-programas-y-contratos/ejercicios/' + f) });
      expect(res.json().aprobada, slug + ' ' + res.body).toBe(true);
    }
    let g = (await ana('GET', '/api/guia')).json();
    expect(g.unidades[1].ejercicios[0].estado).toBe('bloqueado');

    // staff profiles have no locks: every unit open (but they see it is closed for students) and every tool
    const docente = await login('docente@x.test');
    await docente('POST', '/api/auth/perfil', { rol: 'docente' });
    const gd = (await docente('GET', '/api/guia')).json();
    expect(gd.unidades[1].abierta).toBe(true);
    expect(gd.unidades[1].abiertaAlumnos).toBe(false);
    const ultimo = gd.unidades.at(-1).ejercicios.at(-1).slug;
    const ej = (await docente('GET', `/api/ejercicios/${ultimo}`)).json();
    expect(ej.contexto.enabled).toEqual(expect.arrayContaining(['procedimientos', 'repeticion', 'alternativa', 'funciones']));

    const admin = await login('admin@x.test');
    expect((await admin('PUT', '/api/admin/herramientas/procedimientos', { habilitada: true })).statusCode).toBe(200);
    // the first unit's tools are always enabled (no row needed) and cannot be turned off
    expect((await admin('PUT', '/api/admin/herramientas/programas', { habilitada: false })).statusCode).toBe(400);
    expect((await admin('GET', '/api/admin/herramientas')).json().herramientas.find((h: { slug: string }) => h.slug === 'programas')).toMatchObject({ habilitada: true, siempre: true });
    g = (await ana('GET', '/api/guia')).json();
    expect(g.unidades[1].abierta).toBe(true);
    expect(g.unidades[1].ejercicios[0].estado).toBe('disponible');
  });
});

describe('review flags and comments', () => {
  it('student asks for review; counted per unit; staff inbox lists it', async () => {
    const ana = await login('ana@x.test');
    expect((await ana('POST', '/api/ejercicios/p1-moviendo-bolitas/pedir-revision')).json()).toMatchObject({ revision: 'to_review', yaPedida: false });
    expect((await ana('POST', '/api/ejercicios/p1-moviendo-bolitas/pedir-revision')).json().yaPedida).toBe(true);
    await ana('POST', '/api/ejercicios/p1-poniendo-en-vecinas/pedir-revision');

    const ayu = await login('ayudante@x.test');
    const b = (await ayu('GET', '/api/staff/bandeja?filtro=a_revisar')).json();
    expect(b.items.map((i: { ejercicio: string }) => i.ejercicio).sort()).toEqual(['p1-moviendo-bolitas', 'p1-poniendo-en-vecinas']);
    expect(b.conteos.auto_aprobados).toBeGreaterThan(0);

    const doc = await login('docente@x.test');
    const p = (await doc('GET', '/api/docente/progreso')).json();
    const anaRow = p.alumnos.find((a: { email: string }) => a.email === 'ana@x.test');
    expect(anaRow.pedidosPorUnidad['programas-y-contratos']).toBe(2);
  });

  it('ayudante can comment and mark reviewed_ok but not rework; docente can rework', async () => {
    const ayu = await login('ayudante@x.test');
    const anaId = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'ana@x.test'`)).rows[0]!.id;
    let r = await ayu('POST', '/api/staff/comentarios', { alumnoId: anaId, ejercicio: 'p1-moviendo-bolitas', tipo: 'linea', lineaDesde: 2, texto: 'Bien!' });
    expect(r.statusCode, r.body).toBe(200);
    const det = (await ayu('GET', `/api/staff/alumnos/${anaId}/ejercicios/p1-moviendo-bolitas`)).json();
    expect(det.progreso.revision).toBe('commented');
    expect(det.comentarios[0]).toMatchObject({ tipo: 'linea', linea_desde: 2, linea_hasta: 2 });

    expect((await ayu('POST', '/api/staff/revision', { alumnoId: anaId, ejercicio: 'p1-poniendo-en-vecinas', revision: 'rework' })).statusCode).toBe(403);
    expect((await ayu('POST', '/api/staff/revision', { alumnoId: anaId, ejercicio: 'p1-poniendo-en-vecinas', revision: 'reviewed_ok' })).statusCode).toBe(200);
    expect((await ayu('GET', '/api/docente/progreso')).statusCode).toBe(200); // every staff member sees progress

    const doc = await login('docente@x.test');
    expect((await doc('POST', '/api/staff/revision', { alumnoId: anaId, ejercicio: 'p1-reemplazando-bolitas', revision: 'rework' })).statusCode).toBe(200);

    // the student sees the comment; resubmitting a passing solution sends it back to review
    const ana = await login('ana@x.test');
    expect((await ana('GET', '/api/ejercicios/p1-moviendo-bolitas')).json().comentarios[0].texto).toBe('Bien!');
    const re = await ana('POST', '/api/ejercicios/p1-reemplazando-bolitas/entregas', { codigo: sol('01-programas-y-contratos/ejercicios/01-p1-reemplazando-bolitas') });
    expect(re.json().estado).toMatchObject({ estado: 'tests_ok', revision: 'to_review' });
  });

  it('comments become historical when the student asks for review again', async () => {
    const ayu = await login('ayudante@x.test');
    const ana = await login('ana@x.test');
    const anaId = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'ana@x.test'`)).rows[0]!.id;
    const slug = 'p1-moviendo-bolitas';
    const flags = async () => (await ana('GET', `/api/ejercicios/${slug}`)).json().comentarios.map((c: { texto: string; historico: boolean }) => [c.texto, c.historico]);
    expect(await flags()).toEqual([['Bien!', false]]);
    // the comment was made after the first request, so it is current until the student asks again
    await db.query(`UPDATE comentarios SET creado = creado - interval '1 minute'`);
    expect((await ana('POST', `/api/ejercicios/${slug}/pedir-revision`)).json().yaPedida).toBe(false);
    expect(await flags()).toEqual([['Bien!', true]]);
    await ayu('POST', '/api/staff/comentarios', { alumnoId: anaId, ejercicio: slug, tipo: 'ejercicio', texto: 'Ahora sí' });
    expect(await flags()).toEqual([['Bien!', true], ['Ahora sí', false]]);
    const det = (await ayu('GET', `/api/staff/alumnos/${anaId}/ejercicios/${slug}`)).json();
    expect(det.comentarios.map((c: { historico: boolean }) => c.historico)).toEqual([true, false]);
  });

  it('students cannot use staff endpoints', async () => {
    const ana = await login('ana@x.test');
    expect((await ana('GET', '/api/staff/bandeja')).statusCode).toBe(403);
    expect((await ana('PUT', '/api/admin/herramientas/variables', { habilitada: true })).statusCode).toBe(403);
  });

  it('unenrolled students lose their sessions', async () => {
    const admin = await login('admin@x.test');
    const ana = await login('ana@x.test');
    const anaId = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'ana@x.test'`)).rows[0]!.id;
    await admin('POST', `/api/admin/usuarios/${anaId}/baja`);
    expect((await ana('GET', '/api/guia')).statusCode).toBe(401);
  });
});

describe('courses (they only group students)', () => {
  it('CSV with a course column creates the course; progress and inbox filter by course; ayudantes see every course', async () => {
    const admin = await login('admin@x.test');
    const r = await admin('POST', '/api/admin/usuarios/importar', { csv: 'email,nombre,rol,curso\nbea@x.test,Bea,alumno,Comisión 1\ncarlos@x.test,Carlos,alumno,Comisión 2\ndani@x.test,Dani,alumno' });
    expect(r.json().creados).toHaveLength(3);
    for (const e of ['bea', 'carlos', 'dani']) await db.query(`UPDATE usuarios SET password_hash = (SELECT password_hash FROM usuarios WHERE email = 'ana@x.test'), password_temporal = false WHERE email = $1`, [e + '@x.test']);
    const ayu = await login('ayudante@x.test');
    const cursos = (await ayu('GET', '/api/cursos')).json().cursos as { id: number; nombre: string; alumnos: number }[];
    expect(cursos.map((c) => [c.nombre, c.alumnos])).toEqual([['Comisión 1', 1], ['Comisión 2', 1]]);
    const c1 = cursos[0]!.id;

    const prog = await ayu('GET', `/api/docente/progreso?curso=${c1}`);
    expect(prog.statusCode, prog.body).toBe(200);
    expect(prog.json().alumnos.map((a: { nombre: string; cursos: string[] }) => [a.nombre, a.cursos])).toEqual([['Bea', ['Comisión 1']]]);
    const sin = (await ayu('GET', '/api/docente/progreso?curso=sin')).json().alumnos.map((a: { nombre: string }) => a.nombre);
    expect(sin).toContain('Dani');
    expect(sin).not.toContain('Bea');

    // Bea and Carlos submit the first exercise; the inbox filtered by course only shows Bea
    for (const e of ['bea', 'carlos']) {
      const al = await login(e + '@x.test', 'clave-1234');
      await al('POST', '/api/ejercicios/p1-reemplazando-bolitas/entregas', { codigo: sol('01-programas-y-contratos/ejercicios/01-p1-reemplazando-bolitas') });
    }
    const todos = (await ayu('GET', '/api/staff/bandeja?filtro=auto_aprobados')).json().items.map((i: { nombre: string }) => i.nombre);
    expect(todos).toEqual(expect.arrayContaining(['Bea', 'Carlos']));
    const bandeja = (await ayu('GET', `/api/staff/bandeja?filtro=auto_aprobados&curso=${c1}`)).json();
    expect(bandeja.items.map((i: { nombre: string }) => i.nombre)).toEqual(['Bea']);
    expect(bandeja.conteos.auto_aprobados).toBe(1);

    // the admin moves Dani into a course and renames it; deleting a course keeps the students
    const dani = (await admin('GET', '/api/admin/usuarios')).json().usuarios.find((u: { email: string }) => u.email === 'dani@x.test');
    expect((await admin('PUT', `/api/admin/usuarios/${dani.id}/cursos`, { cursos: [c1] })).statusCode).toBe(200);
    expect((await admin('PUT', `/api/admin/cursos/${c1}`, { nombre: 'Comisión 2' })).statusCode).toBe(409);
    expect((await admin('PUT', `/api/admin/cursos/${c1}`, { nombre: 'Mañana' })).statusCode).toBe(200);
    expect((await ayu('GET', '/api/cursos')).json().cursos.find((c: { id: number }) => c.id === c1)).toMatchObject({ nombre: 'Mañana', alumnos: 2 });
    expect((await ayu('POST', '/api/admin/cursos', { nombre: 'X' })).statusCode).toBe(403);
    await admin('DELETE', `/api/admin/cursos/${c1}`);
    expect((await admin('GET', '/api/admin/usuarios')).json().usuarios.find((u: { email: string }) => u.email === 'dani@x.test').cursos).toEqual([]);
  });
});

describe('usernames and inactivity', () => {
  it('logs in with username or email; the cookie is not persistent; 30 idle minutes end the session; activity extends it', async () => {
    await upsertUser(db, { usuario: 'Tester', nombre: 'Tester', perfiles: ['admin', 'docente', 'alumno'], password: 'otra-clave-9' }, mailer, 'http://x');
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'tester', password: 'otra-clave-9' } });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().usuario).toMatchObject({ usuario: 'tester', email: null, perfiles: ['alumno', 'docente', 'admin'] });
    expect(r.json().inactividadMin).toBe(30);
    const c = r.cookies.find((x) => x.name === 'sid')!;
    expect(c.maxAge).toBeUndefined();
    expect(c.expires).toBeUndefined();
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'PABLOTE ', password: 'mal' } })).statusCode).toBe(401);
    // the old field name still works, and an email logs in too
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'tester', password: 'otra-clave-9' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'admin@x.test', password: 'clave-1234' } })).statusCode).toBe(200);

    const me = () => app.inject({ method: 'GET', url: '/api/auth/me', cookies: { sid: c.value } });
    // 29 minutes idle: still alive, and the request extends it to 30 more minutes
    await db.query(`UPDATE sesiones SET expira = now() + interval '1 minute' WHERE token = $1`, [c.value]);
    expect((await me()).statusCode).toBe(200);
    const { rows } = await db.query<{ min: number }>(`SELECT extract(epoch FROM expira - now()) / 60 AS min FROM sesiones WHERE token = $1`, [c.value]);
    expect(Number(rows[0]!.min)).toBeGreaterThan(29);
    // 30 minutes without requests: gone
    await db.query(`UPDATE sesiones SET expira = now() - interval '1 second' WHERE token = $1`, [c.value]);
    expect((await me()).json().code).toBe('NO_AUTH');

    // invalid usernames are refused
    await expect(upsertUser(db, { usuario: 'con@arroba', nombre: 'X', password: 'otra-clave-9' }, mailer, 'http://x')).rejects.toThrow(/inválido/);
  });
});

describe('forgot password', () => {
  it('mails a one-time link; the answer does not reveal whether the email exists; the link sets a new password and logs in', async () => {
    await user('olvido@x.test', 'docente');
    const antes = mailer.sent.length;
    const r1 = await app.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email: 'nadie@x.test' } });
    const r2 = await app.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email: 'Olvido@x.test' } });
    expect(r1.json()).toEqual(r2.json());
    expect(mailer.sent.length).toBe(antes + 1);
    const link = /http\S+restablecer\?token=(\S+)/.exec(mailer.sent.at(-1)!.text)!;
    expect(mailer.sent.at(-1)!.to).toBe('olvido@x.test');
    // a second request within a minute does not send another mail
    await app.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email: 'olvido@x.test' } });
    expect(mailer.sent.length).toBe(antes + 1);

    const bad = await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: 'x'.repeat(20), nueva: 'nueva-clave-99' } });
    expect(bad.statusCode).toBe(400);
    const weak = await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: link[1], nueva: 'corta' } });
    expect(weak.statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: link[1], nueva: 'nueva-clave-99' } });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.cookies.some((c) => c.name === 'sid')).toBe(true);
    const again = await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: link[1], nueva: 'otra-clave-77' } });
    expect(again.statusCode).toBe(400);
    await login('olvido@x.test', 'nueva-clave-99');
  });
});

describe('content on startup (production)', () => {
  it('a new version is stored only when the disk changed; content with errors keeps the last good version', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'contenido-sync-'));
    cpSync(contentDir, dir, { recursive: true });
    const d = await openPglite();
    await migrate(d);
    const logs: string[] = [];
    const v1 = await sincronizarContenido(d, dir, (m) => logs.push(m));
    expect((await sincronizarContenido(d, dir, (m) => logs.push(m))).version).toBe(v1.version);
    const f = join(dir, 'guia.yaml');
    writeFileSync(f, readFileSync(f, 'utf8').replace(/titulo: .*/, 'titulo: Otra guía'));
    const v2 = await sincronizarContenido(d, dir, (m) => logs.push(m));
    expect(v2.version).toBeGreaterThan(v1.version);
    expect(v2.guia.titulo).toBe('Otra guía');
    writeFileSync(f, 'titulo: [roto');
    expect((await sincronizarContenido(d, dir, (m) => logs.push(m))).version).toBe(v2.version);
    expect(logs.at(-1)).toMatch(/errores/);
    await d.close();
  });
});

describe('test editing (docente)', () => {
  it('docente reads tests as YAML, adds one; tests the reference solution fails are refused and the file is left as it was', async () => {
    const doc = await login('docente@x.test');
    const ayu = await login('ayudante@x.test');
    expect((await ayu('GET', '/api/docente/ejercicios/p1-moviendo-bolitas/tests')).statusCode).toBe(403);
    const r = await doc('GET', '/api/docente/ejercicios/p1-moviendo-bolitas/tests');
    expect(r.statusCode, r.body).toBe(200);
    const yaml: string = r.json().yaml;
    const { parse } = await import('yaml');
    const tests = parse(yaml) as { nombre: string; inicial: object; esperado: object }[];
    const archivo = (await import('@pg/content')).archivoDeEjercicio(contentDir, 'p1-moviendo-bolitas')!;
    const antes = readFileSync(archivo, 'utf8');

    expect((await doc('PUT', '/api/docente/ejercicios/p1-moviendo-bolitas/tests', { yaml: '- nombre: x\n  inicial: 3' })).statusCode).toBe(400);
    const malo = [...tests, { ...tests[0]!, nombre: 'imposible', esperado: { celdas: { '0,0': { verde: 99 } } } }];
    const r2 = await doc('PUT', '/api/docente/ejercicios/p1-moviendo-bolitas/tests', { yaml: JSON.stringify(malo) });
    expect(r2.statusCode).toBe(400);
    expect(r2.json().error).toMatch(/imposible/);
    expect(readFileSync(archivo, 'utf8')).toBe(antes);

    const bueno = [...tests, { ...tests[0]!, nombre: 'Copia del primero' }];
    const r3 = await doc('PUT', '/api/docente/ejercicios/p1-moviendo-bolitas/tests', { yaml: JSON.stringify(bueno) });
    expect(r3.statusCode, r3.body).toBe(200);
    const ej = (await doc('GET', '/api/ejercicios/p1-moviendo-bolitas')).json().ejercicio;
    expect(ej.tests.map((t: { nombre: string }) => t.nombre)).toContain('Copia del primero');
    expect(readFileSync(archivo, 'utf8')).toMatch(/slug: p1-moviendo-bolitas/);
  });
});

describe('Gobstones Jr blocks activities', () => {
  it('activities without automatic tests do not hold back the next one; a blocks solution is corrected like text', async () => {
    const db2 = await openPglite();
    await migrate(db2);
    const app2 = await buildApp({ db: db2, mailer: memoryMailer(), contentDir: contenidoReal });
    const { rows } = await db2.query<{ id: number }>(
      `INSERT INTO usuarios (email, nombre, perfil_actual, password_hash, password_temporal) VALUES ('jr@x.test', 'jr', 'alumno', $1, false) RETURNING id`,
      [await hashPassword('clave-1234')],
    );
    await db2.query(`INSERT INTO perfiles (usuario_id, rol) VALUES ($1, 'alumno')`, [rows[0]!.id]);
    const r = await app2.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'jr@x.test', password: 'clave-1234' } });
    const sid = r.cookies.find((c) => c.name === 'sid')!.value;
    const req = (method: 'GET' | 'POST', url: string, payload?: object) => app2.inject({ method, url, payload, cookies: { sid } });

    const guia = (await req('GET', '/api/guia')).json();
    const ej = guia.unidades[0].ejercicios as { slug: string; estado: string; borrador: boolean }[];
    // the explorations of unit 1 (drafts) are hidden: it starts with "Gobstones"
    expect(ej.some((e) => e.slug === 'jr-1-1-1-la-simulacion-de-le-docente-robot')).toBe(false);
    expect(ej[0]!.slug).toBe('jr-1-2-gobstones');
    expect(ej[1]!.estado).toBe('bloqueado');
    // drafts elsewhere do not hold back the next exercise
    const u2 = guia.unidades[1].ejercicios as { borrador: boolean }[];
    expect(u2.some((e) => e.borrador)).toBe(true);

    // generated code + the blocks comment, as the blocks editor saves it
    const codigo = readFileSync(join(contenidoReal, 'unidades/01-programas-y-contratos/ejercicios/00-jr-01-02-gobstones.solucion.gbs'), 'utf8') + '\n/*@BLOQUES@e30=@*/\n';
    const e = await req('POST', `/api/ejercicios/${ej[0]!.slug}/entregas`, { codigo });
    expect(e.json().aprobada, e.body).toBe(true);
    expect(e.json().siguiente.estado).toBe('disponible');
    await app2.close();
    await db2.close();
  }, 60_000);
});

describe('public exposure: attempt limits and security headers', () => {
  it('blocks an account after repeated failures, even from different IPs; a success clears the count', async () => {
    const app3 = await buildApp({ db, mailer, contentDir, confiarProxy: true, limites: { porCuenta: 3, porIp: 100 } });
    await user('lim1@x.test', 'alumno');
    await user('lim2@x.test', 'alumno');
    const intento = (email: string, password: string, ip: string) =>
      app3.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: email, password }, headers: { 'cf-connecting-ip': ip } });

    // a success in between resets the account's count
    expect((await intento('lim1@x.test', 'mal', '10.0.0.1')).statusCode).toBe(401);
    expect((await intento('lim1@x.test', 'mal', '10.0.0.2')).statusCode).toBe(401);
    expect((await intento('lim1@x.test', 'clave-1234', '10.0.0.3')).statusCode).toBe(200);
    for (const ip of ['10.0.0.4', '10.0.0.5', '10.0.0.6']) expect((await intento('LIM1@x.test', 'mal', ip)).statusCode).toBe(401);
    const bloqueada = await intento('lim1@x.test', 'clave-1234', '10.0.0.7');
    expect(bloqueada.statusCode).toBe(429);
    expect(bloqueada.json().error).toMatch(/Demasiados intentos.*15 minutos/);
    // other accounts are not affected
    expect((await intento('lim2@x.test', 'clave-1234', '10.0.0.7')).statusCode).toBe(200);
    await app3.close();
  });

  it('blocks an IP after repeated failures; the IP comes from the proxy and cannot be forged', async () => {
    const app4 = await buildApp({ db, mailer, contentDir, confiarProxy: true, limites: { porCuenta: 100, porIp: 3 } });
    const intento = (email: string, xff: string) =>
      app4.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: email, password: 'clave-1234' }, headers: { 'x-forwarded-for': xff } });
    for (const n of ['a', 'b', 'c']) expect((await intento(`nadie-${n}@x.test`, '5.5.5.5')).statusCode).toBe(401);
    // the IP is blocked even for a right password, and a forged first X-Forwarded-For entry does not help
    expect((await intento('lim2@x.test', '5.5.5.5')).statusCode).toBe(429);
    expect((await intento('lim2@x.test', '1.2.3.4, 5.5.5.5')).statusCode).toBe(429);
    expect((await intento('lim2@x.test', '6.6.6.6')).statusCode).toBe(200);

    // invalid reset links count as failures too
    const r = await app4.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: 'x'.repeat(20), nueva: 'una-clave-larga-9' }, headers: { 'x-forwarded-for': '5.5.5.5' } });
    expect(r.statusCode).toBe(429);
    await app4.close();
  });

  it('limits password reset requests per IP', async () => {
    const app5 = await buildApp({ db, mailer, contentDir, limites: { porIp: 2 } });
    const pedir = () => app5.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email: 'nadie@x.test' } });
    expect((await pedir()).statusCode).toBe(200);
    expect((await pedir()).statusCode).toBe(200);
    expect((await pedir()).statusCode).toBe(429);
    await app5.close();
  });

  it('sends security headers; HSTS only over https', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/salud' });
    expect(r.headers['content-security-policy']).toMatch(/default-src 'self'.*frame-ancestors 'none'/);
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['strict-transport-security']).toBeUndefined();
    const app6 = await buildApp({ db, mailer, contentDir, secureCookies: true });
    expect((await app6.inject({ method: 'GET', url: '/api/salud' })).headers['strict-transport-security']).toMatch(/max-age/);
    await app6.close();
  });
});

describe('new installation: initial admin, deleting accounts, accounts without a password', () => {
  it('the initial admin creates their own admin (password shown without mail), who deletes the initial one', async () => {
    const db2 = await openPglite();
    await migrate(db2);
    const sinMail = memoryMailer(false);
    expect(await seedAdminInicial(db2, sinMail, 'http://x')).toBe(true);
    expect(await seedAdminInicial(db2, sinMail, 'http://x')).toBe(false);
    const app2 = await buildApp({ db: db2, mailer: sinMail, contentDir });
    const entrar = async (usuario: string, password: string) => {
      const r = await app2.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario, password } });
      expect(r.statusCode, r.body).toBe(200);
      const sid = r.cookies.find((c) => c.name === 'sid')!.value;
      return (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app2.inject({ method, url, payload, cookies: { sid } });
    };
    const inicial = await entrar(ADMIN_INICIAL.usuario, ADMIN_INICIAL.password);
    const imp = (await inicial('POST', '/api/admin/usuarios/importar', { csv: 'nueva@x.test,Nueva,admin' })).json();
    expect(imp.creados).toEqual(['nueva@x.test']);
    const temporal = imp.accesos[0].password as string;
    expect(temporal).toBeTruthy();

    const conTemporal = await entrar('nueva@x.test', temporal);
    expect((await conTemporal('GET', '/api/admin/usuarios')).json().code).toBe('DEBE_CAMBIAR_PASSWORD');
    expect((await conTemporal('POST', '/api/auth/cambiar-password', { actual: temporal, nueva: 'una-clave-buena-7' })).statusCode).toBe(200);
    const nueva = await entrar('nueva@x.test', 'una-clave-buena-7');
    const lista = (await nueva('GET', '/api/admin/usuarios')).json().usuarios as { id: number; usuario: string | null }[];
    const idInicial = lista.find((u) => u.usuario === 'admin')!.id;
    const idNueva = lista.find((u) => u.usuario === null)!.id;

    expect((await nueva('DELETE', `/api/admin/usuarios/${idNueva}`)).statusCode).toBe(400);
    expect((await nueva('DELETE', `/api/admin/usuarios/${idInicial}`)).statusCode).toBe(200);
    expect((await app2.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'admin', password: 'admin1234' } })).statusCode).toBe(401);
    // the deleted admin's open session is gone too
    expect((await inicial('GET', '/api/auth/me')).statusCode).toBe(401);
    // without mail, "Reenviar acceso" also shows the new temporary password
    expect((await nueva('POST', `/api/admin/usuarios/${idNueva}/reenviar`)).json().password).toBeTruthy();
    await app2.close();
    await db2.close();
  });

  it('staff who commented on students\' work cannot be deleted (only deactivated); a student can, with their work', async () => {
    const adm = await login('admin@x.test');
    const lista = (await adm('GET', '/api/admin/usuarios')).json().usuarios as { id: number; email: string }[];
    const ayudante = lista.find((u) => u.email === 'ayudante@x.test')!;
    const r = await adm('DELETE', `/api/admin/usuarios/${ayudante.id}`);
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toMatch(/dalo de baja/);
    expect((await adm('POST', '/api/admin/usuarios/importar', { csv: 'borrable@x.test,Borrable,alumno' })).json().accesos).toEqual([]);
    const b = (await adm('GET', '/api/admin/usuarios')).json().usuarios.find((u: { email: string }) => u.email === 'borrable@x.test');
    expect((await adm('DELETE', `/api/admin/usuarios/${b.id}`)).statusCode).toBe(200);
    expect((await adm('GET', '/api/admin/usuarios')).json().usuarios.some((u: { email: string }) => u.email === 'borrable@x.test')).toBe(false);
    expect((await login('ayudante@x.test')) && true).toBe(true);
  });

  it('an account without a password cannot log in until it chooses one with "Olvidé mi contraseña"', async () => {
    const antes = mailer.sent.length;
    await upsertUser(db, { email: 'Sinclave@x.test', nombre: 'Sin clave', perfiles: ['docente'], sinPassword: true }, mailer, 'http://x');
    expect(mailer.sent.length).toBe(antes);
    await expect(upsertUser(db, { usuario: 'sinmail', nombre: 'X', sinPassword: true }, mailer, 'http://x')).rejects.toThrow(/email/);
    const adm = await login('admin@x.test');
    const u = (await adm('GET', '/api/admin/usuarios')).json().usuarios.find((x: { email: string }) => x.email === 'sinclave@x.test');
    expect(u.sin_password).toBe(true);
    expect(u.perfiles).toEqual(['docente']);
    for (const password of ['', 'cualquiera']) expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'sinclave@x.test', password } })).statusCode).toBe(401);

    await app.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email: 'sinclave@x.test' } });
    const link = /restablecer\?token=(\S+)/.exec(mailer.sent.at(-1)!.text)!;
    expect(mailer.sent.at(-1)!.to).toBe('sinclave@x.test');
    expect((await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: link[1], nueva: 'mi-clave-nueva-5' } })).statusCode).toBe(200);
    const doc = await login('sinclave@x.test', 'mi-clave-nueva-5');
    expect((await doc('GET', '/api/auth/me')).json().usuario.rol).toBe('docente');
  });
});

describe('links in mails', () => {
  it('behind the tunnel they use the public address of the request; otherwise APP_URL', async () => {
    const pedir = async (a: Awaited<ReturnType<typeof buildApp>>, email: string, headers: Record<string, string>) => {
      await user(email, 'alumno');
      await a.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email }, headers });
      const m = mailer.sent.at(-1)!;
      expect(m.to).toBe(email);
      return /(\S+)\/restablecer\?token=/.exec(m.text)![1];
    };
    const tunel = { host: 'algo-temporal.trycloudflare.com', 'x-forwarded-proto': 'https' };
    const detras = await buildApp({ db, mailer, contentDir, appUrl: 'http://localhost:3000', confiarProxy: true });
    expect(await pedir(detras, 'enlace1@x.test', tunel)).toBe('https://algo-temporal.trycloudflare.com');
    // not through the tunnel (no https from the proxy), or a host that is not a host name: APP_URL
    expect(await pedir(detras, 'enlace2@x.test', { host: 'otro.example.com' })).toBe('http://localhost:3000');
    expect(await pedir(detras, 'enlace3@x.test', { host: 'mal/host@x', 'x-forwarded-proto': 'https' })).toBe('http://localhost:3000');
    await detras.close();
    // without a trusted proxy the Host header is never used: anyone could forge it
    const directo = await buildApp({ db, mailer, contentDir, appUrl: 'http://localhost:3000' });
    expect(await pedir(directo, 'enlace4@x.test', tunel)).toBe('http://localhost:3000');
    await directo.close();
  });
});

describe('replies to comments and notices', () => {
  const slug = 'p1-moviendo-bolitas';
  it('staff comments and reviews notify the student, by mail at most once per exercise while unread', async () => {
    await user('rita@x.test', 'alumno');
    await user('otro@x.test', 'alumno');
    const ritaId = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'rita@x.test'`)).rows[0]!.id;
    const ayu = await login('ayudante@x.test');
    const rita = await login('rita@x.test');
    const mails = () => mailer.sent.filter((m) => m.to === 'rita@x.test');
    // a passing submission, so it can be marked
    await db.query(`INSERT INTO progreso (usuario_id, ejercicio, estado, revision) VALUES ($1, $2, 'tests_ok', 'to_review')`, [ritaId, slug]);

    await ayu('POST', '/api/staff/comentarios', { alumnoId: ritaId, ejercicio: slug, tipo: 'linea', lineaDesde: 1, texto: 'Ojo acá' });
    await ayu('POST', '/api/staff/comentarios', { alumnoId: ritaId, ejercicio: slug, tipo: 'ejercicio', texto: 'Y en general' });
    await ayu('POST', '/api/staff/revision', { alumnoId: ritaId, ejercicio: slug, revision: 'reviewed_ok' });
    let av = (await rita('GET', '/api/avisos')).json();
    expect(av.avisos.map((a: { tipo: string }) => a.tipo)).toEqual(['revision', 'comentario', 'comentario']);
    expect(av.avisos[0]).toMatchObject({ texto: expect.stringMatching(/ayudante revisó tu ejercicio «.+» y está bien/), link: `/ejercicio/${slug}?ver=comentarios`, leido: false });
    expect((await rita('GET', '/api/avisos/sin-leer')).json().sinLeer).toBe(3);
    // three notices, one mail (with a link to the exercise)
    expect(mails()).toHaveLength(1);
    expect(mails()[0]!.text).toContain(`/ejercicio/${slug}?ver=comentarios`);

    // opening the exercise marks them as read; the next notice mails again
    await rita('GET', `/api/ejercicios/${slug}`);
    expect((await rita('GET', '/api/avisos/sin-leer')).json().sinLeer).toBe(0);
    await ayu('POST', '/api/staff/comentarios', { alumnoId: ritaId, ejercicio: slug, tipo: 'ejercicio', texto: 'Una más' });
    expect(mails()).toHaveLength(2);

    // without mails: only in the app
    expect((await rita('PUT', '/api/avisos/mail', { activo: false })).json().mail).toBe(false);
    await rita('POST', '/api/avisos/leidos', {});
    await ayu('POST', '/api/staff/comentarios', { alumnoId: ritaId, ejercicio: slug, tipo: 'ejercicio', texto: 'Sin mail' });
    expect(mails()).toHaveLength(2);
    av = (await rita('GET', '/api/avisos')).json();
    expect(av).toMatchObject({ mail: false, tieneEmail: true });
    expect(av.avisos.filter((a: { leido: boolean }) => !a.leido)).toHaveLength(1);
    // marking one by id
    await rita('POST', '/api/avisos/leidos', { ids: [av.avisos[0].id] });
    expect((await rita('GET', '/api/avisos/sin-leer')).json().sinLeer).toBe(0);
  });

  it('the student and staff reply in the thread and notify each other; nobody else can reply', async () => {
    const ritaId = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'rita@x.test'`)).rows[0]!.id;
    const ayuId = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'ayudante@x.test'`)).rows[0]!.id;
    const ayu = await login('ayudante@x.test');
    const doc = await login('docente@x.test');
    const rita = await login('rita@x.test');
    const otro = await login('otro@x.test');
    const cid = (await rita('GET', `/api/ejercicios/${slug}`)).json().comentarios[0].id as number;

    expect((await otro('POST', `/api/comentarios/${cid}/respuestas`, { texto: 'me meto' })).statusCode).toBe(403);
    expect((await rita('POST', `/api/comentarios/${cid}/respuestas`, { texto: '  ' })).statusCode).toBe(400);
    expect((await rita('POST', '/api/comentarios/999999/respuestas', { texto: 'hola' })).statusCode).toBe(404);

    const r = await rita('POST', `/api/comentarios/${cid}/respuestas`, { texto: '¿Por qué?' });
    expect(r.json().respuesta).toMatchObject({ texto: '¿Por qué?', esAlumno: true, autor: 'rita' });
    // the comment's author is notified, with a link to the review page
    let avAyu = (await ayu('GET', '/api/avisos')).json().avisos;
    expect(avAyu[0]).toMatchObject({ tipo: 'respuesta', link: `/staff/alumno/${ritaId}/ejercicio/${slug}`, leido: false });
    expect(avAyu[0].texto).toMatch(/rita respondió tu comentario/);

    // the docente answers: the student and the comment's author are notified
    await doc('POST', `/api/comentarios/${cid}/respuestas`, { texto: 'Porque sí' });
    expect((await rita('GET', '/api/avisos')).json().avisos[0]).toMatchObject({ tipo: 'respuesta', texto: expect.stringMatching(/docente respondió en tu ejercicio/) });
    avAyu = (await ayu('GET', '/api/avisos')).json().avisos;
    expect(avAyu[0].texto).toMatch(/docente respondió tu comentario/);

    // the student replies again: the author and the docente (who joined the thread) hear about it
    await rita('POST', `/api/comentarios/${cid}/respuestas`, { texto: 'Gracias' });
    expect((await doc('GET', '/api/avisos')).json().avisos[0].texto).toMatch(/rita respondió/);

    // both sides see the thread in order
    const hilo = (await rita('GET', `/api/ejercicios/${slug}`)).json().comentarios[0].respuestas;
    expect(hilo.map((x: { texto: string; esAlumno: boolean }) => [x.texto, x.esAlumno])).toEqual([['¿Por qué?', true], ['Porque sí', false], ['Gracias', true]]);
    const det = (await ayu('GET', `/api/staff/alumnos/${ritaId}/ejercicios/${slug}`)).json();
    expect(det.comentarios[0].respuestas).toHaveLength(3);
    // opening the review page marked the staff notices as read
    expect((await ayu('GET', '/api/avisos')).json().avisos.filter((a: { leido: boolean; link: string }) => !a.leido && a.link.includes(String(ritaId)))).toHaveLength(0);

    // a docente who replied on someone else's work cannot be deleted
    const docId = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'docente@x.test'`)).rows[0]!.id;
    expect(ayuId).toBeGreaterThan(0);
    const admin = await login('admin@x.test');
    expect((await admin('DELETE', `/api/admin/usuarios/${docId}`)).statusCode).toBe(409);
  });

  it('polling the bell does not keep the session alive', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'rita@x.test', password: 'clave-1234' } });
    const sid = r.cookies.find((c) => c.name === 'sid')!.value;
    await db.query(`UPDATE sesiones SET expira = now() + interval '1 minute' WHERE token = $1`, [sid]);
    const poll = await app.inject({ method: 'GET', url: '/api/avisos/sin-leer', cookies: { sid }, headers: { 'x-sin-actividad': '1' } });
    expect(poll.statusCode).toBe(200);
    const { rows } = await db.query<{ min: number }>(`SELECT extract(epoch FROM expira - now()) / 60 AS min FROM sesiones WHERE token = $1`, [sid]);
    expect(Number(rows[0]!.min)).toBeLessThan(2);
  });
});

describe('hints used and dashboards', () => {
  const slug = 'p1-reemplazando-bolitas';
  const idDe = async (email: string) => (await db.query<{ id: number }>('SELECT id FROM usuarios WHERE email = $1', [email])).rows[0]!.id;

  it('records the hints a student opens (never more than the exercise has); staff views are not recorded', async () => {
    await user('pia@x.test', 'alumno');
    const pia = await login('pia@x.test');
    expect((await pia('GET', `/api/ejercicios/${slug}`)).json().pistasVistas).toBe(0);
    expect((await pia('POST', `/api/ejercicios/${slug}/pistas`, { vistas: 2 })).json().pistasVistas).toBe(2);
    expect((await pia('POST', `/api/ejercicios/${slug}/pistas`, { vistas: 1 })).json().pistasVistas).toBe(2);
    expect((await pia('POST', `/api/ejercicios/${slug}/pistas`, { vistas: 50 })).json().pistasVistas).toBe(3);
    expect((await pia('GET', `/api/ejercicios/${slug}`)).json().pistasVistas).toBe(3);
    // a locked exercise cannot be "opened" through its hints either
    expect((await pia('POST', '/api/ejercicios/p1-moviendo-bolitas/pistas', { vistas: 1 })).statusCode).toBe(403);

    const doc = await login('docente@x.test');
    await doc('POST', `/api/ejercicios/${slug}/pistas`, { vistas: 2 });
    expect((await db.query(`SELECT 1 FROM pistas_vistas WHERE usuario_id = $1`, [await idDe('docente@x.test')])).rows).toHaveLength(0);

    const piaId = await idDe('pia@x.test');
    const det = (await doc('GET', `/api/staff/alumnos/${piaId}/ejercicios/${slug}`)).json();
    expect(det.pistas.map((p: { pista: number }) => p.pista)).toEqual([1, 2, 3]);
    const prog = (await doc('GET', '/api/docente/progreso')).json();
    expect(prog.alumnos.find((a: { id: number }) => a.id === piaId).estados[slug].pistas).toBe(3);
  });

  it('course dashboard: a summary per course and the detail of the selected group', async () => {
    const admin = await login('admin@x.test');
    const curso = (await admin('POST', '/api/admin/cursos', { nombre: 'Tablero 1' })).json().id as number;
    const piaId = await idDe('pia@x.test');
    await db.query('INSERT INTO alumnos_cursos (usuario_id, curso_id) VALUES ($1, $2)', [piaId, curso]);
    const pia = await login('pia@x.test');
    await pia('POST', `/api/ejercicios/${slug}/entregas`, { codigo: sol('01-programas-y-contratos/ejercicios/01-p1-reemplazando-bolitas') });

    const ayu = await login('ayudante@x.test');
    const t = (await ayu('GET', `/api/docente/tablero?curso=${curso}`)).json();
    const fila = t.cursos.find((c: { id: string }) => c.id === String(curso));
    expect(fila).toMatchObject({ nombre: 'Tablero 1', alumnos: 1, activos: 1 });
    expect(fila.avance).toBeCloseTo(1 / t.totalEjercicios);
    expect(t.cursos.at(-1)).toMatchObject({ id: '', nombre: 'Todos' });
    expect(t.seleccion.alumnos).toBe(1);
    const ej = t.seleccion.unidades[0].ejercicios.find((e: { slug: string }) => e.slug === slug);
    expect(ej).toMatchObject({ ok: 1, conPistas: 1, pistasProm: 3, okConPistas: 1, pistasDisponibles: 3, entregasProm: 1 });
    expect(t.seleccion.semanas.at(-1)).toMatchObject({ hace: 0, entregas: 1, alumnos: 1 });
    expect(t.seleccion.distribucion[1]).toBe(1);
    expect(t.seleccion.rezagados).toEqual([]);
    expect((await ayu('GET', '/api/docente/tablero?curso=x')).statusCode).toBe(400);
    expect((await pia('GET', '/api/docente/tablero')).statusCode).toBe(403);
  });

  it('staff dashboard (admin only): marks, comments, replies and time to answer per person', async () => {
    await user('revisora@x.test', 'docente');
    const rev = await login('revisora@x.test');
    const piaId = await idDe('pia@x.test');
    const pia = await login('pia@x.test');
    await pia('POST', `/api/ejercicios/${slug}/pedir-revision`);
    // the request was made two hours ago
    await db.query(`UPDATE pedidos_revision SET creado = now() - interval '2 hours' WHERE usuario_id = $1`, [piaId]);
    await rev('POST', '/api/staff/revision', { alumnoId: piaId, ejercicio: slug, revision: 'rework' });
    await rev('POST', '/api/staff/revision', { alumnoId: piaId, ejercicio: slug, revision: 'reviewed_ok' });
    const c = (await rev('POST', '/api/staff/comentarios', { alumnoId: piaId, ejercicio: slug, tipo: 'ejercicio', texto: 'Bien' })).json().comentario;
    await rev('POST', `/api/comentarios/${c.id}/respuestas`, { texto: 'De nada' });

    const admin = await login('admin@x.test');
    const r = (await admin('GET', '/api/admin/staff?dias=7')).json();
    const p = r.personas.find((x: { nombre: string }) => x.nombre === 'revisora');
    // commenting an exercise already marked OK does not change its mark
    expect(p).toMatchObject({ aprobados: 1, rehacer: 1, comentados: 0, comentarios: 1, respuestas: 1, alumnos: 1, ejerciciosRevisados: 1, primerasRespuestas: 1, perfiles: ['docente'] });
    expect(p.medianaHoras).toBeCloseTo(2, 1);
    expect(p.ultima).toBeTruthy();
    expect(r.personas.some((x: { nombre: string }) => x.nombre === 'pia')).toBe(false);
    expect(typeof r.pendientes).toBe('number');
    expect((await admin('GET', '/api/admin/staff?dias=-1')).statusCode).toBe(400);
    expect((await rev('GET', '/api/admin/staff')).statusCode).toBe(403);
  });
});

describe('library and primitives', () => {
  it('a solved library exercise adds its primitives (signature and contract) to the next exercises, never its own', async () => {
    await user('lia@x.test', 'alumno');
    const lia = await login('lia@x.test');
    const liaId = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'lia@x.test'`)).rows[0]!.id;
    const otro = 'p1-reemplazando-bolitas';
    // before solving it: the library is empty, but the guide has one
    let b = (await lia('GET', `/api/ejercicios/${otro}`)).json().biblioteca;
    expect(b).toMatchObject({ hay: true, codigo: '', primitivas: [] });

    await db.query(`INSERT INTO progreso (usuario_id, ejercicio, estado) VALUES ($1, 'p2-por-abajo', 'tests_ok')`, [liaId]);
    const r = (await lia('GET', `/api/ejercicios/${otro}`)).json();
    b = r.biblioteca;
    // only the names the exercise puts in the library are shown; the code has everything the solution defines
    expect(b.primitivas.map((p: { nombre: string }) => p.nombre)).toEqual(['PonerUnaDeCada']);
    expect(b.primitivas[0]).toMatchObject({ tipo: 'procedure', firma: 'procedure PonerUnaDeCada()', ejercicio: { slug: 'p2-por-abajo', titulo: 'Por abajo' } });
    expect(b.primitivas[0].contrato).toMatch(/^PROPÓSITO: Poner una bolita de cada color/);
    expect(b.primitivas[0].codigo).toBeUndefined();
    expect(b.codigo).toContain('procedure Mover3VecesAlOeste()');

    // the library exercise itself: no library of its own, and its reference implementation is never sent
    const propio = await lia('GET', '/api/ejercicios/p2-por-abajo');
    if (propio.statusCode === 200) {
      expect(propio.json().biblioteca.primitivas).toEqual([]);
      expect(propio.body).not.toContain('bibliotecaRef');
    }
    expect(JSON.stringify(r)).not.toContain('bibliotecaRef');
    expect(r.ejercicio.enunciado).not.toMatch(/^BIBLIOTECA/);
  });

  it('a submission can call the library', async () => {
    const lia = await login('lia@x.test');
    const slug = 'p1-reemplazando-bolitas';
    const conBib = sol('01-programas-y-contratos/ejercicios/01-p1-reemplazando-bolitas').replace(/program\s*\{/, 'program {\n  PonerUnaDeCada()');
    const r = (await lia('POST', `/api/ejercicios/${slug}/entregas`, { codigo: conBib })).json();
    // it runs (the procedure exists); the result differs because of the extra balls
    expect(r.resultado.steps.sintaxis).toBe('ok');
    expect(r.resultado.diagnostics.some((d: { message: string }) => /PonerUnaDeCada/.test(d.message))).toBe(false);
  });
});

describe('pages, shared solutions and live classes', () => {
  async function conCurso(email: string, curso: string) {
    await user(email, 'alumno');
    const { rows } = await db.query<{ id: number }>('SELECT id FROM usuarios WHERE email = $1', [email]);
    await db.query('INSERT INTO cursos (nombre) VALUES ($1) ON CONFLICT DO NOTHING', [curso]);
    await db.query('INSERT INTO alumnos_cursos (usuario_id, curso_id) SELECT $1, id FROM cursos WHERE nombre = $2', [rows[0]!.id, curso]);
    return rows[0]!.id;
  }
  beforeAll(async () => {
    await user('adm2@x.test', 'admin');
    await user('doc2@x.test', 'docente');
    await user('zoe@x.test', 'alumno');
  });

  it('the admin edits the pages; everyone reads them; the news show in the bell poll', async () => {
    const admin = await login('adm2@x.test');
    const ana = await login('zoe@x.test');
    const ps = (await ana('GET', '/api/paginas')).json().paginas as { slug: string; vacia: boolean }[];
    expect(ps.map((p) => p.slug)).toEqual(['novedades', 'bienvenida', 'accesos', 'reglamento']);
    expect((await ana('GET', '/api/avisos/sin-leer')).json().novedades).toBeNull();
    expect((await ana('PUT', '/api/admin/paginas/bienvenida', { titulo: 'Hola', texto: 'x' })).statusCode).toBe(403);
    expect((await admin('PUT', '/api/admin/paginas/bienvenida', { titulo: '¡Bienvenidos!', texto: '# Hola\n\nArrancamos.' })).statusCode).toBe(200);
    expect((await ana('GET', '/api/paginas/bienvenida')).json()).toMatchObject({ titulo: '¡Bienvenidos!', texto: '# Hola\n\nArrancamos.' });
    await admin('PUT', '/api/admin/paginas/novedades', { titulo: 'Cambió el horario del jueves', texto: 'Ahora es a las 18.' });
    expect((await ana('GET', '/api/avisos/sin-leer')).json().novedades.titulo).toBe('Cambió el horario del jueves');
    expect((await admin('PUT', '/api/admin/paginas/otra', { titulo: 'x', texto: '' })).statusCode).toBe(404);
  });

  it('a student shares a solution with a classmate or their course; it shows under the exercise, read-only', async () => {
    const eva = await conCurso('eva@x.test', 'Noche');
    const max = await conCurso('max@x.test', 'Noche');
    await conCurso('ugo@x.test', 'Tarde');
    const L = await login('eva@x.test');
    const M = await login('max@x.test');
    const U = await login('ugo@x.test');
    const dest = (await L('GET', '/api/destinos')).json();
    expect(dest.cursos.map((c: { nombre: string }) => c.nombre)).toEqual(['Noche']);
    const nombres = dest.usuarios.map((u: { nombre: string }) => u.nombre);
    expect(nombres).toContain('max');
    expect(nombres).toContain('doc2');
    expect(nombres).not.toContain('ugo'); // another course
    const ugo = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'ugo@x.test'`)).rows[0]!.id;
    expect((await L('POST', '/api/ejercicios/p1-moviendo-bolitas/compartir', { codigo: 'program {}', usuarios: [ugo] })).statusCode).toBe(403);

    const r = await L('POST', '/api/ejercicios/p1-moviendo-bolitas/compartir', { codigo: 'program {\n  Poner(Rojo)\n}', usuarios: [max] });
    expect(r.json().personas).toBe(1);
    const id = r.json().id;
    const g = (await M('GET', '/api/guia')).json();
    const ej = g.unidades[0].ejercicios.find((e: { slug: string }) => e.slug === 'p1-moviendo-bolitas');
    expect(ej.compartidos).toEqual([expect.objectContaining({ id, autor: 'eva', propio: false })]);
    expect((await M('GET', `/api/compartidos/${id}`)).json()).toMatchObject({ autor: 'eva', codigo: 'program {\n  Poner(Rojo)\n}', con: ['max'] });
    expect((await M('GET', '/api/avisos')).json().avisos[0]).toMatchObject({ tipo: 'compartido', link: `/compartido/${id}` });
    expect((await U('GET', `/api/compartidos/${id}`)).statusCode).toBe(404);
    // only the author can stop sharing
    expect((await M('DELETE', `/api/compartidos/${id}`)).statusCode).toBe(404);

    // with the whole course: ugo (another course) does not see it
    const r2 = await L('POST', '/api/ejercicios/p1-moviendo-bolitas/compartir', { codigo: 'program {}', cursos: [dest.cursos[0].id] });
    expect(r2.json().personas).toBe(1);
    expect((await M('GET', `/api/compartidos/${r2.json().id}`)).statusCode).toBe(200);
    expect((await U('GET', `/api/compartidos/${r2.json().id}`)).statusCode).toBe(404);
    expect((await L('DELETE', `/api/compartidos/${id}`)).statusCode).toBe(200);
    expect((await M('GET', `/api/compartidos/${id}`)).statusCode).toBe(404);
    expect(eva).toBeGreaterThan(0);
  });

  it('live class: invited people watch, the teacher passes the control, only the holder edits', async () => {
    const doc = await login('doc2@x.test');
    const M = await login('max@x.test');
    const U = await login('ugo@x.test');
    const max = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'max@x.test'`)).rows[0]!.id;
    const ugo = (await db.query<{ id: number }>(`SELECT id FROM usuarios WHERE email = 'ugo@x.test'`)).rows[0]!.id;
    const noche = (await db.query<{ id: number }>(`SELECT id FROM cursos WHERE nombre = 'Noche'`)).rows[0]!.id;
    expect((await M('POST', '/api/vivo', { ejercicio: 'p1-moviendo-bolitas', cursos: [noche] })).statusCode).toBe(403);

    const r = await doc('POST', '/api/vivo', { ejercicio: 'p1-moviendo-bolitas', codigo: 'program {\n}', cursos: [noche] });
    const id = r.json().id;
    expect((await M('GET', '/api/avisos/sin-leer')).json().vivo).toEqual([expect.objectContaining({ id, docente: 'doc2' })]);
    expect((await U('GET', `/api/vivo/${id}`)).statusCode).toBe(404); // not invited
    const visto = (await M('GET', `/api/vivo/${id}`)).json();
    expect(visto).toMatchObject({ codigo: 'program {\n}', control: { nombre: 'doc2' }, activa: true });
    expect(visto.ejercicio.slug).toBe('p1-moviendo-bolitas');
    // the code comes only when it changed
    expect((await M('GET', `/api/vivo/${id}?v=${visto.version}`)).json().codigo).toBeUndefined();

    expect((await M('PUT', `/api/vivo/${id}/codigo`, { codigo: 'x' })).statusCode).toBe(409);
    const v1 = (await doc('PUT', `/api/vivo/${id}/codigo`, { codigo: 'program {\n  Poner(Rojo)\n}' })).json().version;
    expect((await M('GET', `/api/vivo/${id}?v=${visto.version}`)).json()).toMatchObject({ version: v1, codigo: 'program {\n  Poner(Rojo)\n}' });

    // only someone present can get the control; the teacher invites ugo later
    expect((await doc('POST', `/api/vivo/${id}/control`, { usuario: ugo })).statusCode).toBe(400);
    expect((await doc('POST', `/api/vivo/${id}/invitar`, { usuarios: [ugo] })).json().personas).toBe(1);
    expect((await U('GET', `/api/vivo/${id}`)).statusCode).toBe(200);
    expect((await M('POST', `/api/vivo/${id}/control`, { usuario: max })).statusCode).toBe(403);
    expect((await doc('POST', `/api/vivo/${id}/control`, { usuario: max })).statusCode).toBe(200);
    expect((await doc('PUT', `/api/vivo/${id}/codigo`, { codigo: 'y' })).statusCode).toBe(409);
    expect((await M('PUT', `/api/vivo/${id}/codigo`, { codigo: 'program {\n  Poner(Azul)\n}' })).statusCode).toBe(200);
    const estado = (await U('GET', `/api/vivo/${id}`)).json();
    expect(estado).toMatchObject({ control: { nombre: 'max' }, codigo: 'program {\n  Poner(Azul)\n}' });
    expect(estado.presentes.map((p: { nombre: string }) => p.nombre)).toEqual(expect.arrayContaining(['doc2', 'max', 'ugo']));
    // the holder gives it back; only the teacher ends the class
    const docenteId = estado.docente.id;
    expect((await M('POST', `/api/vivo/${id}/control`, { usuario: docenteId })).statusCode).toBe(200);
    expect((await M('POST', `/api/vivo/${id}/terminar`)).statusCode).toBe(403);
    expect((await doc('POST', `/api/vivo/${id}/terminar`)).statusCode).toBe(200);
    expect((await M('GET', `/api/vivo/${id}`)).json().activa).toBe(false);
    expect((await M('GET', '/api/avisos/sin-leer')).json().vivo).toEqual([]);
  });
});
