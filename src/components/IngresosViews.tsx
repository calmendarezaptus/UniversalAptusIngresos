import { conImpuesto, impuestoDespacho } from '@/lib/perfil'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CheckCircle2, ChevronRight, ListTree, Search, X } from 'lucide-react'
import { BotonCsv } from '@/components/Exportar'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { inputCls, segCls } from '@/lib/ui'
import {
  abiertosIngresosHasta, agruparInconsistencias, coincide, dinero, dineroODash, facturasCsv, filasIngresos, filtrarArbol, flattenFacturas, formatFecha,
  inconsistenciasCsv, monedaReporte, NIVELES, PROVEEDOR_LABEL, resumenCsv, SEVERIDAD_LABEL, STATUS_LABEL, sumarMontos, tipoCambio, VIA_LABEL,
  type AbogadoMonto, type Factura, type IngresosResponse, type Montos, type Severidad,
} from '@/lib/ingresos'

const SEV_CLS: Record<Severidad, string> = {
  error: 'bg-red-50 text-red-700 border-red-200',
  revisar: 'bg-amber-50 text-amber-800 border-amber-200',
  aviso: 'bg-slate-50 text-slate-600 border-slate-200',
}
const Sev = ({ s }: { s: Severidad }) => <span className={cn('text-[10px] font-semibold rounded px-1.5 py-0.5 border whitespace-nowrap', SEV_CLS[s] ?? SEV_CLS.aviso)}>{SEVERIDAD_LABEL[s] ?? s}</span>
const num = 'px-2 text-right tabular-nums whitespace-nowrap'
const th = 'px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 text-left whitespace-nowrap'
const marco = 'border border-slate-200 rounded-xl bg-white overflow-auto'
const SinDesglose = () => <span title="Factura sin desglose por abogado: el honorario se asigna al responsable." className="ml-1.5 not-italic text-[9px] font-semibold uppercase rounded px-1 py-px border bg-amber-50 text-amber-800 border-amber-200">Sin desglose</span>

const COLS_MONTOS: { k: keyof Montos; t: string; gasto?: boolean }[] = [
  { k: 'honorarios_mxn', t: 'Honorarios' }, { k: 'iva_honorarios_mxn', t: 'IVA hon.' },
  { k: 'gastos_mxn', t: 'Gastos', gasto: true }, { k: 'iva_gastos_mxn', t: 'IVA gastos', gasto: true }, { k: 'total_mxn', t: 'Total' },
]
const colsDe = (soloHonorarios?: boolean) => COLS_MONTOS.filter(c => !(soloHonorarios && c.gasto))
function MontosCols({ m, cols, dash = false, className }: { m: Montos; cols: typeof COLS_MONTOS; dash?: boolean; className?: string }) {
  return <>{cols.map(c => <td key={c.k} className={cn(num, 'py-1', c.k === 'total_mxn' && 'font-semibold', className)}>{(dash ? dineroODash : dinero)(m[c.k] as number)}</td>)}</>
}

// ── Resumen: por responsable y por abogado, con su total al pie ──
function TablaResumen<T extends Montos & { facturas: number }>({ titulo, columna, filas, cols, total, nombre }: { titulo: string; columna: string; filas: T[]; cols: typeof COLS_MONTOS; total: Montos; nombre: (f: T) => ReactNode }) {
  return (
    <section className="min-w-0">
      <h2 className="text-xs font-semibold text-slate-700 mb-1">{titulo}</h2>
      <div className={cn(marco, 'max-h-[calc(100vh-120px)]')}>
        <table className="w-full min-w-[640px] text-xs">
          <thead className="sticky top-0 z-10 bg-white shadow-[0_1px_0_#e2e8f0]"><tr><th className={th}>{columna}</th><th className={cn(th, 'text-right')}>Facturas</th>{cols.map(c => <th key={c.k} className={cn(th, 'text-right')}>{c.k === 'total_mxn' ? `Total ${total.moneda || 'MXN'}` : conImpuesto(c.t, impuestoDespacho())}</th>)}</tr></thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={i} className="border-b border-slate-100 hover:bg-theme-light/60 text-slate-700">
                <td className="px-2 py-1">{nombre(f)}</td><td className={cn(num, 'py-1')}>{f.facturas}</td><MontosCols m={f} cols={cols} />
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0 bg-slate-100 font-semibold text-slate-900 shadow-[0_-1px_0_#cbd5e1]">
            <tr><td className="px-2 py-1.5">Total</td><td /><MontosCols m={total} cols={cols} className="py-1.5" /></tr>
          </tfoot>
        </table>
      </div>
    </section>
  )
}

export function Resumen({ data }: { data: IngresosResponse }) {
  const cols = colsDe(data.solo_honorarios)
  const colsAbogado = COLS_MONTOS.filter(c => !c.gasto) // por abogado solo hay honorarios
  return (
    <div className="space-y-2">
    <div className="flex justify-end print:hidden">
      <BotonCsv nombre={`Ingresos resumen ${data.periodo.desde} ${data.periodo.hasta}`} csv={() => resumenCsv(data, impuestoDespacho())} />
    </div>
    <div className="grid grid-cols-1 2xl:grid-cols-2 print:grid-cols-1 gap-3">
      <TablaResumen titulo="Por responsable de facturación" columna="Responsable" filas={data.responsables} cols={cols} total={data.totales} nombre={f => f.responsable} />
      <TablaResumen titulo="Por abogado (solo honorarios)" columna="Abogado" filas={data.resumen_abogados} cols={colsAbogado} total={sumarMontos(data.resumen_abogados, monedaReporte(data))}
        nombre={a => <span className={cn(a.sin_desglose && 'italic text-amber-800')}>{a.abogado}{a.sin_desglose && <SinDesglose />}</span>} />
    </div>
    </div>
  )
}

// ── Detalle: una sola tabla con encabezado y total general fijos ──
const NIVEL_CLS = [
  'bg-theme-from text-white font-bold text-[13px] hover:brightness-110',
  'bg-slate-200 text-slate-900 font-semibold hover:bg-slate-300/70',
  'bg-slate-100 text-slate-800 font-semibold hover:bg-slate-200/70',
]
const sangria = (nivel: number) => ({ paddingLeft: 6 + nivel * 20 })

function Chevron({ abierto, onToggle }: { abierto: boolean; onToggle: () => void }) {
  return (
    <button type="button" aria-expanded={abierto} aria-label={abierto ? 'Cerrar' : 'Abrir'} className="inline-flex shrink-0" onClick={e => { e.stopPropagation(); onToggle() }}>
      <ChevronRight className={cn('w-3.5 h-3.5 opacity-70 transition-transform', abierto && 'rotate-90')} />
    </button>
  )
}

function FilaFactura({ f, abierto, onToggle, cols }: { f: Factura; abierto: boolean; onToggle: () => void; cols: typeof COLS_MONTOS }) {
  const problemas = f.problemas_cfdi ?? []
  const cfdi = f.cfdi ? [f.cfdi.serie, f.cfdi.folio].filter(Boolean).join('-') || 'CFDI' : null
  return (
    <tr className="bg-white hover:bg-theme-light/60 border-b border-slate-100 text-slate-800 cursor-pointer" onClick={onToggle}>
      <td className="py-1 pr-2" style={sangria(3)}>
        <span className="flex items-center gap-1.5 min-w-0">
          <Chevron abierto={abierto} onToggle={onToggle} />
          <span className="font-semibold whitespace-nowrap">{f.factura}</span>
          <span className="text-[11px] text-slate-500 whitespace-nowrap">{formatFecha(f.fecha)} · {STATUS_LABEL[f.status] ?? f.status}</span>
          {cfdi && <span title="Folio CFDI" className="text-[10px] font-semibold rounded px-1.5 py-px bg-theme-light text-theme-text whitespace-nowrap">CFDI {cfdi}</span>}
          {!f.cfdi && f.cfdi_aplica === false && <span className="text-[10px] text-slate-400 whitespace-nowrap" title={f.cfdi_motivo ?? ''}>CFDI no aplica</span>}
          {f.tiene_sin_desglose && <SinDesglose />}
          {problemas.map(p => <span key={p.tipo} title={p.descripcion}><Sev s={p.severidad} /></span>)}
        </span>
      </td>
      <td className={cn(num, 'py-1')}>{dinero(f.cobrado_nativo)} <span className="text-[10px] text-slate-400">{f.moneda}</span></td>
      <MontosCols m={f.montos} cols={cols} dash />
    </tr>
  )
}

function FilaAbogado({ a, f, cols, base }: { a: AbogadoMonto; f: Factura; cols: typeof COLS_MONTOS; base: string }) {
  const tc = tipoCambio(f, base)
  return (
    <tr className={cn('bg-slate-50/70 border-b border-slate-100 text-[11px]', a.sin_desglose ? 'italic text-amber-800' : 'text-slate-600')}>
      <td className="py-0.5 pr-2" style={sangria(4.4)}>{a.abogado}{a.sin_desglose && <SinDesglose />}</td>
      <td className={cn(num, 'py-0.5')} title={tc && f.moneda !== base ? `TC ${tc.toFixed(4)}` : undefined}>
        {tc ? <>{dinero(a.total_mxn / tc)} <span className="text-[10px] opacity-60">{f.moneda}</span></> : '—'}
      </td>
      <MontosCols m={a} cols={cols} dash className="py-0.5" />
    </tr>
  )
}

function FilaPagos({ f, span, base }: { f: Factura; span: number; base: string }) {
  const tc = tipoCambio(f, base)
  const problemas = f.problemas_cfdi ?? []
  const extra = [...problemas.map(p => `${p.descripcion}${p.detalle ? ` (${p.detalle})` : ''}`), ...(f.banderas ?? []).filter(b => !problemas.some(p => p.tipo === b))]
  return (
    <tr className="bg-slate-50/70 border-b border-slate-200 text-[11px] text-slate-500">
      <td colSpan={span} className="pb-1.5 pt-0.5 pr-2" style={sangria(4.4)}>
        <span>Detalle: {VIA_LABEL[f.via] ?? f.via}{f.prebill_id ? ` (Prebill #${f.prebill_id})` : ''}</span>
        <span> · Total factura {dinero(f.total_factura)} {f.moneda}{tc && f.moneda !== base ? ` · TC ${tc.toFixed(4)}` : ''}</span>
        {!!f.pagos.length && <span> · Pagos: {f.pagos.map(p => `${p.numero} ${formatFecha(p.fecha)} ${dinero(p.aplicado)} ${p.moneda}${p.moneda !== base ? ` = ${dinero(p.mxn)} ${base}` : ''}`).join(' · ')}</span>}
        {!f.abogados.length && <span className="italic"> · Sin desglose por abogado (factura solo de gastos)</span>}
        {extra.map(t => <span key={t} className="block text-amber-800">• {t}</span>)}
      </td>
    </tr>
  )
}

export function Detalle({ data }: { data: IngresosResponse }) {
  const base = monedaReporte(data)
  const [texto, setTexto] = useState('')
  const arbol = useMemo(() => filtrarArbol(data.arbol, texto), [data.arbol, texto])
  const [nivel, setNivel] = useState<number | null>(3)
  const [open, setOpen] = useState<Set<string>>(() => abiertosIngresosHasta(data.arbol, 3))
  // Al buscar se vuelve al nivel elegido (si se abrió a mano, se conserva lo abierto).
  useEffect(() => { if (nivel !== null) setOpen(abiertosIngresosHasta(arbol, nivel)) }, [arbol]) // eslint-disable-line react-hooks/exhaustive-deps
  const verHasta = (n: number) => { setNivel(n); setOpen(abiertosIngresosHasta(arbol, n)) }
  const toggle = (k: string) => { setNivel(null); setOpen(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n }) }
  const filas = useMemo(() => filasIngresos(arbol, open), [arbol, open])
  const buscando = !!texto.trim()
  const facturas = useMemo(() => flattenFacturas(data).filter(f => !buscando || coincide(texto, f.cliente, f.factura, ...f.abogados.map(a => a.abogado))), [data, texto, buscando])
  const cols = colsDe(data.solo_honorarios)
  const span = 2 + cols.length
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2 items-center justify-between print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input className={cn(inputCls, 'h-8 pl-8 pr-8')} placeholder="Buscar cliente, factura o abogado" value={texto} onChange={e => setTexto(e.target.value)} aria-label="Buscar" />
            {texto && <button type="button" aria-label="Borrar búsqueda" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" onClick={() => setTexto('')}><X className="w-4 h-4" /></button>}
          </div>
          <div className="flex items-center gap-1 bg-slate-50 p-0.5 rounded-lg border border-slate-200" role="group" aria-label="Ver hasta">
            <span className="pl-2 pr-1 text-[11px] text-slate-500 flex items-center gap-1"><ListTree className="w-3.5 h-3.5" />Ver hasta</span>
            {NIVELES.map((label, n) => <button key={label} type="button" aria-pressed={nivel === n} className={segCls(nivel === n)} onClick={() => verHasta(n)}>{label}</button>)}
          </div>
        </div>
        <BotonCsv nombre={`Ingresos detalle ${data.periodo.desde} ${data.periodo.hasta}`} csv={() => facturasCsv(facturas, base, impuestoDespacho())} disabled={!facturas.length}>CSV ({facturas.length} facturas)</BotonCsv>
      </div>
      {!arbol.length ? <p className="text-sm text-slate-500">{buscando ? 'Ninguna factura coincide.' : 'No hay cobros en este periodo.'}</p> : (
        <div className={cn(marco, 'max-h-[calc(100vh-120px)] min-h-[320px]')}>
          <table className="w-full min-w-[1050px] table-fixed text-xs">
            <colgroup><col /><col className="w-[150px]" />{cols.map(c => <col key={c.k} className={c.k === 'total_mxn' ? 'w-[140px]' : 'w-[125px]'} />)}</colgroup>
            <thead className="sticky top-0 z-10 bg-white shadow-[0_1px_0_#e2e8f0]">
              <tr><th className={th}>Concepto</th><th className={cn(th, 'text-right')}>Cobrado (moneda fact.)</th>{cols.map(c => <th key={c.k} className={cn(th, 'text-right')}>{c.k === 'total_mxn' ? `Total ${base}` : conImpuesto(c.t, impuestoDespacho())}</th>)}</tr>
            </thead>
            <tbody>
              {filas.map(fila => {
                if (fila.tipo === 'grupo') return (
                  <tr key={fila.key} className={cn('cursor-pointer select-none', NIVEL_CLS[fila.nivel])} onClick={() => toggle(fila.key)}>
                    <td className="py-1 pr-2" style={sangria(fila.nivel)}>
                      <span className="flex items-center gap-1.5 min-w-0"><Chevron abierto={fila.abierto} onToggle={() => toggle(fila.key)} />
                        <span className="truncate">{fila.nombre}</span><span className="shrink-0 text-[10px] font-normal opacity-60">{fila.facturas}</span></span>
                    </td>
                    <td />
                    <MontosCols m={fila.subtotal} cols={cols} dash />
                  </tr>
                )
                if (fila.tipo === 'factura') return <FilaFactura key={fila.key} f={fila.f} abierto={fila.abierto} onToggle={() => toggle(fila.key)} cols={cols} />
                if (fila.tipo === 'abogado') return <FilaAbogado key={fila.key} a={fila.a} f={fila.f} cols={cols} base={base} />
                return <FilaPagos key={fila.key} f={fila.f} span={span} base={base} />
              })}
            </tbody>
            <tfoot className="sticky bottom-0 bg-slate-100 font-semibold text-slate-900 shadow-[0_-1px_0_#cbd5e1]">
              <tr><td className="px-2 py-1.5">Total general{buscando && <span className="ml-1 text-[10px] font-normal text-slate-500">(del periodo; la búsqueda solo oculta facturas)</span>}</td><td />
                <MontosCols m={data.totales} cols={cols} className="py-1.5" /></tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}

// ── Conciliación con CFDI e inconsistencias ──
export function Conciliacion({ data }: { data: IngresosResponse }) {
  const grupos = useMemo(() => agruparInconsistencias(data.inconsistencias), [data.inconsistencias])
  const [tipo, setTipo] = useState('')
  const lista = tipo ? grupos.find(g => g.tipo === tipo)?.items ?? [] : (data.inconsistencias ?? [])
  const c = data.conciliacion
  const n = (x?: unknown[]) => x?.length ?? 0
  return (
    <div className="space-y-4">
      {c && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="border border-slate-200 rounded-xl bg-white p-3"><p className="text-[11px] text-slate-500">CFDI desde</p><p className="text-sm font-semibold">{PROVEEDOR_LABEL[c.proveedor] ?? c.proveedor}</p>
            <p className="text-[10px] text-slate-500">{c.solo_pagadas ? 'Solo facturas pagadas' : 'Todas las facturas'}</p></div>
          <div className="border border-slate-200 rounded-xl bg-white p-3"><p className="text-[11px] text-slate-500">Facturas sin CFDI</p><p className="text-lg font-bold tabular-nums">{n(c.facturas_sin_cfdi)}</p></div>
          <div className="border border-slate-200 rounded-xl bg-white p-3"><p className="text-[11px] text-slate-500">Importes que no cuadran</p><p className="text-lg font-bold tabular-nums">{n(c.importes_no_cuadran)}</p></div>
          <div className="border border-slate-200 rounded-xl bg-white p-3"><p className="text-[11px] text-slate-500">CFDI sin factura</p><p className="text-lg font-bold tabular-nums">{n(c.cfdi_sin_factura)}</p></div>
        </div>
      )}
      {c && c.aplica === false && <p className="text-xs text-slate-600 rounded-lg border border-slate-200 bg-slate-50 p-2">La conciliación con CFDI no aplica con la configuración actual del despacho.</p>}

      <section className="border border-slate-200 rounded-xl bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-slate-800">Inconsistencias ({data.inconsistencias?.length ?? 0})</h2>
          <BotonCsv nombre={`Ingresos inconsistencias ${data.periodo.desde} ${data.periodo.hasta}`} csv={() => inconsistenciasCsv(lista)} disabled={!lista.length} />
        </div>
        {!grupos.length ? <p className="text-sm text-emerald-700 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />Sin inconsistencias en el periodo.</p> : (
          <>
            <div className="flex flex-wrap gap-1.5 mb-3">
              <button type="button" aria-pressed={!tipo} onClick={() => setTipo('')} className={cn('text-xs rounded-full border px-2.5 py-1', !tipo ? 'bg-theme-light border-theme-border text-theme-text font-semibold' : 'border-slate-200 text-slate-600')}>Todas</button>
              {grupos.map(g => (
                <button key={g.tipo} type="button" aria-pressed={tipo === g.tipo} title={g.descripcion} onClick={() => setTipo(t => t === g.tipo ? '' : g.tipo)}
                  className={cn('text-xs rounded-full border px-2.5 py-1 flex items-center gap-1.5', tipo === g.tipo ? 'bg-theme-light border-theme-border text-theme-text font-semibold' : 'border-slate-200 text-slate-600')}>
                  <Sev s={g.severidad} />{g.descripcion} <span className="tabular-nums text-slate-500">{g.total}</span>
                </button>
              ))}
            </div>
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
              <table className="w-full min-w-[720px] text-xs">
                <thead className="sticky top-0 bg-white"><tr className="text-left border-b border-slate-200"><th className={th}>Severidad</th><th className={th}>Qué pasa</th><th className={th}>Factura</th><th className={th}>Cliente</th><th className={th}>Detalle</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {lista.map((i, idx) => (
                    <tr key={`${i.tipo}-${i.factura ?? ''}-${idx}`} className="align-top">
                      <td className="py-1.5 pr-3"><Sev s={i.severidad} /></td>
                      <td className="py-1.5 pr-3">{i.descripcion}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{i.factura || '—'}</td>
                      <td className="py-1.5 pr-3">{i.cliente || '—'}</td>
                      <td className="py-1.5 text-slate-500 max-w-[360px] break-words">{i.detalle || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
