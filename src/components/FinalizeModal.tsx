import React, { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  CheckCircle2,
  AlertTriangle,
  X,
  FileSpreadsheet,
  AlertOctagon,
  ArrowRight,
  RotateCcw,
  FileJson,
} from 'lucide-react';
import { Container, ReferenceItem, UnidentifiedItem, ContainerStats } from '../types';

interface FinalizeModalProps {
  isOpen: boolean;
  container: Container;
  stats: ContainerStats;
  references: ReferenceItem[];
  unidentified: UnidentifiedItem[];
  onClose: () => void;
  onConfirmFinalize: (status: Container['status'], notes?: string) => Promise<void>;
  onReopenContainer?: () => Promise<void>;
  onDownloadExcelReport: () => void;
  onDownloadSingleJsonBackup?: () => Promise<void>;
}

export const FinalizeModal: React.FC<FinalizeModalProps> = ({
  isOpen,
  container,
  stats,
  references,
  unidentified,
  onClose,
  onConfirmFinalize,
  onReopenContainer,
  onDownloadExcelReport,
  onDownloadSingleJsonBackup,
}) => {
  const [finalNotes, setFinalNotes] = useState(container.notes || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [justFinalized, setJustFinalized] = useState(false);
  const [showReopenConfirm, setShowReopenConfirm] = useState(false);

  const missingRefs = references.filter((r) => r.registeredPackages < r.expectedPackages);
  const overageRefs = references.filter((r) => r.registeredPackages > r.expectedPackages);
  const hasDifferences =
    missingRefs.length > 0 || overageRefs.length > 0 || unidentified.length > 0;

  useEffect(() => {
    if (isOpen) {
      setJustFinalized(false);
      setShowReopenConfirm(false);
      setFinalNotes(container.notes || '');
      if (!hasDifferences) {
        try {
          confetti({
            particleCount: 100,
            spread: 70,
            origin: { y: 0.6 },
          });
        } catch {
          // Safe if canvas unavailable
        }
      }
    }
  }, [isOpen, hasDifferences, container.notes]);

  if (!isOpen) return null;

  const handleFinish = async () => {
    setIsSubmitting(true);
    try {
      const finalStatus = hasDifferences
        ? 'FINALIZADO_CON_DIFERENCIAS'
        : 'FINALIZADO_CORRECTO';
      await onConfirmFinalize(finalStatus, finalNotes.trim());
      setJustFinalized(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isAlreadyFinalized =
    container.status === 'FINALIZADO_CORRECTO' ||
    container.status === 'FINALIZADO_CON_DIFERENCIAS';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl my-6 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div
          className={`px-6 py-4 text-white flex items-center justify-between ${
            hasDifferences ? 'bg-amber-600' : 'bg-emerald-600'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {hasDifferences ? (
              <AlertTriangle className="w-6 h-6 stroke-[2.5]" />
            ) : (
              <CheckCircle2 className="w-6 h-6 stroke-[2.5]" />
            )}
            <div>
              <h2 className="text-base font-extrabold uppercase tracking-tight">
                {hasDifferences
                  ? 'DESCARGA FINALIZADA CON DIFERENCIAS'
                  : 'DESCARGA COMPLETADA CORRECTAMENTE'}
              </h2>
              <p className="text-xs text-white/80">
                Contenedor: <span className="font-mono font-bold">{container.code}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-black/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Post-finalization confirmation with automatic JSON backup + Excel report offer */}
          {justFinalized && (
            <div className="p-4 bg-emerald-50 border-2 border-emerald-400 rounded-xl space-y-3 text-xs text-emerald-950">
              <div className="flex items-start gap-2.5">
                <FileJson className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-extrabold text-sm text-emerald-900">
                    Contenedor finalizado y respaldo JSON generado automáticamente
                  </p>
                  <p className="text-emerald-800 mt-0.5">
                    Se descargó automáticamente el respaldo JSON individual de este contenedor (contenedor, referencias, movimientos y no identificados). Ahora también puedes descargar el informe Excel.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onDownloadExcelReport}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 active:scale-95 min-h-[48px]"
              >
                <FileSpreadsheet className="w-5 h-5" />
                <span>Descargar Informe Excel (.xlsx)</span>
              </button>
            </div>
          )}

          {/* CASO A: TODO CORRECTO */}
          {!hasDifferences ? (
            <div className="space-y-4">
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-center space-y-2">
                <div className="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center mx-auto text-emerald-600">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-emerald-900">
                  ¡Coincidencia Exacta al 100%!
                </h3>
                <p className="text-xs text-emerald-800">
                  Todas las referencias y bultos descargados coinciden exactamente con el manifiesto Excel original. No se detectaron faltantes, sobrantes ni mercancía desconocida.
                </p>
              </div>

              {/* Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <p className="text-[10px] font-bold text-slate-500 uppercase">Referencias</p>
                  <p className="text-lg font-mono font-bold text-emerald-700">
                    {stats.completeReferences} / {stats.totalReferences}
                  </p>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <p className="text-[10px] font-bold text-slate-500 uppercase">Bultos Esperados</p>
                  <p className="text-lg font-mono font-bold text-slate-800">
                    {stats.expectedPackages}
                  </p>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <p className="text-[10px] font-bold text-slate-500 uppercase">Bultos Recibidos</p>
                  <p className="text-lg font-mono font-bold text-emerald-700">
                    {stats.registeredPackages}
                  </p>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <p className="text-[10px] font-bold text-slate-500 uppercase">Diferencia</p>
                  <p className="text-lg font-mono font-bold text-emerald-600">0</p>
                </div>
              </div>
            </div>
          ) : (
            /* CASO B: HAY DIFERENCIAS */
            <div className="space-y-4">
              <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
                <AlertOctagon className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">El conteo no coincide exactamente con el manifiesto.</p>
                  <p className="text-amber-800 mt-0.5">
                    En la operativa real de contenedores pueden existir faltantes o sobrantes físicos. Puedes dar por concluida la descarga con estas discrepancias para formalizar el informe de auditoría.
                  </p>
                </div>
              </div>

              {/* FALTANTES */}
              {missingRefs.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700 uppercase">
                    <span className="flex items-center gap-1.5 text-amber-800">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                      REFERENCIAS FALTANTES ({missingRefs.length} ref, {stats.missingPackages} bultos)
                    </span>
                  </div>
                  <div className="border border-slate-200 rounded-xl overflow-hidden max-h-40 overflow-y-auto divide-y divide-slate-100 text-xs font-mono">
                    {missingRefs.map((r) => {
                      const faltan = r.expectedPackages - r.registeredPackages;
                      return (
                        <div
                          key={r.id}
                          className="p-2.5 flex items-center justify-between bg-amber-50/40 hover:bg-amber-50/80"
                        >
                          <span className="font-bold text-slate-900">{r.reference}</span>
                          <div className="text-right text-slate-700">
                            <span>Esperados {r.expectedPackages}</span> —{' '}
                            <span>Recibidos {r.registeredPackages}</span> —{' '}
                            <span className="text-amber-800 font-bold">Faltan {faltan}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* SOBRANTES */}
              {overageRefs.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-rose-800 uppercase">
                    <span className="flex items-center gap-1.5">
                      <AlertOctagon className="w-3.5 h-3.5 text-rose-600" />
                      REFERENCIAS CON SOBRANTES ({overageRefs.length})
                    </span>
                  </div>
                  <div className="border border-rose-200 rounded-xl overflow-hidden max-h-36 overflow-y-auto divide-y divide-rose-100 text-xs font-mono">
                    {overageRefs.map((r) => {
                      const sobran = r.registeredPackages - r.expectedPackages;
                      return (
                        <div
                          key={r.id}
                          className="p-2.5 flex items-center justify-between bg-rose-50/40"
                        >
                          <span className="font-bold text-slate-900">{r.reference}</span>
                          <div className="text-right text-rose-800">
                            <span>Esperados {r.expectedPackages}</span> —{' '}
                            <span>Recibidos {r.registeredPackages}</span> —{' '}
                            <span className="font-bold">Sobran +{sobran}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* MERCANCÍA NO IDENTIFICADA */}
              {unidentified.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-purple-900 uppercase">
                    <span>MERCANCÍA NO IDENTIFICADA ({unidentified.length})</span>
                  </div>
                  <div className="border border-purple-200 rounded-xl overflow-hidden max-h-36 overflow-y-auto divide-y divide-purple-100 text-xs font-mono">
                    {unidentified.map((u) => (
                      <div
                        key={u.id}
                        className="p-2.5 flex items-center justify-between bg-purple-50/40"
                      >
                        <span className="font-bold text-slate-900">{u.reference}</span>
                        <div className="text-right text-purple-800">
                          <span className="font-bold">{u.registeredPackages} bultos</span>
                          {u.notes && (
                            <span className="text-[11px] block text-slate-500 font-sans">
                              {u.notes}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Observations / Final Notes */}
          {!justFinalized && (
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Observaciones Finales de la Descarga:
              </label>
              <textarea
                rows={2}
                placeholder="Detalles sobre el precinto, estado de la mercancía, incidencias..."
                value={finalNotes}
                onChange={(e) => setFinalNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          {/* Quick export buttons when viewing an already finalized container */}
          {isAlreadyFinalized && !justFinalized && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={onDownloadExcelReport}
                className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 min-h-[44px]"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Descargar Informe Excel</span>
              </button>
              {onDownloadSingleJsonBackup && (
                <button
                  type="button"
                  onClick={onDownloadSingleJsonBackup}
                  className="py-2.5 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 min-h-[44px]"
                >
                  <FileJson className="w-4 h-4 text-blue-600" />
                  <span>Descargar Respaldo JSON</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          {isAlreadyFinalized && onReopenContainer && !justFinalized ? (
            showReopenConfirm ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onReopenContainer();
                    onClose();
                  }}
                  className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 min-h-[40px]"
                >
                  Sí, reabrir descarga
                </button>
                <button
                  type="button"
                  onClick={() => setShowReopenConfirm(false)}
                  className="px-3 py-2 rounded-xl bg-slate-200 text-slate-700 text-xs font-bold min-h-[40px]"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowReopenConfirm(true)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold flex items-center gap-1.5 min-h-[40px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reabrir Descarga</span>
              </button>
            )
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            {justFinalized ? (
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold min-h-[44px]"
              >
                Cerrar
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold min-h-[44px]"
                >
                  Continuar Contando
                </button>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleFinish}
                  className={`px-5 py-2.5 rounded-xl text-white text-xs font-bold shadow-md flex items-center gap-2 active:scale-95 transition-all min-h-[48px] ${
                    hasDifferences
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <span>
                    {isSubmitting
                      ? 'Finalizando...'
                      : hasDifferences
                      ? 'Confirmar Finalización Con Diferencias'
                      : 'Confirmar Finalización Correcta'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
