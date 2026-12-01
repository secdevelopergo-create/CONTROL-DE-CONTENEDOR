import React, { useState } from 'react';
import {
  Plus,
  Play,
  FileSpreadsheet,
  Archive,
  ArchiveRestore,
  Calendar,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Package,
  Layers,
  ShieldCheck,
  Download,
} from 'lucide-react';
import { Container, ContainerStats } from '../types';

interface DashboardProps {
  containers: Container[];
  containerStatsMap: Record<string, ContainerStats>;
  showBackupReminder: boolean;
  onBackupNow: () => Promise<void>;
  onSelectContainer: (containerId: string) => void;
  onNewContainer: () => void;
  onArchiveContainer: (containerId: string) => void;
  onRestoreContainer: (containerId: string) => void;
  onExportReport: (container: Container) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({
  containers,
  containerStatsMap,
  showBackupReminder,
  onBackupNow,
  onSelectContainer,
  onNewContainer,
  onArchiveContainer,
  onRestoreContainer,
  onExportReport,
}) => {
  const [archiveConfirmId, setArchiveConfirmId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [isBackingUpNow, setIsBackingUpNow] = useState(false);

  const activeContainers = containers.filter((c) => !c.archived);
  const archivedContainers = containers.filter((c) => !!c.archived);
  const displayedContainers = showArchived ? archivedContainers : activeContainers;

  const getStatusBadge = (status: Container['status']) => {
    switch (status) {
      case 'SIN_INICIAR':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300">
            <Clock className="w-3.5 h-3.5 text-slate-500" />
            SIN INICIAR
          </span>
        );
      case 'EN_PROCESO':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
            <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
            EN PROCESO
          </span>
        );
      case 'FINALIZADO_CORRECTO':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            FINALIZADO CORRECTO
          </span>
        );
      case 'FINALIZADO_CON_DIFERENCIAS':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            FINALIZADO CON DIFERENCIAS
          </span>
        );
      default:
        return null;
    }
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('es-ES', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const totalActive = activeContainers.length;
  const inProgressCount = activeContainers.filter((c) => c.status === 'EN_PROCESO').length;
  const completedCount = activeContainers.filter(
    (c) => c.status === 'FINALIZADO_CORRECTO' || c.status === 'FINALIZADO_CON_DIFERENCIAS'
  ).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* 24h Backup Reminder Banner when active EN_PROCESO containers exist */}
      {showBackupReminder && (
        <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm text-amber-950 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-extrabold text-amber-950">
                Tienes contenedores en proceso y hace más de 24 horas que no realizas un respaldo JSON
              </p>
              <p className="text-amber-800 text-xs">
                Te recomendamos descargar una copia de seguridad local para proteger todos los conteos e historiales.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBackingUpNow}
            onClick={async () => {
              setIsBackingUpNow(true);
              try {
                await onBackupNow();
              } finally {
                setIsBackingUpNow(false);
              }
            }}
            className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 self-start sm:self-center shadow-xs flex items-center gap-1.5 min-h-[44px]"
          >
            <Download className="w-4 h-4" />
            <span>{isBackingUpNow ? 'Generando...' : 'Hacer respaldo ahora'}</span>
          </button>
        </div>
      )}

      {/* Top Banner & Main Action */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-blue-600" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Operación de Almacén
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            CONTROL DE CONTENEDORES
          </h1>
          <p className="text-sm sm:text-base text-slate-600 max-w-2xl">
            Gestiona la descarga física de bultos importados desde Excel. Registra referencias en tiempo real, verifica faltantes y genera informes de auditoría.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <button
            onClick={onNewContainer}
            className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm sm:text-base shadow-md shadow-blue-600/20 transition-all flex items-center justify-center gap-2 active:scale-95 min-h-[48px]"
          >
            <Plus className="w-5 h-5 stroke-[2.5]" />
            <span>+ NUEVO CONTENEDOR</span>
          </button>
        </div>
      </div>

      {/* Global Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-4 shadow-xs">
          <div className="w-12 h-12 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Contenedores Activos
            </p>
            <p className="text-2xl font-bold text-slate-900">{totalActive}</p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-4 shadow-xs">
          <div className="w-12 h-12 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600">
            <Clock className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold text-blue-600 uppercase tracking-wider">
              En Descarga Activa
            </p>
            <p className="text-2xl font-bold text-slate-900">{inProgressCount}</p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-4 shadow-xs">
          <div className="w-12 h-12 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold text-emerald-600 uppercase tracking-wider">
              Finalizados
            </p>
            <p className="text-2xl font-bold text-slate-900">{completedCount}</p>
          </div>
        </div>
      </div>

      {/* Containers List Section */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <span>{showArchived ? 'Contenedores Archivados' : 'Listado de Contenedores'}</span>
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-700">
              {displayedContainers.length}
            </span>
          </h2>

          <button
            type="button"
            onClick={() => {
              setArchiveConfirmId(null);
              setShowArchived((prev) => !prev);
            }}
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors flex items-center gap-1.5 min-h-[40px] ${
              showArchived
                ? 'bg-slate-900 border-slate-900 text-white'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Archive className="w-4 h-4" />
            <span>
              {showArchived
                ? `Volver a activos (${activeContainers.length})`
                : `Ver archivados (${archivedContainers.length})`}
            </span>
          </button>
        </div>

        {displayedContainers.length === 0 ? (
          <div className="bg-white rounded-2xl border-2 border-dashed border-slate-200 p-10 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
              {showArchived ? <Archive className="w-8 h-8" /> : <Package className="w-8 h-8" />}
            </div>
            <div className="max-w-md mx-auto space-y-1">
              <h3 className="text-lg font-bold text-slate-800">
                {showArchived
                  ? 'No hay contenedores archivados'
                  : 'No hay contenedores registrados aún'}
              </h3>
              <p className="text-sm text-slate-500">
                {showArchived
                  ? 'Los contenedores que archives aparecerán aquí con todo su historial intacto.'
                  : 'Comienza importando un archivo Excel o CSV con el manifiesto de carga.'}
              </p>
            </div>
            {!showArchived && (
              <div className="pt-2 flex items-center justify-center">
                <button
                  onClick={onNewContainer}
                  className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all flex items-center gap-2 min-h-[48px]"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ NUEVO CONTENEDOR</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {displayedContainers.map((c) => {
              const stats = containerStatsMap[c.id];
              const pct = stats ? stats.progressPercentage : 0;
              const expected = stats ? stats.expectedPackages : 0;
              const registered = stats ? stats.registeredPackages : 0;
              const totalRefs = stats ? stats.totalReferences : 0;
              const missing = stats ? stats.missingPackages : 0;

              return (
                <div
                  key={c.id}
                  className={`bg-white rounded-2xl border shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden group ${
                    c.archived ? 'border-slate-300 opacity-95' : 'border-slate-200'
                  }`}
                >
                  {/* Card Header */}
                  <div className="p-5 border-b border-slate-100 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                            CONTENEDOR
                          </span>
                          {c.line && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                              {c.line}
                            </span>
                          )}
                        </div>
                        <h3 className="text-xl font-extrabold font-mono text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                          {c.code}
                        </h3>
                      </div>
                      <div className="shrink-0">{getStatusBadge(c.status)}</div>
                    </div>

                    {(c.documentNumber || c.physicalContainer) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {c.documentNumber && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            Doc: {c.documentNumber}
                          </span>
                        )}
                        {c.physicalContainer && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-blue-50 text-blue-800 border border-blue-200">
                            Físico: {c.physicalContainer}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Importado: {formatDate(c.createdAt)}</span>
                    </div>
                  </div>

                  {/* Card Body: Stats */}
                  <div className="p-5 space-y-4 bg-slate-50/50">
                    {/* Progress bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-slate-600">Progreso de descarga</span>
                        <span className={`font-mono ${pct === 100 ? 'text-emerald-600 font-bold' : 'text-blue-600'}`}>
                          {pct}%
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-500 ${
                            pct === 100
                              ? 'bg-emerald-500'
                              : pct > 0
                              ? 'bg-blue-600'
                              : 'bg-slate-300'
                          }`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>

                    {/* Metric Pills */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <p className="text-[10px] font-medium text-slate-500 uppercase">
                          Referencias
                        </p>
                        <p className="text-sm sm:text-base font-bold font-mono text-slate-800">
                          {totalRefs}
                        </p>
                      </div>

                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <p className="text-[10px] font-medium text-slate-500 uppercase">
                          Bultos
                        </p>
                        <p className="text-sm sm:text-base font-bold font-mono">
                          <span className={registered >= expected && expected > 0 ? 'text-emerald-600' : 'text-slate-900'}>
                            {registered}
                          </span>
                          <span className="text-slate-400 font-normal"> / {expected}</span>
                        </p>
                      </div>

                      <div
                        className={`p-2 rounded-xl border ${
                          missing > 0 ? 'bg-amber-50/60 border-amber-200' : 'bg-white border-slate-200'
                        }`}
                      >
                        <p
                          className={`text-[10px] font-medium uppercase truncate ${
                            missing > 0 ? 'text-amber-800' : 'text-slate-500'
                          }`}
                        >
                          {c.status.startsWith('FINALIZADO') ? 'Faltantes' : 'Por contar'}
                        </p>
                        <p
                          className={`text-sm sm:text-base font-bold font-mono ${
                            missing > 0 ? 'text-amber-800' : 'text-slate-700'
                          }`}
                        >
                          {missing}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Card Footer / Actions */}
                  <div className="p-4 bg-white border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      onClick={() => onSelectContainer(c.id)}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5 shadow-xs min-h-[44px]"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{c.status.startsWith('FINALIZADO') ? 'Ver Conteo' : 'Abrir Descarga'}</span>
                    </button>

                    <button
                      onClick={() => onExportReport(c)}
                      title="Descargar informe Excel"
                      className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    </button>

                    {c.archived ? (
                      <button
                        type="button"
                        onClick={() => onRestoreContainer(c.id)}
                        title="Restaurar contenedor a la lista principal"
                        className="px-3 py-2.5 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors text-xs font-bold flex items-center gap-1 min-h-[44px]"
                      >
                        <ArchiveRestore className="w-4 h-4" />
                        <span>Restaurar</span>
                      </button>
                    ) : archiveConfirmId === c.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onArchiveContainer(c.id);
                            setArchiveConfirmId(null);
                          }}
                          className="px-2.5 py-2 rounded-lg bg-slate-800 text-white text-[11px] font-bold hover:bg-slate-900 min-h-[40px]"
                        >
                          Archivar
                        </button>
                        <button
                          type="button"
                          onClick={() => setArchiveConfirmId(null)}
                          className="px-2.5 py-2 rounded-lg bg-slate-200 text-slate-700 text-[11px] font-bold min-h-[40px]"
                        >
                          X
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setArchiveConfirmId(c.id)}
                        title="Archivar contenedor (conserva todo el historial)"
                        className="p-2.5 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Information footer note */}
      <div className="bg-slate-100/90 rounded-2xl p-5 border border-slate-200 flex flex-col sm:flex-row items-start gap-3.5 text-xs text-slate-600">
        <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold text-slate-900">
            Almacenamiento Local Autónomo (IndexedDB) · Un Solo Dispositivo
          </p>
          <p>
            Todos los conteos, bultos e historiales se guardan exclusivamente en el navegador local de este equipo. Ningún contenedor o historial se elimina permanentemente; puedes archivarlos y restaurarlos en cualquier momento. Utiliza <strong>Respaldo</strong> para exportar o transferir tus datos en JSON.
          </p>
        </div>
      </div>
    </div>
  );
};
