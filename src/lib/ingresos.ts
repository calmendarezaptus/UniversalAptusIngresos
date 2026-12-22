import { API_BASE } from './api'

// Reporte 03 de ReportesSandbox (ingresos por responsable de facturación, base de efectivo, en la moneda base del despacho:
// MXN en Sandbox, DOP en Ríos Legal; la trae totales.moneda; los campos *_mxn guardan esa moneda aunque se llamen así) vía
// aptus_report_services. Solo lectura. Los importes ya vienen repartidos por el servidor; aquí solo se
// presentan, se aplanan para CSV y se agrupan las inconsistencias.
export interface Montos { moneda: string; honorarios_mxn: number; iva_honorarios_mxn: number; gastos_mxn: number; iva_gastos_mxn: number; total_mxn: number }
export interface Problema { tipo: string; severidad: Severidad; descripcion: string; detalle?: string }
export type Severidad = 'error' | 'revisar' | 'aviso'
export interface Pago { numero: string; fecha: string; aplicado: number; moneda: string; mxn: number }
export interface AbogadoMonto extends Montos { abogado: string; sin_desglose: boolean }
export interface Factura {
  factura: string; zoho_invoice_id?: string | null; fecha: string; status: string; cliente_id?: string | null; cliente: string
  moneda: string; total_factura: number; cobrado_nativo: number; responsable: string; via: 'prebill' | 'lineas_books' | 'sin_detalle' | string
  prebill_id?: number | null; pagos: Pago[]; montos: Montos; abogados: AbogadoMonto[]; tiene_sin_desglose?: boolean; banderas?: string[]
  cfdi?: { estado?: string; serie?: string; folio?: string; uuid?: string; total?: number } | null; cfdi_aplica?: boolean; cfdi_motivo?: string | null
  problemas_cfdi?: Problema[]
}
export interface NodoCliente { cliente_id?: string | null; cliente: string; subtotal: Montos; facturas: Factura[] }
export interface NodoResponsable { responsable: string; subtotal: Montos; clientes: NodoCliente[] }
export interface NodoMoneda { moneda_factura: string; subtotal: Montos; responsables: NodoResponsable[] }
export interface Inconsistencia { tipo: string; severidad: Severidad; descripcion: string; factura?: string | null; cliente_id?: string | null; cliente?: string | null; detalle?: string }
export interface IngresosResponse {
  reporte: 'ingresos'; periodo: { desde: string; hasta: string }; generado_en: string; actualizando?: boolean
  cache?: { cargado_en?: string; edad_s?: number; vigencia_s?: number; actualizando?: boolean }
  solo_honorarios?: boolean; totales: Montos
  responsables: (Montos & { responsable: string; facturas: number })[]
  resumen_abogados: (AbogadoMonto & { facturas: number })[]
  arbol: NodoMoneda[]
  conciliacion?: { proveedor: string; solo_pagadas?: boolean; aplica?: boolean; cfdi_cargados_en?: string | null; facturas_sin_cfdi?: unknown[]; importes_no_cuadran?: unknown[]; cfdi_sin_factura?: unknown[] }
  // Con filtros no trae `diferencia` sino `nota`: el cuadre contra pagos no aplica.
  cuadre?: { moneda: string; cobrado_pagos_mxn: number; repartido_mxn: number; diferencia?: number; nota?: string }
  conteos?: { pagos?: number; aplicaciones?: number; facturas?: number; facturas_mostradas?: number }
  inconsistencias?: Inconsistencia[]; conteo_inconsistencias?: Record<string, number>
}
export interface Pendiente { listo: false; actualizando?: boolean }

// ── Periodo y filtros ──
export type Preset = 'mes_anterior' | 'mes_actual' | 'anio_actual' | 'anio_anterior' | 'personalizado'
export const PRESETS: { id: Preset; label: string }[] = [
  { id: 'mes_anterior', label: 'Mes anterior' },
  { id: 'mes_actual', label: 'Este mes' },
  { id: 'anio_actual', label: 'Este año' },
  { id: 'anio_anterior', label: 'Año anterior' },
  { id: 'personalizado', label: 'Otro periodo' },
]
const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const ultimoDia = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate() // m: 1-12

// Rango de fechas de un preset, con la fecha local de hoy. "personalizado" no calcula nada.
export function rango(preset: Preset, hoy = new Date()): { desde: string; hasta: string } | null {
  const y = hoy.getFullYear(), m = hoy.getMonth() + 1
  switch (preset) {
    case 'mes_anterior': { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; return { desde: iso(py, pm, 1), hasta: iso(py, pm, ultimoDia(py, pm)) } }
    case 'mes_actual': return { desde: iso(y, m, 1), hasta: iso(y, m, hoy.getDate()) }
    case 'anio_actual': return { desde: iso(y, 1, 1), hasta: iso(y, m, hoy.getDate()) }
    case 'anio_anterior': return { desde: iso(y - 1, 1, 1), hasta: iso(y - 1, 12, 31) }
    default: return null
  }
}

export interface Filtros {
  desde: string; hasta: string; moneda: string; concepto: '' | 'honorarios'; sin_desglose: '' | 'solo' | 'excluir'
  responsable: string; abogado: string
}
export const filtrosIniciales = (hoy = new Date()): Filtros => ({ ...rango('mes_anterior', hoy)!, moneda: '', concepto: '', sin_desglose: '', responsable: '', abogado: '' })

const FECHA = /^\d{4}-\d{2}-\d{2}$/
export function validateFiltros(f: Filtros): string | null {
  if (!FECHA.test(f.desde) || !FECHA.test(f.hasta)) return 'Elige las dos fechas del periodo.'
  if (f.desde > f.hasta) return 'La fecha inicial es posterior a la final.'
  return null
}

export function buildQuery(f: Filtros, forzar = false): string {
  const q = new URLSearchParams()
  q.set('desde', f.desde); q.set('hasta', f.hasta)
  if (f.moneda) q.set('moneda', f.moneda)
  if (f.concepto) q.set('concepto', f.concepto)
  if (f.sin_desglose) q.set('sin_desglose', f.sin_desglose)
  if (f.responsable.trim()) q.set('responsable', f.responsable.trim())
  if (f.abogado.trim()) q.set('abogado', f.abogado.trim())
  if (forzar) q.set('forzar', '1')
  return '?' + q.toString()
}

// ── Lectura ──
const isPendiente = (d: unknown): d is Pendiente => !!d && typeof d === 'object' && (d as { listo?: unknown }).listo === false
const isIngresos = (d: unknown): d is IngresosResponse => !!d && typeof d === 'object' && (d as IngresosResponse).reporte === 'ingresos' && Array.isArray((d as IngresosResponse).arbol) && !!(d as IngresosResponse).totales

export async function getIngresos(org: string, f: Filtros, { forzar = false, signal }: { forzar?: boolean; signal?: AbortSignal } = {}): Promise<IngresosResponse | Pendiente> {
  let response: Response
  try { response = await fetch(`${API_BASE}/${encodeURIComponent(org)}/ingresos${buildQuery(f, forzar)}`, { signal }) }
  catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error
    throw new Error('No hay conexión con el servicio de reportes.')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'No se pudo cargar el reporte de ingresos.')
  if (isPendiente(data)) return data
  if (!isIngresos(data)) throw new Error('Respuesta inesperada del servicio de reportes.')
  return data
}

// ── Facturas aplanadas (para buscar y para CSV) ──
export interface FilaFactura extends Factura { moneda_factura: string }
export function flattenFacturas(data: IngresosResponse): FilaFactura[] {
  return data.arbol.flatMap(m => m.responsables.flatMap(r => r.clientes.flatMap(c => c.facturas.map(f => ({
    ...f, moneda_factura: m.moneda_factura, responsable: f.responsable || r.responsable, cliente: f.cliente || c.cliente, cliente_id: f.cliente_id ?? c.cliente_id ?? null,
  })))))
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const coincide = (texto: string, ...campos: (string | null | undefined)[]) => {
  const words = norm(texto.trim()).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = norm(campos.filter(Boolean).join(' '))
  return words.every(w => hay.includes(w))
}

// Árbol podado por texto (cliente, número de factura, abogado). Los subtotales de los nodos siguen
// siendo los del servidor: la búsqueda solo oculta, no recalcula.
export function filtrarArbol(arbol: NodoMoneda[], texto: string): NodoMoneda[] {
  if (!texto.trim()) return arbol
  return arbol.map(m => ({
    ...m,
    responsables: m.responsables.map(r => ({
      ...r,
      clientes: r.clientes.map(c => ({ ...c, facturas: c.facturas.filter(f => coincide(texto, c.cliente, f.factura, ...f.abogados.map(a => a.abogado))) })).filter(c => c.facturas.length),
    })).filter(r => r.clientes.length),
  })).filter(m => m.responsables.length)
}

// ── Una sola tabla como el Reporte 03 original: Moneda → Responsable → Cliente → Factura → abogados ──
// Las claves no repiten aunque un cliente o una factura aparezcan con dos responsables.
export const NIVELES = ['Moneda', 'Responsable', 'Cliente', 'Factura', 'Abogados'] as const
export type FilaIngreso =
  | { tipo: 'grupo'; key: string; nivel: 0 | 1 | 2; nombre: string; subtotal: Montos; facturas: number; abierto: boolean }
  | { tipo: 'factura'; key: string; nivel: 3; f: Factura; abierto: boolean }
  | { tipo: 'abogado'; key: string; nivel: 4; a: AbogadoMonto; f: Factura }
  | { tipo: 'pagos'; key: string; nivel: 4; f: Factura }

const facturasDe = (r: NodoResponsable) => r.clientes.reduce((s, c) => s + c.facturas.length, 0)
const claves = (m: NodoMoneda, r?: NodoResponsable, c?: NodoCliente, f?: Factura) => [
  'm:' + m.moneda_factura, r && 'r:' + r.responsable, c && 'c:' + (c.cliente_id ?? c.cliente), f && 'f:' + (f.zoho_invoice_id ?? f.factura),
].filter(Boolean).join('|')

export function filasIngresos(arbol: NodoMoneda[], abiertos: Set<string>): FilaIngreso[] {
  const out: FilaIngreso[] = []
  for (const m of arbol) {
    const km = claves(m)
    out.push({ tipo: 'grupo', key: km, nivel: 0, nombre: `Facturas en ${m.moneda_factura}`, subtotal: m.subtotal, facturas: m.responsables.reduce((s, r) => s + facturasDe(r), 0), abierto: abiertos.has(km) })
    if (!abiertos.has(km)) continue
    for (const r of m.responsables) {
      const kr = claves(m, r)
      out.push({ tipo: 'grupo', key: kr, nivel: 1, nombre: r.responsable, subtotal: r.subtotal, facturas: facturasDe(r), abierto: abiertos.has(kr) })
      if (!abiertos.has(kr)) continue
      for (const c of r.clientes) {
        const kc = claves(m, r, c)
        out.push({ tipo: 'grupo', key: kc, nivel: 2, nombre: c.cliente, subtotal: c.subtotal, facturas: c.facturas.length, abierto: abiertos.has(kc) })
        if (!abiertos.has(kc)) continue
        for (const f of c.facturas) {
          const kf = claves(m, r, c, f)
          out.push({ tipo: 'factura', key: kf, nivel: 3, f, abierto: abiertos.has(kf) })
          if (!abiertos.has(kf)) continue
          f.abogados.forEach((a, i) => out.push({ tipo: 'abogado', key: `${kf}|a:${i}`, nivel: 4, a, f }))
          out.push({ tipo: 'pagos', key: `${kf}|pagos`, nivel: 4, f })
        }
      }
    }
  }
  return out
}

// "Ver hasta": 0 = monedas, 1 = responsables, 2 = clientes, 3 = facturas, 4 = abogados de cada factura.
export function abiertosIngresosHasta(arbol: NodoMoneda[], hasta: number): Set<string> {
  const s = new Set<string>()
  for (const m of arbol) {
    if (hasta > 0) s.add(claves(m))
    for (const r of m.responsables) {
      if (hasta > 1) s.add(claves(m, r))
      for (const c of r.clientes) {
        if (hasta > 2) s.add(claves(m, r, c))
        if (hasta > 3) for (const f of c.facturas) s.add(claves(m, r, c, f))
      }
    }
  }
  return s
}

// Moneda en la que viene el reporte (la base del despacho); sin dato, MXN como antes.
export const monedaReporte = (d: { totales?: { moneda?: string } | null } | null | undefined) => (d?.totales?.moneda || 'MXN').toUpperCase()

// Tipo de cambio de la factura a la moneda del reporte: el del CFDI si lo trae; si no, el implícito de sus pagos
// (en moneda del reporte / aplicado). Misma moneda = 1. null si no se puede saber.
export function tipoCambio(f: Factura, base = 'MXN'): number | null {
  if (f.moneda === base) return 1
  const tc = Number((f.cfdi as { tipo_cambio?: unknown } | null | undefined)?.tipo_cambio)
  if (Number.isFinite(tc) && tc > 0) return tc
  const aplicado = f.pagos.reduce((s, p) => s + (Number(p.aplicado) || 0), 0)
  const mxn = f.pagos.reduce((s, p) => s + (Number(p.mxn) || 0), 0)
  return aplicado > 0 && mxn > 0 ? mxn / aplicado : null
}

// Pie del resumen por abogado (la API no lo trae).
export function sumarMontos(filas: Montos[], moneda = filas[0]?.moneda || 'MXN'): Montos {
  const r2 = (n: number) => Math.round(n * 100) / 100
  return filas.reduce<Montos>((t, f) => ({
    moneda, honorarios_mxn: r2(t.honorarios_mxn + f.honorarios_mxn), iva_honorarios_mxn: r2(t.iva_honorarios_mxn + f.iva_honorarios_mxn),
    gastos_mxn: r2(t.gastos_mxn + f.gastos_mxn), iva_gastos_mxn: r2(t.iva_gastos_mxn + f.iva_gastos_mxn), total_mxn: r2(t.total_mxn + f.total_mxn),
  }), { moneda, honorarios_mxn: 0, iva_honorarios_mxn: 0, gastos_mxn: 0, iva_gastos_mxn: 0, total_mxn: 0 })
}

// ── Inconsistencias ──
export const SEVERIDAD_ORDEN: Severidad[] = ['error', 'revisar', 'aviso']
export const SEVERIDAD_LABEL: Record<Severidad, string> = { error: 'Error', revisar: 'Revisar', aviso: 'Aviso' }
export interface GrupoInconsistencia { tipo: string; severidad: Severidad; descripcion: string; total: number; items: Inconsistencia[] }
export function agruparInconsistencias(list: Inconsistencia[] = []): GrupoInconsistencia[] {
  const m = new Map<string, GrupoInconsistencia>()
  for (const i of list) {
    const g = m.get(i.tipo) ?? { tipo: i.tipo, severidad: i.severidad, descripcion: i.descripcion, total: 0, items: [] }
    g.total += 1; g.items.push(i); m.set(i.tipo, g)
  }
  const rank = (s: Severidad) => { const n = SEVERIDAD_ORDEN.indexOf(s); return n < 0 ? 9 : n }
  return [...m.values()].sort((a, b) => rank(a.severidad) - rank(b.severidad) || b.total - a.total || a.tipo.localeCompare(b.tipo))
}

// ── Presentación ──
export const VIA_LABEL: Record<string, string> = { prebill: 'Prebill de Aptus', lineas_books: 'Líneas de Books', sin_detalle: 'Sin detalle' }
export const STATUS_LABEL: Record<string, string> = { paid: 'Pagada', partially_paid: 'Pago parcial', overdue: 'Vencida', sent: 'Enviada', void: 'Anulada', draft: 'Borrador', unpaid: 'Sin pagar' }
export const PROVEEDOR_LABEL: Record<string, string> = { ninguno: 'Sin CFDI', interno: 'Registro interno', creator: 'Zoho Creator' }

export function formatMoney(n: number, moneda?: string) {
  const s = (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return moneda ? `${s} ${moneda}` : s
}
// Como el original: "$1,234.56" (signo después del $) y "—" para cero en el árbol (no aplica).
export const dinero = (n: number) => '$' + formatMoney(n)
export const dineroODash = (n: number) => (Math.abs(Number(n) || 0) < 0.005 ? '—' : dinero(n))
export function formatFecha(isoDate: string) {
  const [y, m, d] = (isoDate || '').slice(0, 10).split('-')
  return y && m && d ? `${d}/${m}/${y}` : isoDate
}
export function edadCache(segundos?: number) {
  if (segundos == null || !Number.isFinite(segundos)) return ''
  if (segundos < 90) return 'hace un momento'
  const min = Math.round(segundos / 60)
  return min < 90 ? `hace ${min} min` : `hace ${Math.round(min / 60)} h`
}

const csvCell = (v: unknown) => {
  let s = String(v ?? '')
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const csv = (header: string[], rows: unknown[][]) => '﻿' + [header.map(csvCell).join(','), ...rows.map(r => r.map(csvCell).join(','))].join('\r\n')

// Una fila por factura y abogado (como el Reporte 03); importes en la moneda del reporte.
export function facturasCsv(rows: FilaFactura[], m = 'MXN', imp = 'IVA'): string {
  const out: unknown[][] = []
  for (const f of rows) {
    const base = [f.responsable, f.cliente, f.factura, f.fecha, STATUS_LABEL[f.status] ?? f.status, f.moneda, f.total_factura, f.cobrado_nativo, f.pagos.map(p => p.numero).join(' '), VIA_LABEL[f.via] ?? f.via]
    const cfdi = f.cfdi ? [f.cfdi.serie, f.cfdi.folio].filter(Boolean).join('-') || f.cfdi.uuid || 'Sí' : ''
    const problemas = (f.problemas_cfdi ?? []).map(p => p.tipo).concat(f.banderas ?? []).join(' ')
    const abogados = f.abogados.length ? f.abogados : [{ abogado: '', sin_desglose: false, ...f.montos }]
    for (const a of abogados) out.push([...base, a.abogado, a.sin_desglose ? 'Sí' : '', a.honorarios_mxn, a.iva_honorarios_mxn, a.gastos_mxn, a.iva_gastos_mxn, a.total_mxn, cfdi, problemas])
  }
  return csv(['Responsable', 'Cliente', 'Factura', 'Fecha', 'Estado', 'Moneda', 'Total factura', 'Cobrado (moneda factura)', 'Pagos', 'Origen del detalle',
    'Abogado', 'Sin desglose', `Honorarios ${m}`, `${imp} honorarios ${m}`, `Gastos ${m}`, `${imp} gastos ${m}`, `Total ${m}`, 'CFDI', 'Banderas'], out)
}

// Las dos tablas del resumen en un archivo: por responsable y por abogado, cada una con su total.
export function resumenCsv(data: Pick<IngresosResponse, 'responsables' | 'resumen_abogados' | 'totales'>, imp = 'IVA'): string {
  const fila = (seccion: string, nombre: string, sinDesglose: boolean, facturas: number | string, m: Montos) =>
    [seccion, nombre, sinDesglose ? 'Sí' : '', facturas, m.honorarios_mxn, m.iva_honorarios_mxn, m.gastos_mxn, m.iva_gastos_mxn, m.total_mxn]
  const m = monedaReporte(data)
  return csv(['Sección', 'Nombre', 'Sin desglose', 'Facturas', `Honorarios ${m}`, `${imp} honorarios ${m}`, `Gastos ${m}`, `${imp} gastos ${m}`, `Total ${m}`], [
    ...data.responsables.map(r => fila('Por responsable', r.responsable, false, r.facturas, r)),
    fila('Por responsable', 'Total', false, '', data.totales),
    ...data.resumen_abogados.map(a => fila('Por abogado', a.abogado, a.sin_desglose, a.facturas, a)),
    fila('Por abogado', 'Total', false, '', sumarMontos(data.resumen_abogados, m)),
  ])
}

export function inconsistenciasCsv(list: Inconsistencia[]): string {
  return csv(['Severidad', 'Tipo', 'Descripción', 'Factura', 'Cliente', 'Detalle'],
    list.map(i => [SEVERIDAD_LABEL[i.severidad] ?? i.severidad, i.tipo, i.descripcion, i.factura ?? '', i.cliente ?? '', i.detalle ?? '']))
}
