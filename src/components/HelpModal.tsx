import React from 'react';
import { HelpCircle, X } from 'lucide-react';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl my-8 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-blue-400" />
            <h2 className="text-base font-bold">GUÍA DE OPERACIÓN EN ALMACÉN</h2>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-xs text-slate-700">
          <div className="space-y-2">
            <h3 className="font-bold text-slate-900 uppercase text-xs">
              1. Importación de Contenedores desde Excel
            </h3>
            <ul className="list-disc pl-5 space-y-1">
              <li>Pulsa <b>+ NUEVO CONTENEDOR</b> y carga el archivo Excel (.xlsx, .xls o .csv) del proveedor.</li>
              <li>Completa la línea (Juguetes, Hogar, Escolar y oficina), el documento o factura y el número de contenedor físico.</li>
              <li>Verifica el mapeo de columnas: la columna de <b>Bultos / Cajas</b> nunca se confunde con unidades o piezas por caja; puedes añadir opcionalmente Descripción, Unidades por caja y Unidades totales.</li>
              <li>El sistema verifica por SHA-256, código y contenedor físico para evitar importaciones duplicadas.</li>
            </ul>
          </div>

          <div className="space-y-2 border-t pt-3">
            <h3 className="font-bold text-slate-900 uppercase text-xs">
              2. Flujo de Descarga y Registro Rápido
            </h3>
            <ul className="list-disc pl-5 space-y-1">
              <li>Escribe o busca la referencia que anuncian desde el contenedor y pulsa <b>Enter</b> o <b>+ REGISTRAR</b> (con respuesta de audio y vibración).</li>
              <li>El estado cambia automáticamente:
                <ul className="list-none pl-3 mt-1 space-y-0.5 font-semibold">
                  <li className="text-slate-600">⚪ PENDIENTE: 0 bultos recibidos.</li>
                  <li className="text-amber-700">🟡 PARCIAL: Bultos recibidos menores al esperado.</li>
                  <li className="text-emerald-700">🟢 COMPLETO: Bultos recibidos exactamente iguales al esperado.</li>
                  <li className="text-rose-700">🔴 SOBRANTE: Bultos recibidos superan el esperado (solicita confirmación).</li>
                </ul>
              </li>
            </ul>
          </div>

          <div className="space-y-2 border-t pt-3">
            <h3 className="font-bold text-slate-900 uppercase text-xs">
              3. Referencias Nuevas y Mercancía No Identificada
            </h3>
            <p>
              Si llegan referencias que no figuraban en el Excel, puedes incorporarlas al contenedor con <b>+ AGREGAR REFERENCIA</b> o registrarlas en el apartado aislado de <b>Mercancía No Identificada</b>.
            </p>
          </div>

          <div className="space-y-2 border-t pt-3">
            <h3 className="font-bold text-slate-900 uppercase text-xs">
              4. Deshacer Compensatorio, Archivo y Respaldos
            </h3>
            <ul className="list-disc pl-5 space-y-1">
              <li><b>Deshacer último:</b> Registra un movimiento compensatorio manteniendo intacto el historial completo.</li>
              <li><b>Archivar en lugar de eliminar:</b> Ningún contenedor o movimiento se borra; puedes archivar contenedores concluidos y restaurarlos cuando los necesites desde <b>Ver archivados</b>.</li>
              <li><b>Protección de datos:</b> Al finalizar un contenedor se descarga automáticamente un respaldo JSON individual y puedes descargar el informe Excel (.xlsx). Además, si pasan más de 24 horas sin respaldo con contenedores en proceso, verás un aviso en pantalla.</li>
            </ul>
          </div>
        </div>

        <div className="px-6 py-3 bg-slate-50 border-t flex items-center justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2.5 bg-slate-900 text-white font-bold text-xs rounded-xl min-h-[44px]"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
