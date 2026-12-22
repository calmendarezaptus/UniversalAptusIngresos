import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const toModule = source => 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText).toString('base64')
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
const api = read('../src/lib/api.ts').replace(/import\.meta\.env\.DEV/g, 'true').replace(/import\.meta\.env\.\w+/g, 'undefined')
const lib = await import(toModule(read('../src/lib/ingresos.ts').replace("from './api'", `from '${toModule(api)}'`)))

const m = (total, extra = {}) => ({ moneda: 'MXN', honorarios_mxn: total, iva_honorarios_mxn: 0, gastos_mxn: 0, iva_gastos_mxn: 0, total_mxn: total, ...extra })
const factura = o => ({ factura: 'INV-1', fecha: '2026-10-05', status: 'paid', cliente: 'Avolar', moneda: 'MXN', total_factura: 100, cobrado_nativo: 100, responsable: 'Ana', via: 'prebill', pagos: [{ numero: '7', fecha: '2026-10-06', aplicado: 100, moneda: 'MXN', mxn: 100 }], montos: m(100), abogados: [{ abogado: 'José Pérez', sin_desglose: false, ...m(100) }], ...o })
const data = {
  reporte: 'ingresos', periodo: { desde: '2026-10-01', hasta: '2026-10-31' }, generado_en: 'x', totales: m(150), responsables: [], resumen_abogados: [],
  arbol: [
    { moneda_factura: 'MXN', subtotal: m(100), responsables: [{ responsable: 'Ana', subtotal: m(100), clientes: [{ cliente_id: '1', cliente: 'Avolar', subtotal: m(100), facturas: [factura({})] }] }] },
    { moneda_factura: 'USD', subtotal: m(50), responsables: [{ responsable: 'Sin responsable', subtotal: m(50), clientes: [{ cliente_id: '2', cliente: 'Go Wine', subtotal: m(50), facturas: [factura({ factura: 'INV-2', cliente: '', moneda: 'USD', abogados: [], montos: m(50), responsable: '' })] }] }] },
  ],
  inconsistencias: [
    { tipo: 'SIN_CFDI', severidad: 'revisar', descripcion: 'Sin CFDI', factura: 'INV-1' },
    { tipo: 'CFDI_DUPLICADO', severidad: 'error', descripcion: 'Duplicado', factura: 'INV-2' },
    { tipo: 'SIN_CFDI', severidad: 'revisar', descripcion: 'Sin CFDI', factura: 'INV-3' },
    { tipo: 'PAGO_SIN_FACTURA', severidad: 'aviso', descripcion: 'Pago sin factura', detalle: '=1+1' },
  ],
}

test('rango: mes anterior (incluye enero → diciembre), este mes, año anterior', () => {
  assert.deepEqual(lib.rango('mes_anterior', new Date(2026, 10, 14)), { desde: '2026-10-01', hasta: '2026-10-31' })
  assert.deepEqual(lib.rango('mes_anterior', new Date(2026, 0, 3)), { desde: '2025-12-01', hasta: '2025-12-31' })
  assert.deepEqual(lib.rango('mes_anterior', new Date(2024, 2, 10)), { desde: '2024-02-01', hasta: '2024-02-29' })
  assert.deepEqual(lib.rango('mes_actual', new Date(2026, 10, 14)), { desde: '2026-11-01', hasta: '2026-11-14' })
  assert.deepEqual(lib.rango('anio_anterior', new Date(2026, 10, 14)), { desde: '2025-01-01', hasta: '2025-12-31' })
  assert.equal(lib.rango('personalizado'), null)
})

test('buildQuery y validación del periodo', () => {
  const f = lib.filtrosIniciales(new Date(2026, 10, 14))
  assert.equal(lib.buildQuery(f), '?desde=2026-10-01&hasta=2026-10-31')
  assert.equal(lib.buildQuery({ ...f, moneda: 'USD', concepto: 'honorarios', sin_desglose: 'excluir', responsable: ' Laura Romero M. ', abogado: 'José' }, true),
    '?desde=2026-10-01&hasta=2026-10-31&moneda=USD&concepto=honorarios&sin_desglose=excluir&responsable=Laura+Romero+M.&abogado=Jos%C3%A9&forzar=1')
  assert.equal(lib.validateFiltros({ ...f, desde: '' }), 'Elige las dos fechas del periodo.')
  assert.equal(lib.validateFiltros({ ...f, desde: '2026-11-01' }), 'La fecha inicial es posterior a la final.')
  assert.equal(lib.validateFiltros(f), null)
})

test('aplanar facturas hereda cliente y responsable; búsqueda poda sin recalcular', () => {
  const rows = lib.flattenFacturas(data)
  assert.deepEqual(rows.map(r => [r.factura, r.cliente, r.responsable, r.moneda_factura]), [['INV-1', 'Avolar', 'Ana', 'MXN'], ['INV-2', 'Go Wine', 'Sin responsable', 'USD']])
  const podado = lib.filtrarArbol(data.arbol, 'jose')
  assert.equal(podado.length, 1)
  assert.equal(podado[0].subtotal.total_mxn, 100)
  assert.equal(lib.filtrarArbol(data.arbol, 'go wine')[0].moneda_factura, 'USD')
  assert.equal(lib.filtrarArbol(data.arbol, '').length, 2)
})

test('inconsistencias: agrupadas por tipo, errores primero', () => {
  const g = lib.agruparInconsistencias(data.inconsistencias)
  assert.deepEqual(g.map(x => [x.tipo, x.total]), [['CFDI_DUPLICADO', 1], ['SIN_CFDI', 2], ['PAGO_SIN_FACTURA', 1]])
  assert.deepEqual(lib.agruparInconsistencias(undefined), [])
})

test('CSV: una fila por factura y abogado, sin fórmulas', () => {
  const csv = lib.facturasCsv(lib.flattenFacturas(data))
  const lines = csv.split('\r\n')
  assert.ok(lines[0].startsWith('﻿Responsable,Cliente,Factura'))
  assert.equal(lines.length, 3)
  assert.ok(lines[1].includes('José Pérez'))
  assert.ok(lib.inconsistenciasCsv(data.inconsistencias).includes("'=1+1"))
})

test('getIngresos: { listo: false } para reintentar; errores con mensaje', async () => {
  const original = globalThis.fetch
  try {
    let url
    globalThis.fetch = async u => { url = u; return new Response(JSON.stringify({ listo: false }), { status: 200 }) }
    assert.deepEqual(await lib.getIngresos('636939444', lib.filtrosIniciales(new Date(2026, 10, 14))), { listo: false })
    assert.equal(url, '/api/636939444/ingresos?desde=2026-10-01&hasta=2026-10-31')
    globalThis.fetch = async () => new Response(JSON.stringify(data), { status: 200 })
    assert.equal((await lib.getIngresos('1', lib.filtrosIniciales())).reporte, 'ingresos')
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Cliente inexistente.' }), { status: 404 })
    await assert.rejects(lib.getIngresos('1', lib.filtrosIniciales()), /Cliente inexistente/)
    globalThis.fetch = async () => new Response('[]', { status: 200 })
    await assert.rejects(lib.getIngresos('1', lib.filtrosIniciales()), /inesperada/)
  } finally { globalThis.fetch = original }
})

test('tabla única: filas visibles y "ver hasta" cada nivel; abogados y pagos bajo la factura abierta', () => {
  const filas = n => lib.filasIngresos(data.arbol, lib.abiertosIngresosHasta(data.arbol, n))
  assert.deepEqual(filas(0).map(f => f.nombre), ['Facturas en MXN', 'Facturas en USD'])
  assert.deepEqual(filas(0).map(f => f.facturas), [1, 1])
  assert.deepEqual(filas(2).map(f => f.nivel), [0, 1, 2, 0, 1, 2])
  assert.deepEqual(filas(3).filter(f => f.tipo === 'factura').map(f => f.f.factura), ['INV-1', 'INV-2'])
  const todo = filas(4)
  assert.deepEqual(todo.filter(f => f.tipo === 'abogado').map(f => f.a.abogado), ['José Pérez']) // INV-2 no trae abogados
  assert.equal(todo.filter(f => f.tipo === 'pagos').length, 2)
  assert.equal(new Set(todo.map(f => f.key)).size, todo.length)
  // Cerrar una moneda oculta todo lo de abajo.
  const ab = lib.abiertosIngresosHasta(data.arbol, 4); ab.delete('m:MXN')
  assert.deepEqual(lib.filasIngresos(data.arbol, ab).slice(0, 2).map(f => f.tipo === 'grupo' ? f.nombre : f.tipo), ['Facturas en MXN', 'Facturas en USD'])
})

test('tipo de cambio: MXN = 1, el del CFDI si viene, si no el de los pagos; sin pagos = null', () => {
  assert.equal(lib.tipoCambio(factura({})), 1)
  const usd = factura({ moneda: 'USD', pagos: [{ numero: '1', fecha: 'x', aplicado: 100, moneda: 'USD', mxn: 1850 }, { numero: '2', fecha: 'x', aplicado: 50, moneda: 'USD', mxn: 1000 }] })
  assert.equal(lib.tipoCambio(usd), 19)
  assert.equal(lib.tipoCambio({ ...usd, cfdi: { tipo_cambio: 18.5 } }), 18.5)
  assert.equal(lib.tipoCambio({ ...usd, pagos: [] }), null)
  // Ríos Legal: el reporte viene en DOP; una factura en DOP es 1 y una en USD toma el TC implícito a DOP
  assert.equal(lib.tipoCambio(factura({ moneda: 'DOP' }), 'DOP'), 1)
  assert.equal(lib.tipoCambio(factura({ moneda: 'USD', pagos: [{ numero: '1', fecha: 'x', aplicado: 100, moneda: 'USD', mxn: 6000 }] }), 'DOP'), 60)
  assert.equal(lib.monedaReporte({ totales: { moneda: 'DOP' } }), 'DOP')
  assert.equal(lib.monedaReporte({}), 'MXN')
})

test('dinero, "—" para cero y suma del resumen por abogado', () => {
  assert.equal(lib.dinero(1234567.891), '$1,234,567.89')
  assert.equal(lib.dinero(-5), '$-5.00')
  assert.equal(lib.dineroODash(0), '—')
  assert.equal(lib.dineroODash(0.001), '—')
  assert.equal(lib.dineroODash(0.01), '$0.01')
  assert.deepEqual(lib.sumarMontos([m(0.1, { gastos_mxn: 0.2 }), m(0.2)]), { moneda: 'MXN', honorarios_mxn: 0.3, iva_honorarios_mxn: 0, gastos_mxn: 0.2, iva_gastos_mxn: 0, total_mxn: 0.3 })
})

test('CSV del resumen: responsables y abogados, cada uno con su total', () => {
  const m = (t, extra = {}) => ({ moneda: 'MXN', honorarios_mxn: t, iva_honorarios_mxn: t * 0.16, gastos_mxn: 0, iva_gastos_mxn: 0, total_mxn: Math.round(t * 116) / 100, ...extra })
  const data = {
    totales: m(300), responsables: [{ responsable: 'Ana Socia', facturas: 2, ...m(300) }],
    resumen_abogados: [{ abogado: 'Luis', sin_desglose: false, facturas: 1, ...m(100) }, { abogado: 'Ana Socia', sin_desglose: true, facturas: 1, ...m(200) }],
  }
  const lineas = lib.resumenCsv(data).replace('﻿', '').split('\r\n')
  assert.equal(lineas[0], 'Sección,Nombre,Sin desglose,Facturas,Honorarios MXN,IVA honorarios MXN,Gastos MXN,IVA gastos MXN,Total MXN')
  assert.equal(lineas[1], 'Por responsable,Ana Socia,,2,300,48,0,0,348')
  assert.equal(lineas[2], 'Por responsable,Total,,,300,48,0,0,348')
  assert.equal(lineas[4], 'Por abogado,Ana Socia,Sí,1,200,32,0,0,232')
  assert.equal(lineas[5], 'Por abogado,Total,,,300,48,0,0,348')
  const dop = (t) => ({ ...m(t), moneda: 'DOP' })
  const lineasDop = lib.resumenCsv({ totales: dop(300), responsables: [], resumen_abogados: [{ abogado: 'Katia', sin_desglose: false, facturas: 1, ...dop(300) }] }).replace('\ufeff', '').split('\r\n')
  assert.equal(lineasDop[0], 'Sección,Nombre,Sin desglose,Facturas,Honorarios DOP,IVA honorarios DOP,Gastos DOP,IVA gastos DOP,Total DOP')
})
