import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const toModule = source => 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText).toString('base64')
const react = toModule('export const useEffect = () => {}; export const useState = v => [typeof v === "function" ? v() : v, () => {}]')
const source = fs.readFileSync(new URL('../src/lib/perfil.ts', import.meta.url), 'utf8')
  .replace("from 'react'", `from '${react}'`).replace('import.meta.env.VITE_SETTINGS_API_URL', 'undefined')
const lib = await import(toModule(source))

const memoria = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), clear: () => m.clear() } }
globalThis.sessionStorage = memoria()

test('perfil: ITBIS en República Dominicana; sin dato válido, IVA como hoy', () => {
  assert.deepEqual(lib.interpretarPerfil({ pais: 'DO', impuesto: 'ITBIS' }), { pais: 'DO', impuesto: 'ITBIS', delDespacho: true })
  for (const d of [null, {}, { impuesto: null }, { impuesto: '' }, { impuesto: '<b>x</b>' }, { impuesto: 'X'.repeat(40) }]) assert.equal(lib.interpretarPerfil(d).impuesto, 'IVA')
})

test('perfil: cambia el nombre del impuesto en los textos fijos', () => {
  assert.equal(lib.conImpuesto('Gasto (con IVA)', 'ITBIS'), 'Gasto (con ITBIS)')
  assert.equal(lib.conImpuesto('IVA hon. · IVA gastos', 'ITBIS'), 'ITBIS hon. · ITBIS gastos')
  assert.equal(lib.conImpuesto('PRIVADA', 'ITBIS'), 'PRIVADA')
})

test('perfil: carga de la función, guarda 10 min y si falla sigue con IVA', async () => {
  sessionStorage.clear()
  let llamadas = 0
  const ok = async () => { llamadas++; return { ok: true, json: async () => ({ impuesto: 'ITBIS', pais: 'DO' }) } }
  assert.equal((await lib.cargarPerfil('949475275', ok)).impuesto, 'ITBIS')
  assert.equal(lib.impuestoDespacho(), 'ITBIS')
  await lib.cargarPerfil('949475275', ok)
  assert.equal(llamadas, 1, 'la segunda vez sale de la pestaña')
  assert.equal((await lib.cargarPerfil('1', async () => { throw new Error('CORS') })).impuesto, 'IVA')
  assert.equal((await lib.cargarPerfil('2', async () => ({ ok: false }))).impuesto, 'IVA')
})
