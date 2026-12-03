import {
  Container,
  ReferenceItem,
  Movement,
  UnidentifiedItem,
  BackupData,
  ReferenceStatus,
  ContainerStatus,
  ContainerStats,
} from '../types';
import { InitialContainerSpec } from '../data/initialContainers';

const DB_NAME = 'ControlDescargaContenedoresDB';
const DB_VERSION = 1;

class IndexedDBStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private preloadMutex: Promise<unknown> = Promise.resolve();

  private getDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        reject(new Error('IndexedDB no está disponible en este entorno.'));
        return;
      }

      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        // Containers
        if (!db.objectStoreNames.contains('containers')) {
          const cStore = db.createObjectStore('containers', { keyPath: 'id' });
          cStore.createIndex('code', 'code', { unique: false });
        }

        // References
        if (!db.objectStoreNames.contains('references')) {
          const refStore = db.createObjectStore('references', { keyPath: 'id' });
          refStore.createIndex('containerId', 'containerId', { unique: false });
          refStore.createIndex('container_ref', ['containerId', 'reference'], { unique: false });
        }

        // Movements
        if (!db.objectStoreNames.contains('movements')) {
          const movStore = db.createObjectStore('movements', { keyPath: 'id' });
          movStore.createIndex('containerId', 'containerId', { unique: false });
          movStore.createIndex('timestamp', 'timestamp', { unique: false });
        }

        // Unidentified
        if (!db.objectStoreNames.contains('unidentified')) {
          const unStore = db.createObjectStore('unidentified', { keyPath: 'id' });
          unStore.createIndex('containerId', 'containerId', { unique: false });
        }
      };

      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = () => {
        reject(request.error);
      };
    });

    return this.dbPromise;
  }

  // --- CONTAINERS ---

  async getAllContainers(): Promise<Container[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('containers', 'readonly');
      const store = tx.objectStore('containers');
      const request = store.getAll();

      request.onsuccess = () => {
        const list = (request.result as Container[]) || [];
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async getContainer(id: string): Promise<Container | null> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('containers', 'readonly');
      const store = tx.objectStore('containers');
      const request = store.get(id);

      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  }

  async getContainerByCode(code: string): Promise<Container | null> {
    const db = await this.getDB();
    const normalizedTarget = normalizeContainerCode(code);
    return new Promise((resolve, reject) => {
      const tx = db.transaction('containers', 'readonly');
      const store = tx.objectStore('containers');
      const request = store.getAll();

      request.onsuccess = () => {
        const list = (request.result as Container[]) || [];
        const match = list.find((c) => normalizeContainerCode(c.code) === normalizedTarget);
        resolve(match || null);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async findContainerImportConflict(params: {
    code?: string;
    physicalContainer?: string;
    sourceSha256?: string;
    excludeContainerId?: string;
  }): Promise<{
    field: 'sourceSha256' | 'code' | 'physicalContainer';
    existingContainer: Container;
    message: string;
  } | null> {
    const allContainers = await this.getAllContainers();
    const normCode = params.code ? normalizeContainerCode(params.code) : '';
    const normPhysical = params.physicalContainer
      ? normalizePhysicalContainer(params.physicalContainer)
      : '';
    const sha = params.sourceSha256 ? params.sourceSha256.trim().toLowerCase() : '';

    for (const c of allContainers) {
      if (params.excludeContainerId && c.id === params.excludeContainerId) continue;
      const archivedTag = c.archived ? ' (archivado)' : '';

      if (sha && c.sourceSha256 && c.sourceSha256.trim().toLowerCase() === sha) {
        return {
          field: 'sourceSha256',
          existingContainer: c,
          message: `Este archivo Excel ya fue importado anteriormente en el contenedor "${c.code}"${archivedTag} (mismo SHA-256).`,
        };
      }

      if (normCode && normalizeContainerCode(c.code) === normCode) {
        return {
          field: 'code',
          existingContainer: c,
          message: `Ya existe un contenedor con el código "${c.code}"${archivedTag}.`,
        };
      }

      if (
        normPhysical &&
        c.physicalContainer &&
        normalizePhysicalContainer(c.physicalContainer) === normPhysical
      ) {
        return {
          field: 'physicalContainer',
          existingContainer: c,
          message: `El contenedor físico "${c.physicalContainer}" ya está registrado en "${c.code}"${archivedTag}.`,
        };
      }
    }

    return null;
  }

  async saveContainer(container: Container): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('containers', 'readwrite');
      const store = tx.objectStore('containers');
      const req = store.put(container);

      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async createNewContainer(
    container: Container,
    referenceItems: ReferenceItem[]
  ): Promise<void> {
    const conflict = await this.findContainerImportConflict({
      code: container.code,
      physicalContainer: container.physicalContainer,
      sourceSha256: container.sourceSha256,
      excludeContainerId: container.id,
    });
    if (conflict) {
      throw new Error(conflict.message);
    }

    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['containers', 'references'], 'readwrite');
      const cStore = tx.objectStore('containers');
      const rStore = tx.objectStore('references');

      cStore.put(container);
      referenceItems.forEach((r) => rStore.put(r));

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async archiveContainer(containerId: string): Promise<Container> {
    const existing = await this.getContainer(containerId);
    if (!existing) {
      throw new Error('Contenedor no encontrado.');
    }
    const updated: Container = {
      ...existing,
      archived: true,
      archivedAt: new Date().toISOString(),
    };
    await this.saveContainer(updated);
    return updated;
  }

  async restoreContainer(containerId: string): Promise<Container> {
    const existing = await this.getContainer(containerId);
    if (!existing) {
      throw new Error('Contenedor no encontrado.');
    }
    const updated: Container = {
      ...existing,
      archived: false,
      archivedAt: null,
    };
    await this.saveContainer(updated);
    return updated;
  }

  async preloadInitialContainers(specs: InitialContainerSpec[]): Promise<{
    created: Array<{ code: string; references: number; packages: number; units: number }>;
    skippedExisting: string[];
    warnings: string[];
  }> {
    const run = async () => {
      const warnings: string[] = [];
      const validatedSpecs: Array<{
        spec: InitialContainerSpec;
        normalizedItems: Array<{
          reference: string;
          expectedPackages: number;
          unitsPerPackage?: number;
          expectedUnits: number;
          description: string;
        }>;
      }> = [];

      for (const spec of specs) {
        const seenRefs = new Set<string>();
        let duplicateRef = '';
        let invalidRowMsg = '';
        let actualPackages = 0;
        let actualUnits = 0;

        const normalizedItems: Array<{
          reference: string;
          expectedPackages: number;
          unitsPerPackage?: number;
          expectedUnits: number;
          description: string;
        }> = [];

        for (const item of spec.items) {
          const normRef = normalizeReference(item.reference);
          if (!normRef) {
            invalidRowMsg = 'referencia vacía';
            break;
          }
          if (seenRefs.has(normRef)) {
            duplicateRef = normRef;
            break;
          }
          if (
            !Number.isInteger(item.expectedPackages) ||
            item.expectedPackages <= 0
          ) {
            invalidRowMsg = `bultos inválidos en ${normRef}`;
            break;
          }
          if (
            typeof item.expectedUnits !== 'number' ||
            !Number.isFinite(item.expectedUnits) ||
            item.expectedUnits < 0
          ) {
            invalidRowMsg = `unidades totales inválidas en ${normRef}`;
            break;
          }
          if (
            item.unitsPerPackage !== undefined &&
            (!Number.isFinite(item.unitsPerPackage) || item.unitsPerPackage <= 0)
          ) {
            invalidRowMsg = `unidades por caja inválidas en ${normRef}`;
            break;
          }

          seenRefs.add(normRef);
          actualPackages += item.expectedPackages;
          actualUnits += item.expectedUnits;

          const normalizedItem: {
            reference: string;
            expectedPackages: number;
            unitsPerPackage?: number;
            expectedUnits: number;
            description: string;
          } = {
            reference: normRef,
            expectedPackages: item.expectedPackages,
            expectedUnits: item.expectedUnits,
            description: item.description,
          };

          if (item.unitsPerPackage !== undefined) {
            normalizedItem.unitsPerPackage = item.unitsPerPackage;
          }

          normalizedItems.push(normalizedItem);
        }

        if (duplicateRef) {
          warnings.push(
            `No se precargó "${spec.code}" (${spec.documentNumber}): referencia duplicada (${duplicateRef}).`
          );
          continue;
        }

        if (invalidRowMsg) {
          warnings.push(
            `No se precargó "${spec.code}" (${spec.documentNumber}): dato inválido (${invalidRowMsg}).`
          );
          continue;
        }

        const actualRefs = normalizedItems.length;
        const { references: expRefs, packages: expPkgs, units: expUnits } = spec.expectedTotals;

        if (
          actualRefs !== expRefs ||
          actualPackages !== expPkgs ||
          actualUnits !== expUnits
        ) {
          warnings.push(
            `No se precargó "${spec.code}" (${spec.documentNumber}) porque los totales no coinciden: esperado ${expRefs} referencias / ${expPkgs} bultos / ${expUnits} unidades; cargado ${actualRefs} referencias / ${actualPackages} bultos / ${actualUnits} unidades.`
          );
          continue;
        }

        validatedSpecs.push({ spec, normalizedItems });
      }

      if (validatedSpecs.length === 0) {
        return { created: [], skippedExisting: [], warnings };
      }

      const db = await this.getDB();

      return new Promise<{
        created: Array<{ code: string; references: number; packages: number; units: number }>;
        skippedExisting: string[];
        warnings: string[];
      }>((resolve, reject) => {
        const tx = db.transaction(['containers', 'references'], 'readwrite');
        const cStore = tx.objectStore('containers');
        const rStore = tx.objectStore('references');

        const created: Array<{
          code: string;
          references: number;
          packages: number;
          units: number;
        }> = [];
        const skippedExisting: string[] = [];

        const getAllReq = cStore.getAll();

        getAllReq.onsuccess = () => {
          const allContainers = (getAllReq.result as Container[]) || [];
          const now = new Date().toISOString();

          // Correct swapped names on already-preloaded containers in IndexedDB without touching counts or history
          const oldCont4AsCont4 = allContainers.find(
            (c) =>
              (c.id === 'initial_cont4_UDC260925-2' ||
                (c.documentNumber && normalizeContainerCode(c.documentNumber) === 'UDC260925-2')) &&
              normalizeContainerCode(c.code) === 'CONTENEDOR-4'
          );
          const oldCont5AsCont5 = allContainers.find(
            (c) =>
              (c.id === 'initial_cont5_UDC260939' ||
                (c.documentNumber && normalizeContainerCode(c.documentNumber) === 'UDC260939')) &&
              normalizeContainerCode(c.code) === 'CONTENEDOR-5'
          );

          const swapIds = new Set(
            [oldCont4AsCont4?.id, oldCont5AsCont5?.id].filter((id): id is string => Boolean(id))
          );

          if (oldCont4AsCont4) {
            const hasConflictFor5 = allContainers.some(
              (c) => !swapIds.has(c.id) && normalizeContainerCode(c.code) === 'CONTENEDOR-5'
            );
            if (!hasConflictFor5) {
              oldCont4AsCont4.code = 'CONTENEDOR 5';
              cStore.put(oldCont4AsCont4);
            }
          }

          if (oldCont5AsCont5) {
            const hasConflictFor4 = allContainers.some(
              (c) => !swapIds.has(c.id) && normalizeContainerCode(c.code) === 'CONTENEDOR-4'
            );
            if (!hasConflictFor4) {
              oldCont5AsCont5.code = 'CONTENEDOR 4';
              cStore.put(oldCont5AsCont5);
            }
          }

          for (const { spec, normalizedItems } of validatedSpecs) {
            const specCodeNorm = normalizeContainerCode(spec.code);
            const specDocNorm = spec.documentNumber
              ? normalizeContainerCode(spec.documentNumber)
              : '';
            const specPhysNorm = spec.physicalContainer
              ? normalizePhysicalContainer(spec.physicalContainer)
              : '';

            const existingMatch = allContainers.find((c) => {
              if (c.id === spec.id) return true;
              const cCodeNorm = normalizeContainerCode(c.code);
              const cDocNorm = c.documentNumber
                ? normalizeContainerCode(c.documentNumber)
                : '';
              const cPhysNorm = c.physicalContainer
                ? normalizePhysicalContainer(c.physicalContainer)
                : '';

              if (cCodeNorm && cCodeNorm === specCodeNorm) return true;
              if (specDocNorm && cDocNorm && cDocNorm === specDocNorm) return true;
              if (specDocNorm && cCodeNorm && cCodeNorm === specDocNorm) return true;
              if (specCodeNorm && cDocNorm && cDocNorm === specCodeNorm) return true;
              if (specPhysNorm && cPhysNorm && cPhysNorm === specPhysNorm) return true;
              if (specPhysNorm && cCodeNorm && normalizePhysicalContainer(c.code) === specPhysNorm) {
                return true;
              }
              return false;
            });

            if (existingMatch) {
              skippedExisting.push(spec.code);
              continue;
            }

            const newContainer: Container = {
              id: spec.id,
              code: spec.code,
              line: spec.line,
              documentNumber: spec.documentNumber,
              physicalContainer: spec.physicalContainer,
              createdAt: now,
              startedAt: null,
              completedAt: null,
              status: 'SIN_INICIAR',
              archived: false,
              archivedAt: null,
            };

            cStore.put(newContainer);

            normalizedItems.forEach((item, index) => {
              const refItem: ReferenceItem = {
                id: `ref_${spec.id}_${index}_${item.reference}`,
                containerId: spec.id,
                reference: item.reference,
                expectedPackages: item.expectedPackages,
                registeredPackages: 0,
                status: 'PENDIENTE',
                lastUpdated: now,
                expectedUnits: item.expectedUnits,
                expectedPieces: item.expectedUnits,
                description: item.description,
              };

              if (item.unitsPerPackage !== undefined) {
                refItem.unitsPerPackage = item.unitsPerPackage;
                refItem.piecesPerPackage = item.unitsPerPackage;
              }

              rStore.put(refItem);
            });

            allContainers.push(newContainer);
            created.push({
              code: spec.code,
              references: spec.expectedTotals.references,
              packages: spec.expectedTotals.packages,
              units: spec.expectedTotals.units,
            });
          }
        };

        getAllReq.onerror = () => {
          reject(getAllReq.error);
        };

        tx.oncomplete = () => {
          resolve({ created, skippedExisting, warnings });
        };

        tx.onerror = () => {
          reject(tx.error);
        };
      });
    };

    const next = this.preloadMutex.then(run, run);
    this.preloadMutex = next.catch(() => undefined);
    return next;
  }

  // --- REFERENCES ---

  async getReferencesByContainer(containerId: string): Promise<ReferenceItem[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('references', 'readonly');
      const index = tx.objectStore('references').index('containerId');
      const request = index.getAll(IDBKeyRange.only(containerId));

      request.onsuccess = () => {
        const list = (request.result as ReferenceItem[]) || [];
        list.sort((a, b) => a.reference.localeCompare(b.reference, undefined, { numeric: true }));
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async saveReferences(items: ReferenceItem[]): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('references', 'readwrite');
      const store = tx.objectStore('references');

      items.forEach((item) => store.put(item));

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async saveReference(item: ReferenceItem): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('references', 'readwrite');
      const store = tx.objectStore('references');
      const req = store.put(item);

      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  // Add a newly arrived reference that was not in the manifest with its packages
  async addNewReferenceToContainer(
    containerId: string,
    rawReference: string,
    expectedPackages: number,
    initialRegisteredPackages: number = 0,
    notes?: string
  ): Promise<{ referenceItem: ReferenceItem; movement?: Movement }> {
    const reference = normalizeReference(rawReference);
    if (!reference) {
      throw new Error('El código de referencia no puede estar vacío.');
    }
    if (expectedPackages < 0 || initialRegisteredPackages < 0) {
      throw new Error('La cantidad de bultos no puede ser negativa.');
    }

    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['references', 'movements', 'containers'], 'readwrite');
      const refStore = tx.objectStore('references');
      const movStore = tx.objectStore('movements');
      const containerStore = tx.objectStore('containers');

      const index = refStore.index('containerId');
      const req = index.getAll(IDBKeyRange.only(containerId));

      req.onsuccess = () => {
        const existingRefs: ReferenceItem[] = req.result || [];
        const existing = existingRefs.find(
          (r) => normalizeReference(r.reference) === reference
        );

        if (existing) {
          reject(
            new Error(
              `La referencia "${reference}" ya existe en este contenedor (${existing.registeredPackages}/${existing.expectedPackages} bultos).`
            )
          );
          return;
        }

        const now = new Date().toISOString();
        const refId =
          'ref_' + containerId + '_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
        const status = calculateReferenceStatus(expectedPackages, initialRegisteredPackages);

        const newRefItem: ReferenceItem = {
          id: refId,
          containerId,
          reference,
          expectedPackages,
          registeredPackages: initialRegisteredPackages,
          status,
          lastUpdated: now,
        };

        refStore.put(newRefItem);

        let movement: Movement | undefined;
        if (initialRegisteredPackages > 0) {
          movement = {
            id: 'mov_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
            containerId,
            reference,
            isUnidentified: false,
            quantity: initialRegisteredPackages,
            previousCount: 0,
            newCount: initialRegisteredPackages,
            operationType: 'MANUAL_ADD_REF',
            timestamp: now,
            details: `Referencia agregada manualmente: ${initialRegisteredPackages} bulto(s) registrado(s) de ${expectedPackages} esperados${
              notes ? ` (${notes})` : ''
            }`,
          };
          movStore.put(movement);
        }

        // Update container status if initial packages registered
        const cReq = containerStore.get(containerId);
        cReq.onsuccess = () => {
          const container: Container = cReq.result;
          if (container) {
            if (initialRegisteredPackages > 0) {
              if (!container.startedAt) container.startedAt = now;
              if (container.status === 'SIN_INICIAR') container.status = 'EN_PROCESO';
            }
            containerStore.put(container);
          }
        };

        tx.oncomplete = () => {
          resolve({ referenceItem: newRefItem, movement });
        };
        tx.onerror = () => reject(tx.error);
      };

      req.onerror = () => reject(req.error);
    });
  }

  // --- MOVEMENTS ---

  async getMovementsByContainer(containerId: string): Promise<Movement[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('movements', 'readonly');
      const index = tx.objectStore('movements').index('containerId');
      const request = index.getAll(IDBKeyRange.only(containerId));

      request.onsuccess = () => {
        const list = (request.result as Movement[]) || [];
        list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async recordMovement(movement: Movement): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('movements', 'readwrite');
      const store = tx.objectStore('movements');
      const req = store.put(movement);

      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  // --- UNIDENTIFIED ITEMS ---

  async getUnidentifiedByContainer(containerId: string): Promise<UnidentifiedItem[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('unidentified', 'readonly');
      const index = tx.objectStore('unidentified').index('containerId');
      const request = index.getAll(IDBKeyRange.only(containerId));

      request.onsuccess = () => {
        const list = (request.result as UnidentifiedItem[]) || [];
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async saveUnidentifiedItem(item: UnidentifiedItem): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('unidentified', 'readwrite');
      const store = tx.objectStore('unidentified');
      const req = store.put(item);

      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  // --- ATOMIC PACKAGES REGISTRATION ---

  async registerPackages(
    containerId: string,
    referenceId: string,
    delta: number,
    operationType: 'ADD' | 'REMOVE' = 'ADD'
  ): Promise<{ updatedItem: ReferenceItem; movement: Movement }> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['references', 'movements', 'containers'], 'readwrite');
      const refStore = tx.objectStore('references');
      const movStore = tx.objectStore('movements');
      const containerStore = tx.objectStore('containers');

      const refReq = refStore.get(referenceId);

      refReq.onsuccess = () => {
        const item: ReferenceItem = refReq.result;
        if (!item) {
          reject(new Error('Referencia no encontrada'));
          return;
        }

        const prevCount = item.registeredPackages;
        const newCount = Math.max(0, prevCount + delta);

        item.registeredPackages = newCount;
        item.status = calculateReferenceStatus(item.expectedPackages, newCount);
        item.lastUpdated = new Date().toISOString();

        refStore.put(item);

        const movement: Movement = {
          id: 'mov_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
          containerId,
          reference: item.reference,
          isUnidentified: false,
          quantity: delta,
          previousCount: prevCount,
          newCount: newCount,
          operationType: operationType,
          timestamp: new Date().toISOString(),
          details: `${delta > 0 ? '+' : ''}${delta} bulto(s) (Pasa de ${prevCount} a ${newCount})`,
        };
        movStore.put(movement);

        // Update container status to EN_PROCESO if not finished
        const cReq = containerStore.get(containerId);
        cReq.onsuccess = () => {
          const container: Container = cReq.result;
          if (container) {
            if (!container.startedAt) {
              container.startedAt = new Date().toISOString();
            }
            if (container.status === 'SIN_INICIAR') {
              container.status = 'EN_PROCESO';
            }
            containerStore.put(container);
          }
        };

        tx.oncomplete = () => {
          resolve({ updatedItem: item, movement });
        };
        tx.onerror = () => reject(tx.error);
      };

      refReq.onerror = () => reject(refReq.error);
    });
  }

  // --- MANUAL AUDITED CORRECTION ---

  async correctReferenceCount(
    containerId: string,
    referenceId: string,
    newCount: number,
    reason: string
  ): Promise<{ updatedItem: ReferenceItem; movement: Movement }> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['references', 'movements'], 'readwrite');
      const refStore = tx.objectStore('references');
      const movStore = tx.objectStore('movements');

      const refReq = refStore.get(referenceId);

      refReq.onsuccess = () => {
        const item: ReferenceItem = refReq.result;
        if (!item) {
          reject(new Error('Referencia no encontrada'));
          return;
        }

        const prevCount = item.registeredPackages;
        const clampedNewCount = Math.max(0, newCount);
        const delta = clampedNewCount - prevCount;

        item.registeredPackages = clampedNewCount;
        item.status = calculateReferenceStatus(item.expectedPackages, clampedNewCount);
        item.lastUpdated = new Date().toISOString();

        refStore.put(item);

        const movement: Movement = {
          id: 'mov_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
          containerId,
          reference: item.reference,
          isUnidentified: false,
          quantity: delta,
          previousCount: prevCount,
          newCount: clampedNewCount,
          operationType: 'CORRECTION',
          timestamp: new Date().toISOString(),
          details: `Corrección manual: ${prevCount} -> ${clampedNewCount}. Motivo: ${reason}`,
        };
        movStore.put(movement);

        tx.oncomplete = () => {
          resolve({ updatedItem: item, movement });
        };
        tx.onerror = () => reject(tx.error);
      };

      refReq.onerror = () => reject(refReq.error);
    });
  }

  // --- UNIDENTIFIED GOODS ---

  async registerUnidentifiedGoods(
    containerId: string,
    reference: string,
    packages: number,
    notes?: string
  ): Promise<{ item: UnidentifiedItem; movement: Movement }> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['unidentified', 'movements', 'containers'], 'readwrite');
      const unStore = tx.objectStore('unidentified');
      const movStore = tx.objectStore('movements');
      const containerStore = tx.objectStore('containers');

      const normRef = normalizeReference(reference);

      // Check if this unidentified reference already has a record in this container
      const unIndex = unStore.index('containerId');
      const req = unIndex.getAll(IDBKeyRange.only(containerId));

      req.onsuccess = () => {
        const existingList = (req.result as UnidentifiedItem[]) || [];
        const existing = existingList.find((u) => u.reference === normRef);

        let item: UnidentifiedItem;
        let prevCount = 0;
        let newCount = packages;

        if (existing) {
          prevCount = existing.registeredPackages;
          newCount = prevCount + packages;
          existing.registeredPackages = newCount;
          if (notes) existing.notes = notes;
          item = existing;
          unStore.put(item);
        } else {
          const unId = 'unid_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
          item = {
            id: unId,
            containerId,
            reference: normRef,
            registeredPackages: packages,
            createdAt: new Date().toISOString(),
            notes: notes || undefined,
          };
          unStore.put(item);
        }

        const movement: Movement = {
          id: 'mov_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
          containerId,
          reference: item.reference,
          isUnidentified: true,
          quantity: packages,
          previousCount: prevCount,
          newCount: newCount,
          operationType: 'UNIDENTIFIED_ADD',
          timestamp: new Date().toISOString(),
          details: `Mercancía no identificada: +${packages} bulto(s)${notes ? ' (' + notes + ')' : ''}`,
        };
        movStore.put(movement);

        const cReq = containerStore.get(containerId);
        cReq.onsuccess = () => {
          const container: Container = cReq.result;
          if (container) {
            if (!container.startedAt) container.startedAt = new Date().toISOString();
            if (container.status === 'SIN_INICIAR') container.status = 'EN_PROCESO';
            containerStore.put(container);
          }
        };

        tx.oncomplete = () => resolve({ item, movement });
        tx.onerror = () => reject(tx.error);
      };

      req.onerror = () => reject(req.error);
    });
  }

  // --- UNDO WITH LINKED COMPENSATING MOVEMENT (Prevents undo-redo loops and preserves full audit history) ---

  async undoLastMovement(containerId: string): Promise<{
    success: boolean;
    compensatingMovement?: Movement;
    message: string;
  }> {
    const db = await this.getDB();
    const movements = await this.getMovementsByContainer(containerId);
    if (!movements || movements.length === 0) {
      return { success: false, message: 'No hay movimientos registrados para deshacer.' };
    }

    // Collect IDs of movements that have already been compensated/undone
    const undoneIds = new Set<string>();
    for (const m of movements) {
      if ((m.operationType === 'UNDO' || m.operationType === 'COMPENSATING_UNDO') && m.undoneMovementId) {
        undoneIds.add(m.undoneMovementId);
      }
    }

    // Find the latest operational movement that has NOT yet been undone
    const targetMovement = movements.find(
      (m) =>
        m.operationType !== 'UNDO' &&
        m.operationType !== 'COMPENSATING_UNDO' &&
        !undoneIds.has(m.id)
    );

    if (!targetMovement) {
      return {
        success: false,
        message: 'Todos los movimientos operativos previos ya han sido deshechos compensatoriamente.',
      };
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(['references', 'unidentified', 'movements'], 'readwrite');
      const refStore = tx.objectStore('references');
      const unStore = tx.objectStore('unidentified');
      const movStore = tx.objectStore('movements');

      let compensatingMovement: Movement | undefined;
      let targetFound = false;
      let missingReason = '';

      if (targetMovement.isUnidentified) {
        // Compensate unidentified item
        const unIndex = unStore.index('containerId');
        const req = unIndex.openCursor(IDBKeyRange.only(containerId));

        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            const item = cursor.value as UnidentifiedItem;
            if (item.reference === targetMovement.reference) {
              targetFound = true;
              const currentCount = item.registeredPackages;
              const delta = targetMovement.quantity;
              const targetCount = Math.max(0, currentCount - delta);
              const compQty = targetCount - currentCount;

              if (targetCount === 0) {
                cursor.delete();
              } else {
                item.registeredPackages = targetCount;
                cursor.update(item);
              }

              compensatingMovement = {
                id: 'mov_undo_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
                containerId,
                reference: targetMovement.reference,
                isUnidentified: true,
                quantity: compQty,
                previousCount: currentCount,
                newCount: targetCount,
                operationType: 'COMPENSATING_UNDO',
                timestamp: new Date().toISOString(),
                undoneMovementId: targetMovement.id,
                details: `Deshacer compensatorio: Revierte movimiento [${targetMovement.id}] de ${
                  targetMovement.quantity > 0 ? '+' : ''
                }${targetMovement.quantity} bulto(s). Conteo de ${currentCount} restablecido a ${targetCount}.`,
              };
              movStore.put(compensatingMovement);
            } else {
              cursor.continue();
            }
          } else if (!targetFound) {
            missingReason = `No se puede deshacer: el registro de mercancía no identificada "${targetMovement.reference}" ya no existe.`;
          }
        };
      } else {
        // Compensate standard reference
        const refIndex = refStore.index('container_ref');
        const req = refIndex.get([containerId, targetMovement.reference]);

        req.onsuccess = () => {
          const item = req.result as ReferenceItem | undefined;
          if (item) {
            targetFound = true;
            const currentCount = item.registeredPackages;
            const delta = targetMovement.quantity;
            const targetCount = Math.max(0, currentCount - delta);
            const compQty = targetCount - currentCount;

            item.registeredPackages = targetCount;
            item.status = calculateReferenceStatus(item.expectedPackages, targetCount);
            item.lastUpdated = new Date().toISOString();
            refStore.put(item);

            compensatingMovement = {
              id: 'mov_undo_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
              containerId,
              reference: item.reference,
              isUnidentified: false,
              quantity: compQty,
              previousCount: currentCount,
              newCount: targetCount,
              operationType: 'COMPENSATING_UNDO',
              timestamp: new Date().toISOString(),
              undoneMovementId: targetMovement.id,
              details: `Deshacer compensatorio: Revierte movimiento [${targetMovement.id}] de ${
                targetMovement.quantity > 0 ? '+' : ''
              }${targetMovement.quantity} bulto(s). Conteo de ${currentCount} restablecido a ${targetCount}.`,
            };
            movStore.put(compensatingMovement);
          } else {
            missingReason = `No se puede deshacer: la referencia "${targetMovement.reference}" ya no existe en este contenedor.`;
          }
        };
      }

      tx.oncomplete = () => {
        if (!targetFound || !compensatingMovement) {
          resolve({
            success: false,
            message:
              missingReason ||
              `No se encontró el registro asociado para deshacer la referencia "${targetMovement.reference}".`,
          });
          return;
        }
        resolve({
          success: true,
          compensatingMovement,
          message: `Deshecho registrado en historial: ${targetMovement.reference} pasa de ${
            compensatingMovement.previousCount
          } a ${compensatingMovement.newCount} bultos.`,
        });
      };
      tx.onerror = () => reject(tx.error);
    });
  }

  // --- REINFORCED BACKUP & RESTORE WITH VALIDATION & STRATEGIES ---

  async exportSingleContainerBackup(containerId: string): Promise<BackupData> {
    const container = await this.getContainer(containerId);
    if (!container) {
      throw new Error('Contenedor no encontrado para generar el respaldo.');
    }
    const [references, movements, unidentified] = await Promise.all([
      this.getReferencesByContainer(containerId),
      this.getMovementsByContainer(containerId),
      this.getUnidentifiedByContainer(containerId),
    ]);

    return {
      version: '1.1',
      exportedAt: new Date().toISOString(),
      containers: [container],
      references,
      movements,
      unidentified,
    };
  }

  async exportBackup(): Promise<BackupData> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(
        ['containers', 'references', 'movements', 'unidentified'],
        'readonly'
      );

      const containersReq = tx.objectStore('containers').getAll();
      const referencesReq = tx.objectStore('references').getAll();
      const movementsReq = tx.objectStore('movements').getAll();
      const unidentifiedReq = tx.objectStore('unidentified').getAll();

      tx.oncomplete = () => {
        const backup: BackupData = {
          version: '1.1',
          exportedAt: new Date().toISOString(),
          containers: containersReq.result || [],
          references: referencesReq.result || [],
          movements: movementsReq.result || [],
          unidentified: unidentifiedReq.result || [],
        };
        resolve(backup);
      };
      tx.onerror = () => reject(tx.error);
    });
  }

  // Validates backup structure deeply
  validateBackupData(data: any): {
    isValid: boolean;
    errors: string[];
    summary?: {
      containerCount: number;
      referenceCount: number;
      movementCount: number;
      unidentifiedCount: number;
    };
  } {
    const errors: string[] = [];
    if (!data || typeof data !== 'object') {
      return { isValid: false, errors: ['El archivo no contiene un objeto JSON válido.'] };
    }

    if (!Array.isArray(data.containers)) {
      errors.push('Falta la lista obligatoria "containers".');
    } else {
      data.containers.forEach((c: any, idx: number) => {
        if (!c.id || !c.code || !c.createdAt) {
          errors.push(`Contenedor en índice ${idx} tiene campos obligatorios incompletos (id, code, createdAt).`);
        }
      });
    }

    if (!Array.isArray(data.references)) {
      errors.push('Falta la lista obligatoria "references".');
    } else {
      data.references.forEach((r: any, idx: number) => {
        if (!r.id || !r.containerId || !r.reference || typeof r.expectedPackages !== 'number') {
          errors.push(`Referencia en índice ${idx} tiene campos incompletos.`);
        }
      });
    }

    if (data.movements && !Array.isArray(data.movements)) {
      errors.push('El campo "movements" debe ser una lista.');
    }

    if (data.unidentified && !Array.isArray(data.unidentified)) {
      errors.push('El campo "unidentified" debe ser una lista.');
    }

    if (errors.length > 0) {
      return { isValid: false, errors };
    }

    return {
      isValid: true,
      errors: [],
      summary: {
        containerCount: data.containers.length,
        referenceCount: data.references.length,
        movementCount: Array.isArray(data.movements) ? data.movements.length : 0,
        unidentifiedCount: Array.isArray(data.unidentified) ? data.unidentified.length : 0,
      },
    };
  }

  // Check conflicts with existing database
  async checkBackupConflicts(backup: BackupData): Promise<{
    existingContainers: Container[];
    conflictingCodes: string[];
    newContainers: Container[];
  }> {
    const existingContainers = await this.getAllContainers();
    const existingCodes = new Set(existingContainers.map((c) => normalizeContainerCode(c.code)));

    const conflictingCodes: string[] = [];
    const newContainers: Container[] = [];

    backup.containers.forEach((c) => {
      const norm = normalizeContainerCode(c.code);
      if (existingCodes.has(norm)) {
        conflictingCodes.push(c.code);
      } else {
        newContainers.push(c);
      }
    });

    return {
      existingContainers,
      conflictingCodes,
      newContainers,
    };
  }

  // Execute restore with strategy
  async executeRestore(
    backup: BackupData,
    strategy: 'OVERWRITE' | 'SKIP_EXISTING' | 'CLEAN_REPLACE'
  ): Promise<{ restoredCount: number; skippedCount: number }> {
    const validation = this.validateBackupData(backup);
    if (!validation.isValid) {
      throw new Error('Validación fallida: ' + validation.errors.join('; '));
    }

    const db = await this.getDB();
    const existing = await this.getAllContainers();
    const existingCodes = new Set(existing.map((c) => normalizeContainerCode(c.code)));

    return new Promise((resolve, reject) => {
      const tx = db.transaction(
        ['containers', 'references', 'movements', 'unidentified'],
        'readwrite'
      );

      const cStore = tx.objectStore('containers');
      const rStore = tx.objectStore('references');
      const mStore = tx.objectStore('movements');
      const uStore = tx.objectStore('unidentified');

      if (strategy === 'CLEAN_REPLACE') {
        cStore.clear();
        rStore.clear();
        mStore.clear();
        uStore.clear();

        backup.containers.forEach((c) => cStore.put(c));
        backup.references.forEach((r) => rStore.put(r));
        if (backup.movements) backup.movements.forEach((m) => mStore.put(m));
        if (backup.unidentified) backup.unidentified.forEach((u) => uStore.put(u));

        tx.oncomplete = () => {
          resolve({ restoredCount: backup.containers.length, skippedCount: 0 });
        };
        tx.onerror = () => reject(tx.error);
        return;
      }

      // Filter containers according to strategy
      const containersToRestore: Container[] = [];
      let skippedCount = 0;

      backup.containers.forEach((c) => {
        const norm = normalizeContainerCode(c.code);
        const exists = existingCodes.has(norm);

        if (exists && strategy === 'SKIP_EXISTING') {
          skippedCount++;
        } else {
          containersToRestore.push(c);
        }
      });

      const allowedContainerIds = new Set(containersToRestore.map((c) => c.id));

      containersToRestore.forEach((c) => cStore.put(c));

      // Put references belonging to restored containers
      backup.references.forEach((r) => {
        if (allowedContainerIds.has(r.containerId)) {
          rStore.put(r);
        }
      });

      // Put movements
      if (backup.movements) {
        backup.movements.forEach((m) => {
          if (allowedContainerIds.has(m.containerId)) {
            mStore.put(m);
          }
        });
      }

      // Put unidentified
      if (backup.unidentified) {
        backup.unidentified.forEach((u) => {
          if (allowedContainerIds.has(u.containerId)) {
            uStore.put(u);
          }
        });
      }

      tx.oncomplete = () => {
        resolve({ restoredCount: containersToRestore.length, skippedCount });
      };
      tx.onerror = () => reject(tx.error);
    });
  }
}

export const dbService = new IndexedDBStorage();

// Helper functions
export function normalizeReference(raw: string): string {
  if (!raw) return '';
  return String(raw)
    .trim()
    .toUpperCase()
    // Unify all Unicode hyphens/dashes to standard hyphen '-'
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-')
    // Clean multiple consecutive internal whitespace into single space
    .replace(/\s+/g, ' ');
}

export function normalizeContainerCode(code: string): string {
  if (!code) return '';
  return String(code).trim().toUpperCase().replace(/\s+/g, '-');
}

export function normalizePhysicalContainer(code: string): string {
  if (!code) return '';
  return String(code).trim().toUpperCase().replace(/[\s\-_]/g, '');
}

export function calculateReferenceStatus(
  expected: number,
  registered: number
): ReferenceStatus {
  if (registered === 0) return 'PENDIENTE';
  if (registered < expected) return 'PARCIAL';
  if (registered === expected) return 'COMPLETO';
  return 'SOBRANTE';
}

export function computeContainerStats(
  references: ReferenceItem[],
  unidentified: UnidentifiedItem[]
): ContainerStats {
  let completeReferences = 0;
  let partialReferences = 0;
  let pendingReferences = 0;
  let overageReferences = 0;

  let expectedPackages = 0;
  let registeredPackages = 0;
  let missingPackages = 0;
  let surplusPackages = 0;
  let effectiveCountedPackages = 0;

  for (const ref of references) {
    expectedPackages += ref.expectedPackages;
    registeredPackages += ref.registeredPackages;
    effectiveCountedPackages += Math.min(ref.registeredPackages, ref.expectedPackages);

    if (ref.registeredPackages === 0) {
      pendingReferences++;
      missingPackages += ref.expectedPackages;
    } else if (ref.registeredPackages < ref.expectedPackages) {
      partialReferences++;
      missingPackages += ref.expectedPackages - ref.registeredPackages;
    } else if (ref.registeredPackages === ref.expectedPackages) {
      completeReferences++;
    } else {
      overageReferences++;
      surplusPackages += ref.registeredPackages - ref.expectedPackages;
    }
  }

  // Count unidentified registered packages into surplus
  for (const un of unidentified) {
    surplusPackages += un.registeredPackages;
  }

  // Effective progress: sum(min(counted_i, expected_i)). Surplus cannot offset deficit.
  // Never show 100% while expected packages remain uncounted.
  let progressPercentage = 0;
  if (expectedPackages > 0) {
    const rawPct = (effectiveCountedPackages / expectedPackages) * 100;
    if (missingPackages > 0) {
      progressPercentage = Math.min(99, Math.floor(rawPct));
    } else {
      progressPercentage = 100;
    }
  }

  return {
    totalReferences: references.length,
    completeReferences,
    partialReferences,
    pendingReferences,
    overageReferences,
    expectedPackages,
    registeredPackages,
    missingPackages,
    surplusPackages,
    unidentifiedCount: unidentified.length,
    progressPercentage,
  };
}

// Strict reference matching: recognize 26423, R26423, R-26423 ONLY if full code exists in manifest.
// Do NOT guess missing digits (e.g. 2614 must NOT become R-26414). Unknowns go to "Por identificar".
export function resolveReferenceMatch(
  input: string,
  references: ReferenceItem[]
): {
  matchedItem: ReferenceItem | null;
  matchType: 'EXACT' | 'PREFIX_NORMALIZED' | 'ALIAS' | 'NONE';
  warningMessage?: string;
} {
  const raw = String(input || '').trim();
  if (!raw) return { matchedItem: null, matchType: 'NONE' };

  const norm = normalizeReference(raw);

  // 1. Direct exact match by reference code, canonicalReference, originalDocumentReference, or sourceReference
  const directMatch = references.find(
    (r) =>
      r.reference === norm ||
      (r.canonicalReference && r.canonicalReference === norm) ||
      (r.originalDocumentReference && r.originalDocumentReference === norm) ||
      (r.sourceReference && r.sourceReference === norm)
  );

  if (directMatch) {
    const isAlias =
      directMatch.reference !== norm &&
      (directMatch.canonicalReference === norm ||
        directMatch.originalDocumentReference === norm ||
        directMatch.sourceReference === norm);
    return {
      matchedItem: directMatch,
      matchType: isAlias ? 'ALIAS' : 'EXACT',
      warningMessage: directMatch.warningNote,
    };
  }

  // 2. Strict prefix normalization without guessing missing digits:
  // Rule: recognize '26423', 'R26423', 'R-26423' as 'R-26423' ONLY if full reference exists in manifest.
  // Do NOT guess missing digits (e.g. '2614' must NOT become 'R-26414').

  // Case A: User typed pure digits, e.g. "26423"
  if (/^\d+$/.test(norm)) {
    const candidateR = `R-${norm}`;
    const candidateUC = `UC${norm}`;
    const matchR = references.find(
      (r) =>
        r.reference === candidateR ||
        r.canonicalReference === candidateR ||
        r.originalDocumentReference === candidateR ||
        r.sourceReference === candidateR
    );
    if (matchR) {
      return {
        matchedItem: matchR,
        matchType: 'PREFIX_NORMALIZED',
        warningMessage: matchR.warningNote,
      };
    }
    const matchUC = references.find((r) => r.reference === candidateUC);
    if (matchUC) {
      return {
        matchedItem: matchUC,
        matchType: 'PREFIX_NORMALIZED',
        warningMessage: matchUC.warningNote,
      };
    }
  }

  // Case B: User typed "R" followed by digits, e.g. "R26423"
  if (/^R\d+$/i.test(norm)) {
    const candidateR = `R-${norm.slice(1)}`;
    const matchR = references.find(
      (r) =>
        r.reference === candidateR ||
        r.canonicalReference === candidateR ||
        r.originalDocumentReference === candidateR ||
        r.sourceReference === candidateR
    );
    if (matchR) {
      return {
        matchedItem: matchR,
        matchType: 'PREFIX_NORMALIZED',
        warningMessage: matchR.warningNote,
      };
    }
  }

  // Case C: Alphanumeric equality check (e.g. missing or extra hyphen in known code)
  const normAlpha = norm.replace(/[^A-Z0-9]/g, '');
  if (normAlpha.length >= 4) {
    const candidateMatches = references.filter((r) => {
      const refAlpha = r.reference.replace(/[^A-Z0-9]/g, '');
      const canAlpha = r.canonicalReference?.replace(/[^A-Z0-9]/g, '');
      const origAlpha = r.originalDocumentReference?.replace(/[^A-Z0-9]/g, '');
      const srcAlpha = r.sourceReference?.replace(/[^A-Z0-9]/g, '');
      return (
        refAlpha === normAlpha ||
        canAlpha === normAlpha ||
        origAlpha === normAlpha ||
        srcAlpha === normAlpha
      );
    });

    if (candidateMatches.length === 1) {
      const match = candidateMatches[0];
      return {
        matchedItem: match,
        matchType: 'PREFIX_NORMALIZED',
        warningMessage: match.warningNote,
      };
    }
  }

  // Unknown reference -> goes to "Por identificar"
  return { matchedItem: null, matchType: 'NONE' };
}

