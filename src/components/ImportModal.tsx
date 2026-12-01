import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  FileSpreadsheet,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Fingerprint,
} from 'lucide-react';
import {
  readExcelFile,
  detectColumnsAndHeaderRow,
  processImportRows,
  isPieceOrUnitColumn,
  computeFileSha256,
  ParsedWorkbook,
} from '../services/excel';
import { dbService } from '../services/db';
import { ContainerLine, GroupedImportRow, RejectedRow } from '../types';

const CONTAINER_LINES: ContainerLine[] = ['Juguetes', 'Hogar', 'Escolar y oficina'];

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmImport: (data: {
    containerCode: string;
    line: ContainerLine;
    documentNumber?: string;
    physicalContainer?: string;
    sourceSha256?: string;
    fileName: string;
    grouped: GroupedImportRow[];
    rejectedRows: RejectedRow[];
  }) => Promise<void>;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  onConfirmImport,
}) => {
  const [containerCode, setContainerCode] = useState('');
  const [line, setLine] = useState<ContainerLine>('Juguetes');
  const [documentNumber, setDocumentNumber] = useState('');
  const [physicalContainer, setPhysicalContainer] = useState('');

  const [conflictError, setConflictError] = useState<{
    field: 'sourceSha256' | 'code' | 'physicalContainer';
    message: string;
  } | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [fileSha256, setFileSha256] = useState<string>('');
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [parsedWb, setParsedWb] = useState<ParsedWorkbook | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');

  const [availableColumns, setAvailableColumns] = useState<string[]>([]);
  const [selectedRefCol, setSelectedRefCol] = useState<string>('');
  const [selectedPkgCol, setSelectedPkgCol] = useState<string>('');
  const [selectedDescCol, setSelectedDescCol] = useState<string>('');
  const [selectedUnitsPerBoxCol, setSelectedUnitsPerBoxCol] = useState<string>('');
  const [selectedTotalUnitsCol, setSelectedTotalUnitsCol] = useState<string>('');
  const [headerRowIndex, setHeaderRowIndex] = useState<number>(0);

  // Explicit confirmation state
  const [isMappingConfirmed, setIsMappingConfirmed] = useState(false);

  const [groupedRefs, setGroupedRefs] = useState<GroupedImportRow[]>([]);
  const [rejectedRows, setRejectedRows] = useState<RejectedRow[]>([]);
  const [totalExpected, setTotalExpected] = useState<number>(0);
  const [totalExpectedUnits, setTotalExpectedUnits] = useState<number>(0);

  const [showRejectedModal, setShowRejectedModal] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reset form when modal opens/closes
  useEffect(() => {
    if (!isOpen) {
      setContainerCode('');
      setLine('Juguetes');
      setDocumentNumber('');
      setPhysicalContainer('');
      setConflictError(null);
      setFile(null);
      setFileSha256('');
      setParsedWb(null);
      setSelectedSheet('');
      setAvailableColumns([]);
      setSelectedRefCol('');
      setSelectedPkgCol('');
      setSelectedDescCol('');
      setSelectedUnitsPerBoxCol('');
      setSelectedTotalUnitsCol('');
      setIsMappingConfirmed(false);
      setGroupedRefs([]);
      setRejectedRows([]);
      setTotalExpected(0);
      setTotalExpectedUnits(0);
      setErrorMessage(null);
    }
  }, [isOpen]);

  // Check duplicate SHA-256, container code, or physical container when values change
  useEffect(() => {
    if (!isOpen) return;
    const checkConflict = async () => {
      const trimmedCode = containerCode.trim();
      const trimmedPhysical = physicalContainer.trim();
      if (!trimmedCode && !trimmedPhysical && !fileSha256) {
        setConflictError(null);
        return;
      }
      try {
        const conflict = await dbService.findContainerImportConflict({
          code: trimmedCode || undefined,
          physicalContainer: trimmedPhysical || undefined,
          sourceSha256: fileSha256 || undefined,
        });
        if (conflict) {
          setConflictError({ field: conflict.field, message: conflict.message });
        } else {
          setConflictError(null);
        }
      } catch {
        setConflictError(null);
      }
    };

    const timer = setTimeout(checkConflict, 200);
    return () => clearTimeout(timer);
  }, [isOpen, containerCode, physicalContainer, fileSha256]);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setErrorMessage(null);
    setIsProcessingFile(true);
    setIsMappingConfirmed(false);

    try {
      const [sha256, parsed] = await Promise.all([
        computeFileSha256(selectedFile),
        readExcelFile(selectedFile),
      ]);

      if (!containerCode.trim()) {
        const baseName = selectedFile.name.replace(/\.[^/.]+$/, '').trim();
        setContainerCode(baseName.toUpperCase().replace(/\s+/g, '-'));
      }

      setFile(selectedFile);
      setFileSha256(sha256);
      setParsedWb(parsed);

      const defaultSheet = parsed.sheetNames[0] || '';
      setSelectedSheet(defaultSheet);

      analyzeSheet(parsed, defaultSheet);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error al procesar el archivo Excel.');
      setFile(null);
      setFileSha256('');
      setParsedWb(null);
    } finally {
      setIsProcessingFile(false);
    }
  };

  const analyzeSheet = (wb: ParsedWorkbook, sheetName: string) => {
    const rows = wb.rawSheetsData[sheetName] || [];
    if (rows.length === 0) {
      setErrorMessage(`La hoja "${sheetName}" está vacía.`);
      setAvailableColumns([]);
      setGroupedRefs([]);
      return;
    }

    const {
      headerRowIndex: hIdx,
      columns,
      suggestedRefCol,
      suggestedPkgCol,
      suggestedDescCol,
      suggestedUnitsPerBoxCol,
      suggestedTotalUnitsCol,
    } = detectColumnsAndHeaderRow(rows);

    setHeaderRowIndex(hIdx);
    setAvailableColumns(columns);
    setSelectedRefCol(suggestedRefCol);
    setSelectedPkgCol(suggestedPkgCol);
    setSelectedDescCol(suggestedDescCol);
    setSelectedUnitsPerBoxCol(suggestedUnitsPerBoxCol);
    setSelectedTotalUnitsCol(suggestedTotalUnitsCol);
    setIsMappingConfirmed(false);

    recalculateGrouped(
      rows,
      hIdx,
      suggestedRefCol,
      suggestedPkgCol,
      suggestedDescCol,
      suggestedUnitsPerBoxCol,
      suggestedTotalUnitsCol
    );
  };

  const handleSheetChange = (sheetName: string) => {
    setSelectedSheet(sheetName);
    setIsMappingConfirmed(false);
    if (parsedWb) {
      analyzeSheet(parsedWb, sheetName);
    }
  };

  const recalculateGrouped = (
    rows: any[][],
    hIdx: number,
    refCol: string,
    pkgCol: string,
    descCol: string,
    unitsPerBoxCol: string,
    totalUnitsCol: string
  ) => {
    if (!refCol || !pkgCol) {
      setGroupedRefs([]);
      setRejectedRows([]);
      setTotalExpected(0);
      setTotalExpectedUnits(0);
      return;
    }

    try {
      const result = processImportRows(rows, hIdx, refCol, pkgCol, {
        descColumnName: descCol || undefined,
        unitsPerBoxColumnName: unitsPerBoxCol || undefined,
        totalUnitsColumnName: totalUnitsCol || undefined,
      });
      setGroupedRefs(result.grouped);
      setRejectedRows(result.rejectedRows);
      setTotalExpected(result.totalExpectedPackages);
      setTotalExpectedUnits(result.totalExpectedUnits);
      setErrorMessage(null);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error calculando filas.');
      setGroupedRefs([]);
      setTotalExpected(0);
      setTotalExpectedUnits(0);
    }
  };

  const updateColumnMapping = (overrides: {
    ref?: string;
    pkg?: string;
    desc?: string;
    unitsPerBox?: string;
    totalUnits?: string;
  }) => {
    const nextRef = overrides.ref !== undefined ? overrides.ref : selectedRefCol;
    const nextPkg = overrides.pkg !== undefined ? overrides.pkg : selectedPkgCol;
    const nextDesc = overrides.desc !== undefined ? overrides.desc : selectedDescCol;
    const nextUnitsPerBox =
      overrides.unitsPerBox !== undefined ? overrides.unitsPerBox : selectedUnitsPerBoxCol;
    const nextTotalUnits =
      overrides.totalUnits !== undefined ? overrides.totalUnits : selectedTotalUnitsCol;

    if (overrides.ref !== undefined) setSelectedRefCol(nextRef);
    if (overrides.pkg !== undefined) setSelectedPkgCol(nextPkg);
    if (overrides.desc !== undefined) setSelectedDescCol(nextDesc);
    if (overrides.unitsPerBox !== undefined) setSelectedUnitsPerBoxCol(nextUnitsPerBox);
    if (overrides.totalUnits !== undefined) setSelectedTotalUnitsCol(nextTotalUnits);

    if (overrides.ref !== undefined || overrides.pkg !== undefined) {
      setIsMappingConfirmed(false);
    }

    if (parsedWb && selectedSheet) {
      recalculateGrouped(
        parsedWb.rawSheetsData[selectedSheet] || [],
        headerRowIndex,
        nextRef,
        nextPkg,
        nextDesc,
        nextUnitsPerBox,
        nextTotalUnits
      );
    }
  };

  const handleConfirm = async () => {
    if (!containerCode.trim()) {
      setErrorMessage('Por favor ingresa un código o nombre para el contenedor.');
      return;
    }

    if (conflictError) {
      setErrorMessage(conflictError.message);
      return;
    }

    const finalConflict = await dbService.findContainerImportConflict({
      code: containerCode.trim(),
      physicalContainer: physicalContainer.trim() || undefined,
      sourceSha256: fileSha256 || undefined,
    });
    if (finalConflict) {
      setConflictError({ field: finalConflict.field, message: finalConflict.message });
      setErrorMessage(finalConflict.message);
      return;
    }

    if (!selectedRefCol || !selectedPkgCol) {
      setErrorMessage('Debes seleccionar las columnas de Referencia y Bultos.');
      return;
    }

    if (!isMappingConfirmed) {
      setErrorMessage(
        'Debes confirmar expresamente que la columna seleccionada corresponde a BULTOS y no a unidades/piezas.'
      );
      return;
    }

    if (!file || groupedRefs.length === 0) {
      setErrorMessage('No hay referencias válidas para importar.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onConfirmImport({
        containerCode: containerCode.trim().toUpperCase(),
        line,
        documentNumber: documentNumber.trim().toUpperCase() || undefined,
        physicalContainer: physicalContainer.trim().toUpperCase() || undefined,
        sourceSha256: fileSha256 || undefined,
        fileName: file.name,
        grouped: groupedRefs,
        rejectedRows,
      });
      onClose();
    } catch (err: any) {
      setErrorMessage('Error guardando contenedor: ' + err?.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isSuspiciousPkgCol = isPieceOrUnitColumn(selectedPkgCol);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl my-6 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold">NUEVO CONTENEDOR</h2>
              <p className="text-xs text-slate-400">
                Importar manifiesto de bultos desde archivo Excel o CSV
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Container Code */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                <span>Código o Nombre del Contenedor</span>
                <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                placeholder="Ej. CONTENEDOR 6, UDC261015"
                value={containerCode}
                onChange={(e) => setContainerCode(e.target.value.toUpperCase())}
                className={`w-full px-3.5 py-2.5 rounded-xl border font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 text-sm uppercase transition-colors ${
                  conflictError?.field === 'code'
                    ? 'border-red-400 focus:ring-red-500 bg-red-50/30'
                    : 'border-slate-300 focus:ring-blue-600'
                }`}
              />
            </div>

            {/* Line Selector */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                <span>Línea</span>
                <span className="text-red-500">*</span>
              </label>
              <select
                value={line}
                onChange={(e) => setLine(e.target.value as ContainerLine)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {CONTAINER_LINES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            {/* Document / Supplier Invoice Number */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Nº Documento / Factura del Proveedor
              </label>
              <input
                type="text"
                placeholder="Ej. UDC261015, INV-2026-08"
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value.toUpperCase())}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 text-sm uppercase"
              />
            </div>

            {/* Physical Container Number */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Nº Contenedor Físico
              </label>
              <input
                type="text"
                placeholder="Ej. ABCU1234567"
                value={physicalContainer}
                onChange={(e) => setPhysicalContainer(e.target.value.toUpperCase())}
                className={`w-full px-3.5 py-2.5 rounded-xl border font-mono font-semibold text-slate-800 focus:outline-none focus:ring-2 text-sm uppercase transition-colors ${
                  conflictError?.field === 'physicalContainer'
                    ? 'border-red-400 focus:ring-red-500 bg-red-50/30'
                    : 'border-slate-300 focus:ring-blue-600'
                }`}
              />
            </div>
          </div>

          {/* Conflict Alert Banner (SHA-256, code, or physical container) */}
          {conflictError && (
            <div className="p-3.5 rounded-xl bg-red-50 border-2 border-red-300 flex items-start gap-2.5 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <div className="space-y-0.5">
                <p className="font-bold uppercase">Importación bloqueada por duplicado</p>
                <p>{conflictError.message}</p>
              </div>
            </div>
          )}

          {/* File Upload Box */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
              <span>Archivo de Manifiesto (.xlsx, .xls, .csv)</span>
              <span className="text-red-500">*</span>
            </label>

            <div
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-all ${
                conflictError?.field === 'sourceSha256'
                  ? 'border-red-400 bg-red-50/40'
                  : file
                  ? 'border-emerald-400 bg-emerald-50/40'
                  : 'border-slate-300 hover:border-blue-500 bg-slate-50/60 hover:bg-blue-50/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                onChange={handleFileChange}
                className="hidden"
              />

              {isProcessingFile ? (
                <p className="text-sm font-semibold text-blue-700">
                  Procesando archivo y calculando huella SHA-256...
                </p>
              ) : file ? (
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <FileSpreadsheet className="w-8 h-8 text-emerald-600 shrink-0" />
                  <div className="text-center sm:text-left">
                    <p className="font-semibold text-slate-800 text-sm truncate max-w-sm">
                      {file.name}
                    </p>
                    <p className="text-xs text-emerald-700 font-medium">
                      Archivo cargado correctamente. Clic para cambiar.
                    </p>
                    {fileSha256 && (
                      <p className="text-[10px] font-mono text-slate-500 flex items-center justify-center sm:justify-start gap-1 mt-0.5">
                        <Fingerprint className="w-3 h-3" />
                        <span>SHA-256: {fileSha256.slice(0, 16)}...</span>
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mx-auto">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-slate-700">
                    Selecciona el archivo Excel (.xlsx, .xls, .csv)
                  </p>
                  <p className="text-xs text-slate-400">
                    Procesamiento 100% local con verificación de duplicados por SHA-256
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Error Message */}
          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3 text-red-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Sheet Selector (if multiple sheets) */}
          {parsedWb && parsedWb.sheetNames.length > 1 && (
            <div className="space-y-1.5 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
              <label className="text-xs font-bold text-slate-700">
                Seleccionar Hoja del Libro Excel ({parsedWb.sheetNames.length} hojas encontradas):
              </label>
              <select
                value={selectedSheet}
                onChange={(e) => handleSheetChange(e.target.value)}
                className="w-full px-3 py-2 bg-white rounded-lg border border-slate-300 text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {parsedWb.sheetNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Column Mapping Section */}
          {availableColumns.length > 0 && (
            <div className="space-y-4 pt-3 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Mapeo de Columnas (Encabezados Originales)
                </h3>
                <span className="text-[11px] text-blue-600 font-medium">
                  Verificación requerida
                </span>
              </div>

              {/* Required Columns */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Columna de Referencia <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={selectedRefCol}
                    onChange={(e) => updateColumnMapping({ ref: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-medium text-slate-800 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none font-mono"
                  >
                    <option value="">-- Seleccionar columna --</option>
                    {availableColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Columna de Bultos / Cajas (NO piezas) <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={selectedPkgCol}
                    onChange={(e) => updateColumnMapping({ pkg: e.target.value })}
                    className={`w-full px-3 py-2.5 rounded-xl border font-medium text-slate-800 text-sm focus:ring-2 focus:outline-none font-mono ${
                      isSuspiciousPkgCol
                        ? 'border-amber-400 bg-amber-50/50 focus:ring-amber-500'
                        : 'border-slate-300 bg-white focus:ring-blue-600'
                    }`}
                  >
                    <option value="">-- Seleccionar columna de bultos --</option>
                    {availableColumns.map((col) => {
                      const isPiece = isPieceOrUnitColumn(col);
                      return (
                        <option key={col} value={col}>
                          {col} {isPiece ? '⚠️ (Posible unidad/pieza)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {/* Optional Columns */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 block">
                    Descripción (Opcional)
                  </label>
                  <select
                    value={selectedDescCol}
                    onChange={(e) => updateColumnMapping({ desc: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-800 focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="">-- No mapear --</option>
                    {availableColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 block">
                    Unidades por caja (Opcional)
                  </label>
                  <select
                    value={selectedUnitsPerBoxCol}
                    onChange={(e) => updateColumnMapping({ unitsPerBox: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-800 focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="">-- No mapear --</option>
                    {availableColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 block">
                    Unidades totales (Opcional)
                  </label>
                  <select
                    value={selectedTotalUnitsCol}
                    onChange={(e) => updateColumnMapping({ totalUnits: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-800 focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="">-- No mapear --</option>
                    {availableColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Warning if user picked pieces/unidades */}
              {isSuspiciousPkgCol && (
                <div className="p-3.5 rounded-xl bg-amber-50 border-2 border-amber-400 flex items-start gap-2.5 text-xs text-amber-900">
                  <AlertTriangle className="w-5 h-5 shrink-0 text-amber-700 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-extrabold uppercase">
                      ¡Atención! Posible confusión de piezas vs bultos
                    </p>
                    <p>
                      Has seleccionado la columna <b>&quot;{selectedPkgCol}&quot;</b>, la cual parece contener unidades o piezas. Recuerda que la aplicación controla <b>únicamente bultos físicos descargados</b> (cajas/cartons), nunca piezas individuales.
                    </p>
                  </div>
                </div>
              )}

              {/* Explicit Mapping Confirmation Checkbox */}
              {selectedRefCol && selectedPkgCol && (
                <div className="p-3.5 rounded-xl bg-slate-50 border-2 border-slate-300 space-y-2">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isMappingConfirmed}
                      onChange={(e) => setIsMappingConfirmed(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300"
                    />
                    <div className="text-xs text-slate-800">
                      <span className="font-bold">Confirmación explícita del mapeo:</span>
                      <p className="text-slate-600 mt-0.5">
                        He verificado que la columna <b>&quot;{selectedPkgCol}&quot;</b> representa la cantidad real de bultos/cajas físicas que se descargarán, y que la columna <b>&quot;{selectedRefCol}&quot;</b> corresponde a las referencias de producto.
                      </p>
                    </div>
                  </label>
                </div>
              )}

              {/* Summary of Detected Data */}
              {groupedRefs.length > 0 && (
                <div className="bg-slate-900 text-white p-4 rounded-xl space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Vista previa de totales antes de confirmar
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="bg-slate-800/80 p-3 rounded-lg border border-slate-700">
                      <p className="text-[11px] text-slate-400">Referencias</p>
                      <p className="text-lg sm:text-xl font-mono font-bold text-white">
                        {groupedRefs.length}
                      </p>
                    </div>
                    <div className="bg-slate-800/80 p-3 rounded-lg border border-slate-700">
                      <p className="text-[11px] text-slate-400">Bultos esperados</p>
                      <p className="text-lg sm:text-xl font-mono font-bold text-amber-400">
                        {totalExpected.toLocaleString('es-ES')}
                      </p>
                    </div>
                    <div className="bg-slate-800/80 p-3 rounded-lg border border-slate-700">
                      <p className="text-[11px] text-slate-400">Unidades totales</p>
                      <p className="text-lg sm:text-xl font-mono font-bold text-emerald-400">
                        {totalExpectedUnits > 0
                          ? totalExpectedUnits.toLocaleString('es-ES')
                          : 'N/D'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Rejected Rows Inline Preview with Reasons */}
              {rejectedRows.length > 0 && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-amber-900 flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      {rejectedRows.length} fila(s) rechazadas durante la lectura
                    </span>
                    {rejectedRows.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setShowRejectedModal(true)}
                        className="underline text-amber-900 font-bold hover:text-amber-700"
                      >
                        Ver todas ({rejectedRows.length})
                      </button>
                    )}
                  </div>
                  <div className="space-y-1 max-h-28 overflow-y-auto font-mono text-[11px]">
                    {rejectedRows.slice(0, 5).map((r, i) => (
                      <div key={i} className="bg-white/80 px-2.5 py-1.5 rounded border border-amber-200 flex flex-wrap justify-between gap-2">
                        <span className="text-slate-700">
                          Fila {r.rowNumber}: <b>{r.rawReference}</b> (Bultos: &quot;{String(r.rawPackages)}&quot;)
                        </span>
                        <span className="text-red-700 font-sans font-semibold">{r.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Preview table (first 10 items) */}
              {groupedRefs.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Vista previa de referencias agrupadas ({groupedRefs.length} en total):
                  </p>
                  <div className="border border-slate-200 rounded-xl overflow-hidden max-h-44 overflow-y-auto text-xs">
                    <table className="w-full text-left">
                      <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="p-2.5">Referencia</th>
                          <th className="p-2.5">Descripción</th>
                          <th className="p-2.5 text-right">Bultos</th>
                          <th className="p-2.5 text-right">Uds/Caja</th>
                          <th className="p-2.5 text-right">Unidades</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {groupedRefs.slice(0, 10).map((item, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="p-2.5 font-bold text-slate-900">
                              {item.reference}
                              {item.rowCount > 1 && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-sans font-semibold">
                                  {item.rowCount} filas
                                </span>
                              )}
                            </td>
                            <td className="p-2.5 font-sans text-slate-600 truncate max-w-[180px]">
                              {item.description || '—'}
                            </td>
                            <td className="p-2.5 text-right text-blue-700 font-bold">
                              {item.expectedPackages}
                            </td>
                            <td className="p-2.5 text-right text-slate-600">
                              {item.unitsPerPackage !== undefined ? item.unitsPerPackage : '—'}
                            </td>
                            <td className="p-2.5 text-right text-slate-700">
                              {item.expectedUnits !== undefined
                                ? item.expectedUnits.toLocaleString('es-ES')
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-sm font-semibold transition-colors min-h-[44px]"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={
              !containerCode.trim() ||
              !!conflictError ||
              !selectedRefCol ||
              !selectedPkgCol ||
              !isMappingConfirmed ||
              groupedRefs.length === 0 ||
              isSubmitting
            }
            className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md transition-all flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 min-h-[48px]"
          >
            <span>{isSubmitting ? 'Guardando...' : 'CONFIRMAR E INICIAR DESCARGA'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Rejections Details Modal */}
      {showRejectedModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60">
          <div className="bg-white rounded-2xl p-6 max-w-lg w-full space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-slate-900 text-base">
                Filas Rechazadas ({rejectedRows.length})
              </h3>
              <button
                onClick={() => setShowRejectedModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Estas filas fueron omitidas porque no contenían una referencia válida o tenían cantidades incorrectas:
            </p>
            <div className="space-y-2 text-xs font-mono">
              {rejectedRows.map((r, i) => (
                <div key={i} className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="font-bold text-red-600">
                    Fila {r.rowNumber}: {r.reason}
                  </div>
                  <div className="text-slate-600">
                    Ref: &quot;{r.rawReference}&quot; | Bultos: &quot;{String(r.rawPackages)}&quot;
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={() => setShowRejectedModal(false)}
              className="w-full py-2.5 bg-slate-900 text-white text-xs font-bold rounded-xl"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
