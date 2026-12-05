import { describe, expect, it } from 'vitest';
import { avisosEstilo, corregir, definicionesFuente, reindentar, ejecutar, FEATURES, parse, quickCheck, soloFirma, type CheckContext, type ExerciseSpec, type FeatureId } from '../src/index.ts';

const ALL: CheckContext = { enabled: new Set(Object.keys(FEATURES) as FeatureId[]), tools: [] };

describe('parser', () => {
  it('parses programs, procedures and functions', () => {
    const f = parse(`
      /* PROPÓSITO: x */
      procedure PonerN(n, color) { repeat(n) { Poner(color) } }
      function doble(n) { return (n * 2) }
      program { PonerN(doble(2), Rojo); Mover(Este) }
    `);
    expect(f.procs.map((p) => p.name)).toEqual(['PonerN']);
    expect(f.funcs.map((p) => p.name)).toEqual(['doble']);
    expect(f.program?.body).toHaveLength(2);
    expect(f.comments).toHaveLength(1);
  });

  it('gives friendly syntax errors', () => {
    expect(() => parse('program { Poner(Rojo) ')).toThrow(/Falta cerrar una llave/);
    expect(() => parse('procedure ponerRoja() {}')).toThrow(/empieza con mayúscula/);
    expect(() => parse('program { x = 3 }')).toThrow(/":="/);
    expect(() => parse('Poner(Rojo)')).toThrow(/tienen que ir dentro de un programa/);
  });

  it('supports elseif and else if', () => {
    const f = parse('program { if (True) { Poner(Rojo) } elseif (False) { } else if (True) { } else { Poner(Azul) } }');
    const s = f.program!.body[0];
    expect(s.kind === 'If' && s.branches.length).toBe(3);
  });
});

describe('interpreter', () => {
  const run = (code: string, board = { ancho: 4, alto: 3 }) => ejecutar(code, undefined, board);

  it('moves and puts balls', () => {
    const r = run('program { Poner(Rojo); Mover(Este); Poner(Azul); Poner(Azul) }');
    expect(r.ok).toBe(true);
    expect(r.final?.celdas).toEqual({ '0,0': { rojo: 1 }, '1,0': { azul: 2 } });
    expect(r.final?.cabezal).toEqual([1, 0]);
  });

  it('BOOMs when falling off the board', () => {
    const r = run('program { Mover(Oeste) }');
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe('BOOM');
  });

  it('stops infinite loops', () => {
    const r = run('program { while (True) { Poner(Rojo) } }');
    expect(r.error?.code).toBe('STEP_LIMIT');
  });

  it('functions work on a copy of the board', () => {
    const r = ejecutar(
      `function rojasAlEste() { Mover(Este); return (nroBolitas(Rojo)) }
       program { Poner(Rojo) }`,
      undefined,
      { ancho: 3, alto: 1, celdas: { '1,0': { rojo: 4 } } },
      'rojasAlEste()',
    );
    expect(r.retorno).toBe('4');
    expect(r.final?.cabezal).toEqual([0, 0]);
  });

  it('variables, while and counting', () => {
    const r = ejecutar(
      `function contarRojasAlEste() {
         cant := 0
         while (puedeMover(Este)) { Mover(Este); if (hayBolitas(Rojo)) { cant := cant + 1 } }
         return (cant)
       }`,
      undefined,
      { ancho: 5, alto: 1, celdas: { '1,0': { rojo: 1 }, '3,0': { rojo: 2 } } },
      'contarRojasAlEste()',
    );
    expect(r.retorno).toBe('2');
  });

  it('enumerations cycle', () => {
    const r = ejecutar('function f() { return (siguiente(Verde) == Azul && opuesto(Norte) == Sur && previo(Norte) == Oeste) }', undefined, { ancho: 1, alto: 1 }, 'f()');
    expect(r.retorno).toBe('True');
  });

  it('reports type errors', () => {
    const r = run('program { Poner(Norte) }');
    expect(r.error?.code).toBe('RUNTIME');
    expect(r.error?.message).toMatch(/tiene que ser un Color/);
  });

  it('BOOM with message', () => {
    const r = run('program { BOOM("chau") }');
    expect(r.error).toMatchObject({ code: 'BOOM', message: 'chau' });
  });
});

const lineaRoja: ExerciseSpec = {
  api: 'procedure PonerRojaYMover() { Poner(Rojo) Mover(Este) }',
  estructura: [{ define_procedimiento: 'DibujarLineaRoja' }, { usa: 'repeticion' }],
  tests: [
    {
      nombre: 'Tablero 5x1',
      inicial: { ancho: 5, alto: 1, cabezal: [0, 0] },
      ejecutar: 'DibujarLineaRoja()',
      esperado: { celdas: { '0,0': { rojo: 1 }, '1,0': { rojo: 1 }, '2,0': { rojo: 1 }, '3,0': { rojo: 1 }, '4,0': { rojo: 1 } }, cabezal: 'ignorar' },
    },
    { nombre: 'Sin lugar', inicial: { ancho: 3, alto: 1 }, ejecutar: 'DibujarLineaRoja()', esperado: { boom: true } },
  ],
};

const goodSolution = `
/*
  PROPÓSITO: Dibuja una línea roja de 5 celdas hacia el Este.
  PRECONDICIONES: Hay al menos 4 celdas al Este.
*/
procedure DibujarLineaRoja() {
  repeat(4) { PonerRojaYMover() }
  Poner(Rojo)
}`;

describe('corregir', () => {
  it('approves a correct solution', () => {
    const r = corregir(goodSolution, lineaRoja, ALL);
    expect(r.diagnostics).toEqual([]);
    expect(r.passed).toBe(true);
  });

  it('fails tests with a board diff', () => {
    const r = corregir(goodSolution.replace('repeat(4)', 'repeat(3)'), lineaRoja, ALL);
    expect(r.passed).toBe(false);
    expect(r.tests[0].ok).toBe(false);
    expect(r.tests[0].mensaje).toMatch(/celda \(4,0\)/);
    expect(r.tests[1].ok).toBe(true); // 3 moves on a 3-wide board still fall off
  });

  it('requires contracts and their sections', () => {
    const noContract = goodSolution.replace(/\/\*[\s\S]*?\*\//, '');
    expect(corregir(noContract, lineaRoja, ALL).diagnostics[0].code).toBe('CONTRACT_MISSING');
    const noPre = goodSolution.replace(/PRECONDICIONES:.*\n/, '');
    const r = corregir(noPre, lineaRoja, ALL);
    expect(r.diagnostics.map((d) => d.code)).toContain('CONTRACT_SECTION_MISSING');
    expect(r.passed).toBe(false);
  });

  it('checks parameter names in contracts and TIPO in functions', () => {
    const code = `
/*
  PROPÓSITO: devuelve el doble
  PRECONDICIONES: ninguna
  PARÁMETROS:
    * m: Número
*/
function doble(n) { return (n*2) }`;
    const r = corregir(code, { tests: [] }, ALL);
    const codes = r.diagnostics.map((d) => d.code);
    expect(codes).toContain('CONTRACT_PARAMS_MISMATCH');
    expect(codes).toContain('CONTRACT_SECTION_MISSING');
  });

  it('blocks locked tools', () => {
    const tools = [{ slug: 'repeticion-simple', nombre: 'Repetición simple', habilita: ['repeticion' as FeatureId] }];
    const ctx: CheckContext = { enabled: new Set<FeatureId>(['comandos', 'procedimientos', 'programa']), tools };
    const r = corregir(goodSolution, lineaRoja, ctx);
    expect(r.steps.herramientas).toBe('error');
    expect(r.diagnostics[0].message).toMatch(/Todavía no viste "Repetición simple"/);
    expect(quickCheck(goodSolution, ctx)[0].code).toBe('TOOL_LOCKED');
  });

  it('does not let students redefine the API', () => {
    const r = corregir(goodSolution + '\nprocedure PonerRojaYMover() { }', lineaRoja, ALL);
    expect(r.diagnostics[0].code).toBe('API_REDEFINED');
  });

  it('accepts the UNQ contract placement and checks program contracts', () => {
    const unq = `procedure DibujarLineaRoja()
  /*
    PROPÓSITO: Dibuja una línea roja de 5 celdas hacia el Este.
    PRECONDICIONES: Hay al menos 4 celdas al Este.
  */
{
  repeat(4) { PonerRojaYMover() }
  Poner(Rojo)
}`;
    expect(corregir(unq, lineaRoja, ALL).passed).toBe(true);
    const prog = { tests: [{ nombre: 't', inicial: { ancho: 1, alto: 1 }, ejecutar: 'program', esperado: { celdas: { '0,0': { rojo: 1 } } } }] };
    expect(corregir('program { Poner(Rojo) }', { ...prog, contratos: 'proposito' }, ALL).diagnostics[0].code).toBe('CONTRACT_MISSING');
    expect(corregir('/* PROPÓSITO: pone una roja */\nprogram { Poner(Rojo) }', { ...prog, contratos: 'proposito' }, ALL).passed).toBe(true);
    expect(corregir('/* PROPÓSITO: pone una roja */\nprogram { Poner(Rojo) }', prog, ALL).diagnostics[0].code).toBe('CONTRACT_SECTION_MISSING');
  });

  it('checks function return values', () => {
    const spec: ExerciseSpec = {
      contratos: 'ninguno',
      tests: [{ nombre: 'dos rojas', inicial: { ancho: 1, alto: 1, celdas: { '0,0': { rojo: 2 } } }, ejecutar: 'doblesRojas()', esperado: { retorno: 4 } }],
    };
    expect(corregir('function doblesRojas() { return (nroBolitas(Rojo) * 2) }', spec, ALL).passed).toBe(true);
    expect(corregir('function doblesRojas() { return (nroBolitas(Rojo)) }', spec, ALL).tests[0].mensaje).toMatch(/devolvió 2/);
  });
});

describe('given procedures (Gobstones Jr primitives)', () => {
  const api = 'procedure MoverALuchoAl_(dir) {\n  if (not hayBolitas(Negro)) { BOOM("No está Lucho") }\n  Sacar(Negro) Mover(dir) Poner(Negro)\n}';
  const board = { ancho: 3, alto: 1, cabezal: [0, 0] as [number, number], celdas: { '0,0': { negro: 1 } } };

  it('count as primitives for locked tools: calling them with arguments does not need "Parámetros"', () => {
    const ctx: CheckContext = { enabled: new Set<FeatureId>(['programa', 'comandos']), tools: [] };
    expect(quickCheck('program {\n  MoverALuchoAl_(Este)\n}', ctx, api)).toEqual([]);
    expect(quickCheck('program {\n  MoverALuchoAl_(Este)\n}', ctx).map((d) => d.code)).toContain('TOOL_LOCKED');
  });

  it('steps and errors inside them are reported at the student\'s call', () => {
    const r = ejecutar('program {\n  MoverALuchoAl_(Este)\n  MoverALuchoAl_(Este)\n  MoverALuchoAl_(Este)\n}', api, board);
    // the third call takes Lucho out (Sacar) and then cannot move: everything points at line 4
    expect(r.trace.map((t) => t.line)).toEqual([2, 2, 2, 3, 3, 3, 4]);
    expect(r.error?.loc?.line).toBe(4);
  });
});

describe('primitives: definitions with their contract, and the library', () => {
  const bib = `
procedure PonerUnaDeCada()
  /*
    PROPÓSITO: Poner una bolita de cada color en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Azul) Poner(Negro) Poner(Rojo) Poner(Verde)
}

/* PROPÓSITO: Describe si hay de los cuatro colores.
   TIPO: Booleano */
function hayDeTodos() { return (hayBolitas(Azul) && hayBolitas(Negro) && hayBolitas(Rojo) && hayBolitas(Verde)) }

procedure Ayuda(n) { repeat(n) { Mover(Este) } }`;

  it('finds each definition with its contract (before or inside) and its exact text', () => {
    const ds = definicionesFuente(bib + '\nprogram { PonerUnaDeCada() }');
    expect(ds.map((d) => [d.nombre, d.tipo, d.params])).toEqual([['PonerUnaDeCada', 'procedure', []], ['hayDeTodos', 'function', []], ['Ayuda', 'procedure', ['n']]]);
    expect(ds[0]!.contrato).toBe('PROPÓSITO: Poner una bolita de cada color en la celda actual.\nPRECONDICIONES: Ninguna.');
    expect(ds[1]!.contrato).toMatch(/^PROPÓSITO: Describe si hay de los cuatro colores\.\nTIPO: Booleano$/);
    expect(ds[1]!.codigo.startsWith('/* PROPÓSITO')).toBe(true);
    expect(ds[2]!.contrato).toBeUndefined();
    expect(ds[0]!.codigo).toMatch(/Poner\(Verde\)\n\}$/);
    expect(soloFirma(ds[0]!)).toBe('/*\n  PROPÓSITO: Poner una bolita de cada color en la celda actual.\n  PRECONDICIONES: Ninguna.\n*/\nprocedure PonerUnaDeCada()');
    expect(definicionesFuente('procedure Roto() { Poner(Rojo)')).toEqual([]);
  });

  const ex: ExerciseSpec = {
    contratos: 'ninguno',
    tests: [{ nombre: 't', inicial: { ancho: 2, alto: 1 }, ejecutar: 'program', esperado: { celdas: { '0,0': { azul: 1, negro: 1, rojo: 1, verde: 1 } } } }],
  };

  it('the student uses the library without defining it, and may redefine a library name', () => {
    expect(corregir('program { PonerUnaDeCada() }', ex, ALL).passed).toBe(false);
    expect(corregir('program { PonerUnaDeCada() }', { ...ex, codigoBiblioteca: bib }, ALL).passed).toBe(true);
    const propio = 'procedure PonerUnaDeCada() { Poner(Azul) Poner(Negro) Poner(Rojo) Poner(Verde) }\nprogram { PonerUnaDeCada() }';
    expect(corregir(propio, { ...ex, codigoBiblioteca: bib }, ALL).passed).toBe(true);
    // the exercise's own given code still cannot be redefined
    expect(corregir(propio, { ...ex, api: bib }, ALL).diagnostics[0]!.code).toBe('API_REDEFINED');
    // a library that does not parse is ignored
    expect(corregir('program { Poner(Azul) }', { ...ex, codigoBiblioteca: 'procedure (' }, ALL).steps.sintaxis).toBe('ok');
  });

  it('a library call runs as one step, and the library counts for locked tools like a primitive', () => {
    const r = ejecutar('program { PonerUnaDeCada() }', undefined, { ancho: 2, alto: 1 }, 'program', 1000, bib);
    expect(r.ok).toBe(true);
    expect(r.final!.celdas!['0,0']).toEqual({ azul: 1, negro: 1, rojo: 1, verde: 1 });
    expect(r.trace.every((s) => s.line === 1)).toBe(true);
    const ctx: CheckContext = { enabled: new Set<FeatureId>(['programa', 'comandos']), tools: [] };
    expect(quickCheck('program { PonerUnaDeCada() }', ctx)).toHaveLength(1);
    expect(quickCheck('program { PonerUnaDeCada() }', ctx, undefined, bib)).toEqual([]);
  });
});

describe('always enabled', () => {
  it('"program" can be used with no tool unlocked', () => {
    const nada: CheckContext = { enabled: new Set<FeatureId>(), tools: [{ slug: 'programas', nombre: 'Programas', habilita: ['programa', 'comandos'] }] };
    expect(quickCheck('program { }', nada)).toEqual([]);
    // the commands still need their tool
    expect(quickCheck('program { Poner(Rojo) }', nada).map((d) => d.code)).toEqual(['TOOL_LOCKED']);
  });
});

describe('avisos de estilo', () => {
  const mal = 'program {\n  repeat(3) {\n    if (hayBolitas(Rojo)) {\n    Poner(Rojo)\n      }\n   }\n}';

  it('warns about indentation and nested blocks, as warnings', () => {
    const a = avisosEstilo(mal);
    expect(a.every((d) => d.severity === 'warning')).toBe(true);
    expect(a.filter((d) => d.code === 'STYLE_INDENT').map((d) => d.loc!.line)).toEqual([4, 5, 6]);
    const n = a.find((d) => d.code === 'STYLE_NESTING')!;
    expect(n.loc!.line).toBe(3);
    expect(n.message).toContain('"if" adentro de un "repeat"');
    expect(avisosEstilo(mal, { subtareas: false }).some((d) => d.code === 'STYLE_NESTING')).toBe(false);
  });

  it('accepts the guide style (contract between the signature and "{") and any consistent unit', () => {
    const guia = 'procedure PonerDos(color)\n  /*\n    PROPÓSITO: pone dos.\n  */\n{\n  Poner(color)\n  Poner(color)\n}\n';
    expect(avisosEstilo(guia)).toEqual([]);
    expect(avisosEstilo('program {\n    Poner(Rojo)\n    if (True) {\n        Mover(Norte)\n    }\n}')).toEqual([]);
  });

  it('re-indents without touching the contracts', () => {
    const fijo = reindentar(mal);
    expect(fijo).toBe('program {\n  repeat(3) {\n    if (hayBolitas(Rojo)) {\n      Poner(Rojo)\n    }\n  }\n}');
    expect(avisosEstilo(fijo).map((d) => d.code)).toEqual(['STYLE_NESTING']);
  });

  it('never changes whether a submission passes', () => {
    const ex: ExerciseSpec = { contratos: 'ninguno', tests: [{ nombre: 't', inicial: { ancho: 1, alto: 1 }, ejecutar: 'program', esperado: { celdas: { '0,0': { rojo: 1 } } } }] };
    const r = corregir('program {\nPoner(Rojo)\n}', ex, ALL);
    expect(r.passed).toBe(true);
    expect(r.avisos!.map((d) => d.code)).toEqual(['STYLE_INDENT']);
  });
});
