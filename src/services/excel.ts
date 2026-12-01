import * as XLSX from 'xlsx';
import {
  ReferenceItem,
  RejectedRow,
  GroupedImportRow,
  Container,
  Movement,
  UnidentifiedItem,
  ContainerStats,
  BackupData,
} from '../types';
import { normalizeReference } from './db';

export interface ParsedWorkbook {
  sheetNames: string[];
  workbook: XLSX.WorkBook;
  rawSheetsData: Record<string, any[][]>;
}

/**
 * Computes SHA-256 hex digest of a File using Web Crypto API (crypto.subtle).
 */
export async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('La API criptográfica del navegador (crypto.subtle) no está disponible.');
  }
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function readExcelFile(file: File): Promise<ParsedWorkbook> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const buffer = e.target?.result as ArrayBuffer;
        const workbook = XLSX.read(buffer, {
          type: 'array',
          cellDates: true,
          cellText: true,
        });

        const rawSheetsData: Record<string, any[][]> = {};
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          if (sheet) {
            const data = XLSX.utils.sheet_to_json<any[]>(sheet, {
              header: 1,
              defval: '',
              blankrows: false,
            });
            rawSheetsData[sheetName] = data;
          }
        }

        const sheetNames = [...workbook.SheetNames];
        // If workbook contains PACKING LIST sheet, prioritize it as the default sheet
        const plIdx = sheetNames.findIndex(
          (s) =>
            s.trim().toUpperCase() === 'PACKING LIST' ||
            s.trim().toUpperCase() === 'PACKINGLIST' ||
            s.trim().toUpperCase().includes('PACKING')
        );
        if (plIdx > 0) {
          const pl = sheetNames.splice(plIdx, 1)[0];
          sheetNames.unshift(pl);
        }

        resolve({
          sheetNames,
          workbook,
          rawSheetsData,
        });
      } catch (err: any) {
        reject(new Error('No se pudo leer el archivo Excel/CSV: ' + (err?.message || err)));
      }
    };

    reader.onerror = () => reject(new Error('Error al cargar el archivo'));
    reader.readAsArrayBuffer(file);
  });
}

function normalizeHeaderText(colName: string): string {
  return String(colName || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function matchesHeaderKeyword(lower: string, keywords: string[]): boolean {
  return keywords.some((kw) => lower === kw || lower.startsWith(kw + ' ') || lower.includes(kw));
}

const REF_KEYWORDS = [
  'item no',
  'item no.',
  'item #',
  'item_no',
  'item-no',
  'item number',
  'referencia',
  'referencias',
  'reference',
  'ref.',
  'ref',
  'article',
  'art no',
  'art. no',
  'artículo',
  'articulo',
  'código',
  'codigo',
  'sku',
  'part number',
  'part_number',
  'part no',
  'part no.',
  'model no',
  'model',
  'item',
];

const DESC_KEYWORDS = [
  'description of goods',
  'description',
  'descripción',
  'descripcion',
  'desc.',
  'desc',
  'product name',
  'detalle',
  'producto',
  'nombre',
  'goods',
];

const UNITS_PER_BOX_KEYWORDS = [
  'pcs/ctn',
  'pcs / ctn',
  'qty/ctn',
  'qty / ctn',
  'units/ctn',
  'units / ctn',
  'pcs per ctn',
  'qty per ctn',
  'pcs/carton',
  'units/carton',
  'pcs/box',
  'qty/box',
  'piezas/caja',
  'piezas por caja',
  'unidades/caja',
  'unidades por caja',
  'uds/caja',
  'und/caja',
  'u/caja',
  'pzs/caja',
  'pack/ctn',
  'packing',
];

const TOTAL_UNITS_KEYWORDS = [
  'total pcs',
  'total pieces',
  'total piezas',
  'total unidades',
  'total units',
  'total qty',
  'qty (pcs)',
  'qty(pcs)',
  'qty pcs',
  'quantity',
  'cant. piezas',
  'cant piezas',
  'cant unidades',
  'unidades totales',
  'piezas totales',
  'pieces',
  'piezas',
  'unidades',
  'pcs',
  'pzas',
  'qty',
];

const PKG_KEYWORDS = [
  'ctns.',
  'ctns',
  'ctn',
  'cartons',
  'carton',
  'bultos esperados',
  'cantidad bultos',
  'cant. bultos',
  'cant bultos',
  'nro bultos',
  'total ctns',
  'bultos',
  'bulto',
  'cajas',
  'caja',
  'packages',
  'package',
  'pkgs',
  'pkg',
];

const PIECE_WARNING_KEYWORDS = [
  'quantity',
  'qty',
  'piece',
  'pieces',
  'pieza',
  'piezas',
  'unidades',
  'unidad',
  'pcs',
  'pc',
  'unid',
  'uds',
  'unit',
  'units',
  'pzas',
  'pz',
  'und',
  'cant piezas',
  'cant unidades',
  'total piezas',
  'amount',
  'price',
  'unit price',
  'cbm',
  'n.w.',
  'g.w.',
  'nw',
  'gw',
  'meas',
  'measurement',
];

export function isUnitsPerBoxColumn(columnName: string): boolean {
  const lower = normalizeHeaderText(columnName);
  if (!lower) return false;
  return (
    matchesHeaderKeyword(lower, UNITS_PER_BOX_KEYWORDS) ||
    lower.includes('/ctn') ||
    lower.includes('/caja') ||
    lower.includes('per ctn') ||
    lower.includes('por caja')
  );
}

export function isTotalUnitsColumn(columnName: string): boolean {
  const lower = normalizeHeaderText(columnName);
  if (!lower || isUnitsPerBoxColumn(lower)) return false;
  if (lower.includes('price') || lower.includes('amount') || lower.includes('cbm')) return false;
  return matchesHeaderKeyword(lower, TOTAL_UNITS_KEYWORDS);
}

export function isPieceOrUnitColumn(columnName: string): boolean {
  if (!columnName) return false;
  const lower = normalizeHeaderText(columnName);
  if (isUnitsPerBoxColumn(lower)) return true;
  return matchesHeaderKeyword(lower, PIECE_WARNING_KEYWORDS);
}

// Auto-detect columns from raw sheet rows (scans up to row 35 for supplier templates)
export function detectColumnsAndHeaderRow(rows: any[][]): {
  headerRowIndex: number;
  columns: string[];
  suggestedRefCol: string;
  suggestedPkgCol: string;
  suggestedDescCol: string;
  suggestedUnitsPerBoxCol: string;
  suggestedTotalUnitsCol: string;
} {
  let bestHeaderRowIndex = 0;
  let highestScore = -1;
  let bestColumns: string[] = [];

  const maxScanRows = Math.min(35, rows.length);
  for (let r = 0; r < maxScanRows; r++) {
    const row = rows[r] || [];
    const nonEmptyCells = row
      .map((c) => String(c || '').trim())
      .filter((c) => c.length > 0 && c.length < 60);

    if (nonEmptyCells.length < 2) continue;

    let score = 0;
    let hasRef = false;
    let hasPkg = false;

    for (const cell of nonEmptyCells) {
      const lower = normalizeHeaderText(cell);

      if (matchesHeaderKeyword(lower, REF_KEYWORDS)) {
        hasRef = true;
        score += 15;
      }

      if (
        !isUnitsPerBoxColumn(lower) &&
        !isPieceOrUnitColumn(lower) &&
        matchesHeaderKeyword(lower, PKG_KEYWORDS)
      ) {
        hasPkg = true;
        score += 15;
      }

      if (matchesHeaderKeyword(lower, DESC_KEYWORDS)) {
        score += 6;
      }

      if (isUnitsPerBoxColumn(lower) || isTotalUnitsColumn(lower)) {
        score += 6;
      }

      if (cell.length <= 28) score += 1;
    }

    if (hasRef && hasPkg) score += 30;

    if (score > highestScore) {
      highestScore = score;
      bestHeaderRowIndex = r;
      bestColumns = row.map((cell, idx) => {
        const str = String(cell || '').trim();
        return str || `Columna ${idx + 1}`;
      });
    }
  }

  if (bestColumns.length === 0 && rows.length > 0) {
    bestColumns = (rows[0] || []).map((cell, idx) => {
      const str = String(cell || '').trim();
      return str || `Columna ${idx + 1}`;
    });
  }

  let suggestedRefCol = '';
  let suggestedPkgCol = '';
  let suggestedDescCol = '';
  let suggestedUnitsPerBoxCol = '';
  let suggestedTotalUnitsCol = '';

  // Pass 1: exact / priority matches
  for (const col of bestColumns) {
    const lower = normalizeHeaderText(col);

    if (!suggestedRefCol && matchesHeaderKeyword(lower, REF_KEYWORDS)) {
      suggestedRefCol = col;
      continue;
    }

    if (
      !suggestedPkgCol &&
      !isUnitsPerBoxColumn(lower) &&
      !isPieceOrUnitColumn(lower) &&
      matchesHeaderKeyword(lower, PKG_KEYWORDS)
    ) {
      suggestedPkgCol = col;
      continue;
    }

    if (!suggestedUnitsPerBoxCol && isUnitsPerBoxColumn(lower)) {
      suggestedUnitsPerBoxCol = col;
      continue;
    }

    if (!suggestedTotalUnitsCol && isTotalUnitsColumn(lower)) {
      suggestedTotalUnitsCol = col;
      continue;
    }

    if (!suggestedDescCol && matchesHeaderKeyword(lower, DESC_KEYWORDS)) {
      suggestedDescCol = col;
    }
  }

  // Fallback for Ref column only if nothing matched explicitly
  if (!suggestedRefCol && bestColumns.length > 0) {
    suggestedRefCol = bestColumns[0];
  }

  // Never auto-pick units/pieces/description as packages column
  return {
    headerRowIndex: bestHeaderRowIndex,
    columns: bestColumns,
    suggestedRefCol,
    suggestedPkgCol,
    suggestedDescCol,
    suggestedUnitsPerBoxCol,
    suggestedTotalUnitsCol,
  };
}

function parseNumericValue(raw: any): number {
  if (typeof raw === 'number') return raw;
  const str = String(raw ?? '').trim();
  if (!str) return NaN;
  // Handle formatted integers like "1,200" or "18,232"
  if (/^-?\d{1,3}(,\d{3})+$/.test(str)) {
    return Number(str.replace(/,/g, ''));
  }
  // Remove spaces and convert decimal comma to dot
  const cleaned = str.replace(/\s+/g, '').replace(',', '.');
  return Number(cleaned);
}

// Parse and aggregate references (with optional description, unitsPerBox, and totalUnits)
export function processImportRows(
  rows: any[][],
  headerRowIndex: number,
  refColumnName: string,
  pkgColumnName: string,
  optionalColumns?: {
    descColumnName?: string;
    unitsPerBoxColumnName?: string;
    totalUnitsColumnName?: string;
  }
): {
  grouped: GroupedImportRow[];
  rejectedRows: RejectedRow[];
  totalExpectedPackages: number;
  totalExpectedUnits: number;
  declaredTotalInFile?: number;
  totalMatchesDeclared?: boolean;
} {
  const headerRow = rows[headerRowIndex] || [];
  const findColIdx = (name?: string) =>
    name ? headerRow.findIndex((cell) => String(cell || '').trim() === name) : -1;

  const refIndex = findColIdx(refColumnName);
  const pkgIndex = findColIdx(pkgColumnName);
  const descIndex = findColIdx(optionalColumns?.descColumnName);
  const unitsPerBoxIndex = findColIdx(optionalColumns?.unitsPerBoxColumnName);
  const totalUnitsIndex = findColIdx(optionalColumns?.totalUnitsColumnName);

  if (refIndex === -1 || pkgIndex === -1) {
    throw new Error('No se encontraron las columnas seleccionadas en los datos del archivo.');
  }

  const map = new Map<
    string,
    {
      expectedPackages: number;
      rowCount: number;
      description?: string;
      unitsPerPackage?: number;
      expectedUnits?: number;
    }
  >();
  const rejectedRows: RejectedRow[] = [];
  let declaredTotalInFile: number | undefined = undefined;

  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const rawRef = row[refIndex];
    const rawPkg = row[pkgIndex];

    const refString = rawRef != null ? String(rawRef).trim() : '';

    // Ignore completely blank lines
    if (!refString && (rawPkg === '' || rawPkg == null)) {
      continue;
    }

    const normalizedRef = normalizeReference(refString);

    // Check if this row is the TOTAL row
    const upperRef = normalizedRef.toUpperCase();
    const isTotalRow =
      upperRef === 'TOTAL' ||
      upperRef === 'TOTALS' ||
      upperRef.startsWith('TOTAL ') ||
      upperRef.startsWith('TOTAL:') ||
      upperRef === 'GRAND TOTAL' ||
      upperRef === 'SUM' ||
      upperRef === 'TOTAL CTNS';

    if (isTotalRow) {
      const parsedTotal = parseNumericValue(rawPkg);
      if (!isNaN(parsedTotal) && parsedTotal > 0) {
        declaredTotalInFile = parsedTotal;
      }
      continue;
    }

    // Skip supplier metadata/footer rows
    const isSupplierMetaRow = [
      'NOTE:',
      'REMARK:',
      'CONTAINER NO',
      'SEAL NO',
      'PORT OF',
      'VESSEL',
      'SHIPPER',
      'CONSIGNEE',
      'BANK DETAILS',
      'PAYMENT TERM',
      'SIGNATURE',
    ].some((kw) => upperRef.includes(kw));

    if (isSupplierMetaRow && (rawPkg === '' || rawPkg == null || isNaN(Number(String(rawPkg).trim())))) {
      continue;
    }

    if (!refString) {
      rejectedRows.push({
        rowNumber: i + 1,
        rawReference: '(Vacía)',
        rawPackages: rawPkg,
        reason: 'Referencia vacía o en blanco.',
      });
      continue;
    }

    if (!normalizedRef) {
      rejectedRows.push({
        rowNumber: i + 1,
        rawReference: refString,
        rawPackages: rawPkg,
        reason: 'Referencia inválida tras normalizar.',
      });
      continue;
    }

    const pkgNumber = parseNumericValue(rawPkg);

    if (isNaN(pkgNumber)) {
      rejectedRows.push({
        rowNumber: i + 1,
        rawReference: normalizedRef,
        rawPackages: rawPkg,
        reason: 'La cantidad de bultos no es un número válido.',
      });
      continue;
    }

    if (pkgNumber <= 0) {
      rejectedRows.push({
        rowNumber: i + 1,
        rawReference: normalizedRef,
        rawPackages: rawPkg,
        reason: 'La cantidad de bultos debe ser mayor a 0 (recibido: ' + pkgNumber + ').',
      });
      continue;
    }

    if (!Number.isInteger(pkgNumber)) {
      rejectedRows.push({
        rowNumber: i + 1,
        rawReference: normalizedRef,
        rawPackages: rawPkg,
        reason: 'Los bultos deben ser enteros exactos, no decimales (recibido: ' + pkgNumber + ').',
      });
      continue;
    }

    // Optional fields
    const descVal = descIndex >= 0 ? String(row[descIndex] || '').trim() : '';
    const parsedUnitsPerBox = unitsPerBoxIndex >= 0 ? parseNumericValue(row[unitsPerBoxIndex]) : NaN;
    const unitsPerBox =
      !isNaN(parsedUnitsPerBox) && parsedUnitsPerBox > 0
        ? Math.round(parsedUnitsPerBox)
        : undefined;

    const parsedTotalUnits = totalUnitsIndex >= 0 ? parseNumericValue(row[totalUnitsIndex]) : NaN;
    let rowTotalUnits: number | undefined =
      !isNaN(parsedTotalUnits) && parsedTotalUnits > 0
        ? Math.round(parsedTotalUnits)
        : undefined;

    if (rowTotalUnits === undefined && unitsPerBox !== undefined) {
      rowTotalUnits = unitsPerBox * pkgNumber;
    }

    const existing = map.get(normalizedRef);
    if (existing) {
      existing.expectedPackages += pkgNumber;
      existing.rowCount += 1;
      if (!existing.description && descVal) existing.description = descVal;
      if (!existing.unitsPerPackage && unitsPerBox !== undefined) {
        existing.unitsPerPackage = unitsPerBox;
      }
      if (rowTotalUnits !== undefined) {
        existing.expectedUnits = (existing.expectedUnits || 0) + rowTotalUnits;
      }
    } else {
      map.set(normalizedRef, {
        expectedPackages: pkgNumber,
        rowCount: 1,
        description: descVal || undefined,
        unitsPerPackage: unitsPerBox,
        expectedUnits: rowTotalUnits,
      });
    }
  }

  const grouped: GroupedImportRow[] = [];
  let totalExpectedPackages = 0;
  let totalExpectedUnits = 0;

  map.forEach((val, ref) => {
    grouped.push({
      reference: ref,
      expectedPackages: val.expectedPackages,
      rowCount: val.rowCount,
      description: val.description,
      unitsPerPackage: val.unitsPerPackage,
      expectedUnits: val.expectedUnits,
    });
    totalExpectedPackages += val.expectedPackages;
    if (val.expectedUnits) {
      totalExpectedUnits += val.expectedUnits;
    }
  });

  grouped.sort((a, b) => a.reference.localeCompare(b.reference, undefined, { numeric: true }));

  const totalMatchesDeclared =
    declaredTotalInFile !== undefined ? totalExpectedPackages === declaredTotalInFile : undefined;

  return {
    grouped,
    rejectedRows,
    totalExpectedPackages,
    totalExpectedUnits,
    declaredTotalInFile,
    totalMatchesDeclared,
  };
}

// Convert grouped into ReferenceItem records ready to save
export function createReferenceItems(
  containerId: string,
  grouped: GroupedImportRow[]
): ReferenceItem[] {
  const now = new Date().toISOString();
  return grouped.map((item, idx) => ({
    id: `ref_${containerId}_${idx}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    containerId,
    reference: item.reference,
    expectedPackages: item.expectedPackages,
    registeredPackages: 0,
    status: 'PENDIENTE',
    lastUpdated: now,
    description: item.description,
    unitsPerPackage: item.unitsPerPackage,
    piecesPerPackage: item.unitsPerPackage,
    expectedUnits: item.expectedUnits,
    expectedPieces: item.expectedUnits,
  }));
}

// --- SINGLE-CONTAINER JSON BACKUP DOWNLOAD ---
export function downloadSingleContainerBackupJson(backup: BackupData, containerCode: string): void {
  const jsonString = JSON.stringify(backup, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const cleanCode = containerCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  const dateStr = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `Respaldo_${cleanCode}_${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// --- EXPORT COMPREHENSIVE REPORT TO EXCEL (.xlsx) ---
export function exportContainerReport(
  container: Container,
  stats: ContainerStats,
  references: ReferenceItem[],
  unidentified: UnidentifiedItem[],
  movements: Movement[]
): void {
  const wb = XLSX.utils.book_new();

  const formatDate = (iso?: string | null) => {
    if (!iso) return 'No registrado';
    return new Date(iso).toLocaleString('es-ES', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  };

  const getStatusLabel = (s: string) => {
    switch (s) {
      case 'SIN_INICIAR':
        return 'Sin Iniciar';
      case 'EN_PROCESO':
        return 'En Proceso';
      case 'FINALIZADO_CORRECTO':
        return 'DESCARGA FINALIZADA CORRECTAMENTE (100% Coincidente)';
      case 'FINALIZADO_CON_DIFERENCIAS':
        return 'DESCARGA FINALIZADA CON DIFERENCIAS';
      default:
        return s;
    }
  };

  // 1. SHEET: RESUMEN
  const summaryData = [
    ['INFORME DE CONTROL DE DESCARGA DE CONTENEDOR'],
    ['Generado el', formatDate(new Date().toISOString())],
    [],
    ['DATOS DEL CONTENEDOR'],
    ['Código / Nombre:', container.code],
    ['Línea:', container.line || 'No especificada'],
    ['Documento / Factura:', container.documentNumber || 'N/A'],
    ['Contenedor Físico:', container.physicalContainer || 'N/A'],
    ['Archivo Original:', container.fileName || 'N/A'],
    ['SHA-256 Archivo:', container.sourceSha256 || 'N/A'],
    ['Fecha de Importación:', formatDate(container.createdAt)],
    ['Fecha de Inicio:', formatDate(container.startedAt)],
    ['Fecha de Finalización:', formatDate(container.completedAt)],
    ['Estado de la Descarga:', getStatusLabel(container.status)],
    [],
    ['INDICADORES CLAVE DE BULTOS'],
    ['Bultos Esperados:', stats.expectedPackages],
    ['Bultos Registrados:', stats.registeredPackages],
    ['Bultos Faltantes:', stats.missingPackages],
    ['Bultos Sobrantes:', stats.surplusPackages],
    ['Porcentaje de Descarga:', `${stats.progressPercentage}%`],
    [],
    ['INDICADORES DE REFERENCIAS'],
    ['Total de Referencias:', stats.totalReferences],
    ['Referencias Completas:', stats.completeReferences],
    ['Referencias Parciales:', stats.partialReferences],
    ['Referencias Pendientes:', stats.pendingReferences],
    ['Referencias con Sobrante:', stats.overageReferences],
    ['Mercancía No Identificada:', stats.unidentifiedCount],
    [],
    ['NOTAS / OBSERVACIONES:', container.notes || 'Sin observaciones registradas.'],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'RESUMEN');

  // 2. SHEET: TODAS LAS REFERENCIAS
  const allRefsData = [
    [
      'REFERENCIA',
      'DESCRIPCIÓN',
      'UDS/CAJA',
      'UNIDADES TOTALES (INF.)',
      'BULTOS ESPERADOS',
      'BULTOS REGISTRADOS',
      'FALTANTES',
      'SOBRANTES',
      'ESTADO',
      'ÚLTIMA ACTUALIZACIÓN',
    ],
    ...references.map((r) => [
      r.reference,
      r.description || '',
      r.unitsPerPackage ?? r.piecesPerPackage ?? '',
      r.expectedUnits ?? r.expectedPieces ?? '',
      r.expectedPackages,
      r.registeredPackages,
      Math.max(0, r.expectedPackages - r.registeredPackages),
      Math.max(0, r.registeredPackages - r.expectedPackages),
      r.status,
      formatDate(r.lastUpdated),
    ]),
  ];
  const wsAll = XLSX.utils.aoa_to_sheet(allRefsData);
  XLSX.utils.book_append_sheet(wb, wsAll, 'TODAS LAS REFERENCIAS');

  // 3. SHEET: FALTANTES
  const missingRefs = references.filter((r) => r.registeredPackages < r.expectedPackages);
  const missingData = [
    ['REFERENCIA', 'DESCRIPCIÓN', 'BULTOS ESPERADOS', 'BULTOS REGISTRADOS', 'FALTAN', 'ESTADO'],
    ...missingRefs.map((r) => [
      r.reference,
      r.description || '',
      r.expectedPackages,
      r.registeredPackages,
      r.expectedPackages - r.registeredPackages,
      r.status,
    ]),
  ];
  const wsMissing = XLSX.utils.aoa_to_sheet(missingData);
  XLSX.utils.book_append_sheet(wb, wsMissing, 'FALTANTES');

  // 4. SHEET: SOBRANTES
  const overageRefs = references.filter((r) => r.registeredPackages > r.expectedPackages);
  if (overageRefs.length > 0) {
    const overageData = [
      ['REFERENCIA', 'DESCRIPCIÓN', 'BULTOS ESPERADOS', 'BULTOS REGISTRADOS', 'SOBRANTE', 'ESTADO'],
      ...overageRefs.map((r) => [
        r.reference,
        r.description || '',
        r.expectedPackages,
        r.registeredPackages,
        r.registeredPackages - r.expectedPackages,
        'SOBRANTE',
      ]),
    ];
    const wsOverage = XLSX.utils.aoa_to_sheet(overageData);
    XLSX.utils.book_append_sheet(wb, wsOverage, 'SOBRANTES');
  }

  // 5. SHEET: NO IDENTIFICADAS
  if (unidentified.length > 0) {
    const unData = [
      ['REFERENCIA NO IDENTIFICADA', 'BULTOS REGISTRADOS', 'FECHA REGISTRO', 'OBSERVACIONES'],
      ...unidentified.map((u) => [
        u.reference,
        u.registeredPackages,
        formatDate(u.createdAt),
        u.notes || '',
      ]),
    ];
    const wsUn = XLSX.utils.aoa_to_sheet(unData);
    XLSX.utils.book_append_sheet(wb, wsUn, 'NO IDENTIFICADAS');
  }

  // 6. SHEET: HISTORIAL DE MOVIMIENTOS
  if (movements.length > 0) {
    const movData = [
      [
        'FECHA Y HORA',
        'REFERENCIA',
        'CANTIDAD',
        'CONTEO PREVIO',
        'CONTEO RESULTANTE',
        'TIPO OPERACIÓN',
        'DETALLE',
      ],
      ...movements.map((m) => [
        formatDate(m.timestamp),
        m.reference,
        m.quantity,
        m.previousCount,
        m.newCount,
        m.operationType,
        m.details || '',
      ]),
    ];
    const wsMov = XLSX.utils.aoa_to_sheet(movData);
    XLSX.utils.book_append_sheet(wb, wsMov, 'HISTORIAL');
  }

  [wsSummary, wsAll, wsMissing].forEach((ws) => {
    ws['!cols'] = [
      { wch: 24 },
      { wch: 30 },
      { wch: 15 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 15 },
      { wch: 15 },
      { wch: 18 },
      { wch: 24 },
    ];
  });

  const fileNameClean = container.code.replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(wb, `Informe_Descarga_${fileNameClean}_${Date.now()}.xlsx`);
}

// Export as CSV
export function exportContainerCSV(
  container: Container,
  references: ReferenceItem[]
): void {
  const headers = [
    'REFERENCIA',
    'DESCRIPCION',
    'UDS_POR_CAJA',
    'UNIDADES_TOTALES',
    'BULTOS_ESPERADOS',
    'BULTOS_REGISTRADOS',
    'BULTOS_FALTANTES',
    'BULTOS_SOBRANTES',
    'ESTADO',
  ];

  const rows = references.map((r) => [
    `"${r.reference.replace(/"/g, '""')}"`,
    `"${(r.description || '').replace(/"/g, '""')}"`,
    r.unitsPerPackage ?? r.piecesPerPackage ?? '',
    r.expectedUnits ?? r.expectedPieces ?? '',
    r.expectedPackages,
    r.registeredPackages,
    Math.max(0, r.expectedPackages - r.registeredPackages),
    Math.max(0, r.registeredPackages - r.expectedPackages),
    r.status,
  ]);

  const csvContent =
    '\uFEFF' +
    [headers.join(','), ...rows.map((row) => row.join(','))].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const fileNameClean = container.code.replace(/[^a-zA-Z0-9_-]/g, '_');
  link.setAttribute('href', url);
  link.setAttribute('download', `Descarga_${fileNameClean}_${Date.now()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
