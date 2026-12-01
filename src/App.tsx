import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Container,
  ContainerStats,
  ReferenceItem,
  Movement,
  UnidentifiedItem,
  ContainerLine,
  GroupedImportRow,
} from './types';
import { AlertTriangle, X } from 'lucide-react';
import { dbService, computeContainerStats } from './services/db';
import { INITIAL_CONTAINERS } from './data/initialContainers';
import { createReferenceItems } from './services/excel';
import { Header } from './components/Header';
import { Dashboard } from './components/Dashboard';
import { DownloadScreen } from './components/DownloadScreen';
import { ImportModal } from './components/ImportModal';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { HelpModal } from './components/HelpModal';
import { ReportExportModal } from './components/ReportExportModal';

const LAST_BACKUP_STORAGE_KEY = 'last_backup_at';
const BACKUP_REMINDER_MS = 24 * 60 * 60 * 1000;

export default function App() {
  const [containers, setContainers] = useState<Container[]>([]);
  const [containerStatsMap, setContainerStatsMap] = useState<Record<string, ContainerStats>>({});
  const [activeContainerId, setActiveContainerId] = useState<string | null>(null);
  const [storageProtected, setStorageProtected] = useState<boolean | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  // Modals
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [preloadWarnings, setPreloadWarnings] = useState<string[]>([]);

  // Quick report from dashboard
  const [dashboardReportTarget, setDashboardReportTarget] = useState<{
    container: Container;
    stats: ContainerStats;
    references: ReferenceItem[];
    unidentified: UnidentifiedItem[];
    movements: Movement[];
  } | null>(null);

  // Request persistent storage on startup
  useEffect(() => {
    let isMounted = true;
    const requestPersistence = async () => {
      try {
        if (typeof navigator !== 'undefined' && navigator.storage) {
          let granted = false;
          if (typeof navigator.storage.persisted === 'function') {
            granted = await navigator.storage.persisted();
          }
          if (!granted && typeof navigator.storage.persist === 'function') {
            granted = await navigator.storage.persist();
          }
          if (isMounted) setStorageProtected(granted);
        } else if (isMounted) {
          setStorageProtected(false);
        }
      } catch {
        if (isMounted) setStorageProtected(false);
      }
    };
    requestPersistence();
    return () => {
      isMounted = false;
    };
  }, []);

  // Load all containers and their statistics from IndexedDB (without modifying existing records)
  const refreshContainers = useCallback(async () => {
    try {
      const list = await dbService.getAllContainers();
      setContainers(list);

      const statsMap: Record<string, ContainerStats> = {};
      for (const c of list) {
        const refs = await dbService.getReferencesByContainer(c.id);
        const unids = await dbService.getUnidentifiedByContainer(c.id);
        statsMap[c.id] = computeContainerStats(refs, unids);
      }
      setContainerStatsMap(statsMap);
    } catch (err) {
      console.error('Error cargando contenedores desde IndexedDB:', err);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    const init = async () => {
      try {
        const result = await dbService.preloadInitialContainers(INITIAL_CONTAINERS);
        if (isMounted && result.warnings.length > 0) {
          setPreloadWarnings(result.warnings);
        }
      } catch (err) {
        console.error('Error precargando contenedores iniciales:', err);
      } finally {
        if (isMounted) {
          await refreshContainers();
        }
      }
    };
    init();
    return () => {
      isMounted = false;
    };
  }, [refreshContainers]);

  // Show 24h backup reminder if there are active EN_PROCESO containers and >24h since last backup
  const showBackupReminder = useMemo(() => {
    const hasActiveInProgress = containers.some(
      (c) => !c.archived && c.status === 'EN_PROCESO'
    );
    if (!hasActiveInProgress) return false;
    if (!lastBackupAt) return true;
    const parsedMs = new Date(lastBackupAt).getTime();
    if (isNaN(parsedMs)) return true;
    return Date.now() - parsedMs > BACKUP_REMINDER_MS;
  }, [containers, lastBackupAt]);

  // Direct full backup download for the 24h reminder button
  const handleBackupNow = async () => {
    const data = await dbService.exportBackup();
    const jsonString = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `Respaldo_Control_Descarga_${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    const nowIso = new Date().toISOString();
    try {
      localStorage.setItem(LAST_BACKUP_STORAGE_KEY, nowIso);
    } catch {
      // ignore storage issues
    }
    setLastBackupAt(nowIso);
  };

  // Handle new container import confirmation with duplicate protection
  const handleConfirmImport = async (data: {
    containerCode: string;
    line: ContainerLine;
    documentNumber?: string;
    physicalContainer?: string;
    sourceSha256?: string;
    fileName: string;
    grouped: GroupedImportRow[];
  }) => {
    const containerId = 'cont_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const now = new Date().toISOString();

    const newContainer: Container = {
      id: containerId,
      code: data.containerCode,
      line: data.line,
      documentNumber: data.documentNumber,
      physicalContainer: data.physicalContainer,
      sourceSha256: data.sourceSha256,
      createdAt: now,
      startedAt: null,
      completedAt: null,
      status: 'SIN_INICIAR',
      fileName: data.fileName,
      archived: false,
      archivedAt: null,
    };

    const referenceItems = createReferenceItems(containerId, data.grouped);

    await dbService.createNewContainer(newContainer, referenceItems);
    await refreshContainers();
    setActiveContainerId(containerId);
  };

  // Archive container (preserves all references, movements, and history)
  const handleArchiveContainer = async (containerId: string) => {
    try {
      await dbService.archiveContainer(containerId);
      if (activeContainerId === containerId) {
        setActiveContainerId(null);
      }
      await refreshContainers();
    } catch (err: any) {
      console.error('Error archivando contenedor:', err);
    }
  };

  // Restore archived container
  const handleRestoreContainer = async (containerId: string) => {
    try {
      await dbService.restoreContainer(containerId);
      await refreshContainers();
    } catch (err: any) {
      console.error('Error restaurando contenedor:', err);
    }
  };

  // Handle report export trigger from Dashboard
  const handleOpenDashboardReport = async (container: Container) => {
    try {
      const refs = await dbService.getReferencesByContainer(container.id);
      const unids = await dbService.getUnidentifiedByContainer(container.id);
      const movs = await dbService.getMovementsByContainer(container.id);
      const stats = computeContainerStats(refs, unids);

      setDashboardReportTarget({
        container,
        stats,
        references: refs,
        unidentified: unids,
        movements: movs,
      });
    } catch (err: any) {
      console.error('Error preparando informe:', err);
    }
  };

  const activeContainer = containers.find((c) => c.id === activeContainerId);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900 font-sans">
      {/* App Header */}
      <Header
        activeContainerCode={activeContainer?.code}
        storageProtected={storageProtected}
        onOpenBackup={() => setIsBackupOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        onNavigateHome={() => setActiveContainerId(null)}
      />

      {/* Main View Area */}
      <main className="flex-1 pb-16">
        {preloadWarnings.length > 0 && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-4 shadow-sm flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-sm space-y-1">
                  <p className="font-semibold">Aviso de validación en carga inicial</p>
                  {preloadWarnings.map((warning, idx) => (
                    <p key={idx}>{warning}</p>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreloadWarnings([])}
                className="p-1 text-amber-700 hover:text-amber-900 rounded-lg hover:bg-amber-100"
                aria-label="Cerrar aviso"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {activeContainerId ? (
          <DownloadScreen
            containerId={activeContainerId}
            onBack={() => {
              setActiveContainerId(null);
              refreshContainers();
            }}
            onRefreshAll={refreshContainers}
          />
        ) : (
          <Dashboard
            containers={containers}
            containerStatsMap={containerStatsMap}
            showBackupReminder={showBackupReminder}
            onBackupNow={handleBackupNow}
            onSelectContainer={(id) => setActiveContainerId(id)}
            onNewContainer={() => setIsImportOpen(true)}
            onArchiveContainer={handleArchiveContainer}
            onRestoreContainer={handleRestoreContainer}
            onExportReport={handleOpenDashboardReport}
          />
        )}
      </main>

      {/* Import Modal */}
      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onConfirmImport={handleConfirmImport}
      />

      {/* Backup and Restore Modal */}
      <BackupRestoreModal
        isOpen={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
        onRestored={() => {
          refreshContainers();
        }}
        onBackupExported={(iso) => setLastBackupAt(iso)}
      />

      {/* Help Modal */}
      <HelpModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />

      {/* Dashboard Report Modal */}
      {dashboardReportTarget && (
        <ReportExportModal
          isOpen={true}
          container={dashboardReportTarget.container}
          stats={dashboardReportTarget.stats}
          references={dashboardReportTarget.references}
          unidentified={dashboardReportTarget.unidentified}
          movements={dashboardReportTarget.movements}
          onClose={() => setDashboardReportTarget(null)}
        />
      )}
    </div>
  );
}
