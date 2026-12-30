import React, { useState, useEffect } from 'react';
import api from '../services/api';
import Swal from 'sweetalert2';
import { formatDate, getLocalDateString } from '../utils/dateUtils';
import Calendar from 'react-calendar';
import 'react-calendar/dist/Calendar.css';
import ManualModal, { type ManualSection } from './ManualModal';
import Pagination from './Pagination';
import { useClinica } from '../context/ClinicaContext';
import { Printer, FileText, Lock, Tablet } from 'lucide-react';
import { BarChart, Bar, XAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { formatNumber, formatMoney, getLogoUrl } from '../utils/formatters';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';


// Interfaces
interface Ingreso {
    id: number;
    fecha: string;
    monto: number;
    moneda: string;
    observaciones: string;
    paciente: { nombre: string; paterno: string; materno?: string };
    proforma?: { 
        numero: number;
        historiaClinica?: Array<{ tratamiento: string; pieza?: string; cancelado: number }>;
    };
    formaPagoRel?: { forma_pago: string };
    comisionTarjeta?: { redBanco: string; monto: number }; // Updated interface
    tc?: number; // Added TC
    descuento: number; // Added Discount
    recibo?: string; // Added Recibo
    factura?: string; // Added Factura
}

interface Egreso {
    id: number;
    fecha: string;

    detalle: string;
    monto: number;
    moneda: string;
    formaPago?: { forma_pago: string };
}

interface PagoDoctor {
    id: number;
    fecha: string;
    total: number;
    moneda: string;
    doctor: { nombre: string; paterno: string; materno?: string };
    formaPago: { forma_pago: string };
    detalles?: Array<{
        historiaClinica: {
            tratamiento: string;
            paciente: { nombre: string; paterno: string; materno?: string };
        };
    }>;
}

interface PagoLaboratorio {
    id: number;
    fecha: string;
    moneda: string;
    monto: number;
    trabajoLaboratorio: {
        laboratorio: { laboratorio: string };
        precioLaboratorio: { detalle: string; precio: number };
        paciente: { nombre: string; paterno: string; materno?: string };
        total: number;
    };
    formaPago: { forma_pago: string };
}

interface PagoPedido {
    id: number;
    fecha: string;
    monto: number;
    moneda: string;
    pedido: {
        proveedor: { nombre: string; proveedor: string };
        descripcion: string;
        Observaciones: string;
    };
    forma_pago?: string;
    factura?: string;
    recibo?: string;
}

interface PagoGastoFijo {
    id: number;
    fecha: string;
    monto: number;
    moneda: string;
    gastoFijo: { gasto_fijo: string };
    formaPago: { forma_pago: string };
    observaciones?: string;
}

const HojaDiaria: React.FC = () => {
    // State
    const [selectedDate, setSelectedDate] = useState<string>(getLocalDateString());
    const [calendarValue, setCalendarValue] = useState<any>(new Date());
    const [showManual, setShowManual] = useState(false);
    const { clinicaSeleccionada, clinicaActual, recargarClinicas } = useClinica();
    const [userPermisos, setUserPermisos] = useState<string[]>([]);
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;

    const canCerrarCaja = !userPermisos.includes('cerrar-caja');
    const canCrucePagos = !userPermisos.includes('cruce-pagos');

    useEffect(() => {
        const userStr = localStorage.getItem('user');
        if (userStr) {
            try {
                const user = JSON.parse(userStr);
                setUserPermisos(Array.isArray(user.permisos) ? user.permisos : []);
            } catch (e) {}
        }
    }, []);


    const manualSections: ManualSection[] = [
        {
            title: 'Hoja Diaria',
            content: 'Resumen de movimientos financieros del día o rango de fechas seleccionado.'
        },
        {
            title: 'Pestañas',
            content: 'Navegue entre Ingresos, Egresos Diarios, Pagos a Doctores, Laboratorios y Gastos Fijos.'
        },
        {
            title: 'Búsqueda',
            content: 'Puede ver los datos de una fecha específica seleccionándola en el calendario, o buscar un rango de fechas usando el formulario de la derecha.'
        },
        {
            title: 'Impresión',
            content: 'Utilice el botón "Imprimir" para generar un reporte físico de la vista actual.'
        }];

    // Range Search State
    const [rangeStart, setRangeStart] = useState<string>(getLocalDateString());
    const [rangeEnd, setRangeEnd] = useState<string>(getLocalDateString());
    const [searchMode, setSearchMode] = useState<'single' | 'range'>('single');

    const [activeTab, setActiveTab] = useState<number>(0);
    const [loading, setLoading] = useState<boolean>(false);

    // Data States
    const [ingresos, setIngresos] = useState<Ingreso[]>([]);
    const [egresos, setEgresos] = useState<Egreso[]>([]);
    const [otrosIngresos, setOtrosIngresos] = useState<Egreso[]>([]); // Use Egreso interface as it has compatible structure
    const [pagosDoctores, setPagosDoctores] = useState<PagoDoctor[]>([]);
    const [pagosLaboratorios, setPagosLaboratorios] = useState<PagoLaboratorio[]>([]);
    const [pagosPedidos, setPagosPedidos] = useState<PagoPedido[]>([]);
    const [pagosGastosFijos, setPagosGastosFijos] = useState<PagoGastoFijo[]>([]);

    // Comparison State
    const [prevTotals, setPrevTotals] = useState<{
        ingresos: { bs: number; sus: number };
        egresos: { bs: number; sus: number };
        utilidad: { bs: number; sus: number };
    } | null>(null);

    useEffect(() => {
        setCurrentPage(1);
    }, [activeTab, selectedDate, rangeStart, rangeEnd, searchMode, clinicaSeleccionada]);



    const tabs = [
        {
            label: "Ingresos",
            icon: (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="19" x2="12" y2="5"></line>
                    <polyline points="5 12 12 5 19 12"></polyline>
                </svg>
            )
        },
        {
            label: "Otros Ingresos",
            icon: (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="19" x2="12" y2="5"></line>
                    <polyline points="5 12 12 5 19 12"></polyline>
                </svg>
            )
        },
        {
            label: "Egresos Diarios",
            icon: (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19"></line>
                    <polyline points="19 12 12 19 5 12"></polyline>
                </svg>
            )
        },
        {
            label: "Pagos a Doctores",
            icon: (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                </svg>
            )
        },
        {
            label: "Pagos a Laboratorios",
            icon: (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10 2v7.31"></path>
                    <path d="M14 2v7.31"></path>
                    <path d="M8.5 2h7"></path>
                    <path d="M14 9.3a6.5 6.5 0 1 1-4 0"></path>
                </svg>
            )
        },
        {
            label: "Pagos de Pedidos",
            icon: (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="9" cy="21" r="1"></circle>
                    <circle cx="20" cy="21" r="1"></circle>
                    <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
                </svg>
            )
        },
        {
            label: "Pagos Gastos Fijos",
            icon: (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="4" y="2" width="16" height="20" rx="2" ry="2"></rect>
                    <line x1="9" y1="22" x2="9" y2="22"></line>
                    <line x1="15" y1="22" x2="15" y2="22"></line>
                    <line x1="12" y1="18" x2="12" y2="18"></line>
                    <line x1="12" y1="14" x2="12" y2="14"></line>
                    <line x1="8" y1="10" x2="8" y2="10"></line>
                    <line x1="8" y1="6" x2="8" y2="6"></line>
                    <line x1="16" y1="10" x2="16" y2="10"></line>
                    <line x1="16" y1="6" x2="16" y2="6"></line>
                </svg>
            )
        }
    ];

    const calculateAllTotals = (
        ings: Ingreso[],
        egs: Egreso[],
        docs: PagoDoctor[],
        labs: PagoLaboratorio[],
        peds: PagoPedido[],
        gastos: PagoGastoFijo[],
        otrosIn: Egreso[]
    ) => {
        let ingresosBs = 0; let ingresosSus = 0;
        let egresosBs = 0; let egresosSus = 0;

        const ingresosBreakdown: Record<string, { bs: number, sus: number }> = {};
        const egresosBreakdown: Record<string, { bs: number, sus: number }> = {};

        const addToBreakdown = (breakdown: any, method: string, amount: number, isBs: boolean) => {
            const key = method || 'Otros';
            if (!breakdown[key]) breakdown[key] = { bs: 0, sus: 0 };
            if (isBs) breakdown[key].bs += amount;
            else breakdown[key].sus += amount;
        };

        // Incomes from Patient Payments
        ings.forEach(item => {
            const paymentMethod = item.formaPagoRel?.forma_pago || 'Otros';
            let amount = Number(item.monto) || 0;
            if (paymentMethod.toLowerCase() === 'tarjeta' && item.comisionTarjeta?.monto) {
                const discountPercent = Number(item.comisionTarjeta.monto);
                if (!isNaN(discountPercent)) amount = amount - (amount * (discountPercent / 100));
            }
            const currency = item.moneda || 'Bolivianos';
            const isBs = currency.toUpperCase().includes('BOLIVIANO') || currency.toUpperCase() === 'BS';
            if (isBs) ingresosBs += amount; else ingresosSus += amount;
            addToBreakdown(ingresosBreakdown, paymentMethod, amount, isBs);
        });

        // Other Incomes (New)
        otrosIn.forEach(item => {
            let amount = Number(item.monto) || 0;
            const currency = item.moneda || 'Bolivianos';
            const paymentMethod = item.formaPago?.forma_pago || 'Otros';
            const isBs = currency.toUpperCase().includes('BOLIVIANO') || currency.toUpperCase() === 'BS';
            if (isBs) ingresosBs += amount; else ingresosSus += amount;
            addToBreakdown(ingresosBreakdown, paymentMethod, amount, isBs);
        });

        const addEgreso = (items: any[], type: string) => {
            items.forEach(item => {
                const amount = Number(type === 'doctor' ? item.total : item.monto) || 0;
                const currency = item.moneda || 'Bolivianos';
                const isBs = currency.toUpperCase().includes('BOLIVIANO') || currency.toUpperCase() === 'BS';
                if (isBs) egresosBs += amount; else egresosSus += amount;

                let paymentMethod = 'Otros';
                if (type === 'pedido') paymentMethod = item.forma_pago || 'Otros';
                else if (item.formaPago?.forma_pago) paymentMethod = item.formaPago.forma_pago;

                addToBreakdown(egresosBreakdown, paymentMethod, amount, isBs);
            });
        };

        addEgreso(egs, 'egreso');
        addEgreso(docs, 'doctor');
        addEgreso(labs, 'laboratorio');
        addEgreso(peds, 'pedido');
        addEgreso(gastos, 'gasto');

        // Calculate Utilidad Breakdown
        const utilidadBreakdown: Record<string, { bs: number, sus: number }> = {};
        const allMethods = new Set([...Object.keys(ingresosBreakdown), ...Object.keys(egresosBreakdown)]);
        
        allMethods.forEach(method => {
            const ing = ingresosBreakdown[method] || { bs: 0, sus: 0 };
            const egr = egresosBreakdown[method] || { bs: 0, sus: 0 };
            utilidadBreakdown[method] = {
                bs: ing.bs - egr.bs,
                sus: ing.sus - egr.sus
            };
        });

        return {
            ingresos: { bs: ingresosBs, sus: ingresosSus, breakdown: ingresosBreakdown },
            egresos: { bs: egresosBs, sus: egresosSus, breakdown: egresosBreakdown },
            utilidad: { bs: ingresosBs - egresosBs, sus: ingresosSus - egresosSus, breakdown: utilidadBreakdown }
        };
    };

    const fetchPreviousData = async (modeOverride?: 'single' | 'range') => {
        try {
            const currentMode = modeOverride || searchMode;
            let prevParams: any = {};
            if (currentMode === 'single') {
                const [year, month, day] = selectedDate.split('-').map(Number);
                const d = new Date(year, month - 1, day);
                d.setDate(d.getDate() - 1);
                prevParams.fecha = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
            } else {
                if (!rangeStart || !rangeEnd) return;
                const start = new Date(rangeStart); const end = new Date(rangeEnd);
                const diffTime = Math.abs(end.getTime() - start.getTime());
                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
                const prevStart = new Date(start); prevStart.setDate(prevStart.getDate() - diffDays);
                const prevEnd = new Date(start); prevEnd.setDate(prevEnd.getDate() - 1);
                prevParams.startDate = prevStart.toISOString().split('T')[0];
                prevParams.endDate = prevEnd.toISOString().split('T')[0];
            }
            if (clinicaSeleccionada !== null) { prevParams.clinicaId = clinicaSeleccionada; }
            const [resIngresos, resEgresos, resDoctores, resLaboratorios, resPedidos, resGastosFijos, resOtrosIngresos] = await Promise.all([
                api.get('/pagos', { params: prevParams }),
                api.get('/egresos', { params: { ...prevParams, limit: 1000 } }),
                api.get('/pagos-doctores', { params: prevParams }),
                api.get('/pagos-laboratorios', { params: prevParams }),
                api.get('/pagos-pedidos', { params: prevParams }),
                api.get('/pagos-gastos-fijos', { params: prevParams }),
                api.get('/otros-ingresos', { params: { ...prevParams, limit: 1000 } })
            ]);
            const totals = calculateAllTotals(
                resIngresos.data, resEgresos.data.data || [], resDoctores.data,
                resLaboratorios.data, resPedidos.data, resGastosFijos.data, resOtrosIngresos.data.data || []
            );
            setPrevTotals(totals);
        } catch (error) { console.error("Error fetching previous data:", error); }
    };

    const fetchAllData = async (modeOverride?: 'single' | 'range') => {
        setLoading(true);
        try {
            const currentMode = modeOverride || searchMode;
            const params: any = {};
            if (currentMode === 'single') {
                params.fecha = selectedDate;
            } else {
                if (!rangeStart || !rangeEnd) {
                    Swal.fire('Atención', 'Seleccione ambas fechas para el rango', 'warning');
                    setLoading(false);
                    return;
                }
                params.startDate = rangeStart;
                params.endDate = rangeEnd;
            }

            if (clinicaSeleccionada !== null) {
                params.clinicaId = clinicaSeleccionada;
            }

            const [
                resIngresos,
                resEgresos,
                resDoctores,
                resLaboratorios,
                resPedidos,
                resGastosFijos,
                resOtrosIngresos
            ] = await Promise.all([
                api.get('/pagos', { params }),
                api.get('/egresos', { params: { ...params, limit: 1000 } }),
                api.get('/pagos-doctores', { params }),
                api.get('/pagos-laboratorios', { params }),
                api.get('/pagos-pedidos', { params }),
                api.get('/pagos-gastos-fijos', { params }),
                api.get('/otros-ingresos', { params: { ...params, limit: 1000 } })
            ]);

            const sortData = (data: any[], type: string) => {
                return [...data].sort((a, b) => {
                    // Si es rango, primero ordenar por fecha ASC
                    if (currentMode === 'range') {
                        const dateA = new Date(a.fecha || a.createdAt || 0).getTime();
                        const dateB = new Date(b.fecha || b.createdAt || 0).getTime();
                        if (dateA !== dateB) return dateA - dateB;
                    }

                    // Ordenamiento secundario (o primario si es single)
                    let valA = '';
                    let valB = '';

                    switch (type) {
                        case 'ingresos':
                            valA = `${a.paciente?.paterno || ''} ${a.paciente?.materno || ''} ${a.paciente?.nombre || ''}`.trim();
                            valB = `${b.paciente?.paterno || ''} ${b.paciente?.materno || ''} ${b.paciente?.nombre || ''}`.trim();
                            break;
                        case 'otros-ingresos':
                        case 'egresos':
                            valA = (a.detalle || '').toLowerCase();
                            valB = (b.detalle || '').toLowerCase();
                            break;
                        case 'pagos-doctores':
                            valA = `${a.personal?.paterno || ''} ${a.personal?.materno || ''} ${a.personal?.nombre || ''}`.trim();
                            valB = `${b.personal?.paterno || ''} ${b.personal?.materno || ''} ${b.personal?.nombre || ''}`.trim();
                            break;
                        case 'pagos-laboratorios':
                            valA = (a.laboratorio?.nombre || '').toLowerCase();
                            valB = (b.laboratorio?.nombre || '').toLowerCase();
                            break;
                        case 'pagos-pedidos':
                            valA = (a.proveedor?.nombre || '').toLowerCase();
                            valB = (b.proveedor?.nombre || '').toLowerCase();
                            break;
                        case 'pagos-gastos-fijos':
                            valA = (a.gastoFijo?.nombre || '').toLowerCase();
                            valB = (b.gastoFijo?.nombre || '').toLowerCase();
                            break;
                    }

                    return valA.localeCompare(valB);
                });
            };

            setIngresos(sortData(resIngresos.data, 'ingresos'));
            setEgresos(sortData(resEgresos.data.data || [], 'egresos'));
            setOtrosIngresos(sortData(resOtrosIngresos.data.data || [], 'otros-ingresos'));
            setPagosDoctores(sortData(resDoctores.data, 'pagos-doctores'));
            setPagosLaboratorios(sortData(resLaboratorios.data, 'pagos-laboratorios'));
            setPagosPedidos(sortData(resPedidos.data, 'pagos-pedidos'));
            setPagosGastosFijos(sortData(resGastosFijos.data, 'pagos-gastos-fijos'));

        } catch (error) {
            console.error("Error fetching Hoja Diaria:", error);
            Swal.fire('Error', 'No se pudieron cargar los datos.', 'error');
        } finally {
            setLoading(false);
        }
    };

    // Effect for single date change
    useEffect(() => {
        if (searchMode === 'single') {
            fetchAllData();
            fetchPreviousData('single');
        } else if (searchMode === 'range' && rangeStart && rangeEnd) {
            fetchAllData('range');
            fetchPreviousData('range');
        }
    }, [selectedDate, searchMode, clinicaSeleccionada]);

    const handleCalendarChange = (value: any) => {
        setCalendarValue(value);
        if (value instanceof Date) {
            const year = value.getFullYear();
            const month = String(value.getMonth() + 1).padStart(2, '0');
            const day = String(value.getDate()).padStart(2, '0');
            setSelectedDate(`${year}-${month}-${day}`);
            setSearchMode('single'); // Switch to single mode
        }
    };

    const handleRangeSearch = () => {
        if (!rangeStart || !rangeEnd) {
            Swal.fire('Campos requeridos', 'Por favor seleccione fecha inicio y fecha fin', 'warning');
            return;
        }
        setSearchMode('range');
        fetchAllData('range');
    };

    const handleClearRange = () => {
        setRangeStart(getLocalDateString());
        setRangeEnd(getLocalDateString());
        setSearchMode('single');
        const today = getLocalDateString();
        setSelectedDate(today);
        setCalendarValue(new Date());
    };

    const handleCerrarCaja = async () => {
        if (!clinicaSeleccionada) {
            Swal.fire('Atención', 'Seleccione una clínica para cerrar caja', 'warning');
            return;
        }
        const result = await Swal.fire({
            title: '¿Cerrar Caja?',
            text: `Se bloquearán los registros de la fecha ${formatDate(selectedDate)} hacia atrás.`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, cerrar',
            cancelButtonText: 'Cancelar'
        });

        if (result.isConfirmed) {
            try {
                await api.post(`/clinicas/${clinicaSeleccionada}/cerrar-caja`, { fecha: selectedDate });
                Swal.fire({
                    icon: 'success',
                    title: 'Éxito',
                    text: 'Caja cerrada correctamente',
                    timer: 1500,
                    showConfirmButton: false
                });
                recargarClinicas();
            } catch (error) {
                console.error('Error cerrando caja:', error);
                Swal.fire('Error', 'No se pudo cerrar la caja', 'error');
            }
        }
    };

    const handleCrucePagos = async () => {
        if (!clinicaSeleccionada) {
            Swal.fire('Atención', 'Seleccione una clínica para el cruce de pagos', 'warning');
            return;
        }

        try {
            Swal.fire({
                title: 'Realizando cruce...',
                allowOutsideClick: false,
                didOpen: () => {
                    Swal.showLoading();
                }
            });

            const res = await api.get('/pagos-tablet/cruce', { params: { clinicaId: clinicaSeleccionada, fecha: selectedDate } });
            const data = res.data;

            if (data.match_completo) {
                Swal.fire({
                    icon: 'success',
                    title: '¡Cuadre Perfecto!',
                    text: 'Los pagos registrados en la tablet coinciden exactamente con la caja en todas las formas de pago.',
                });
            } else {
                let htmlDiff = `
                    <div style="text-align: left; font-size: 13px;">
                        <h4 style="margin: 10px 0; color: #1e3a8a; border-bottom: 2px solid #3b82f6; padding-bottom: 5px; font-size: 15px;">Resumen por Forma de Pago</h4>
                        <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px;">
                            <thead>
                                <tr style="background: #f1f5f9;">
                                    <th style="padding: 8px; border: 1px solid #e2e8f0;">Forma Pago</th>
                                    <th style="padding: 8px; border: 1px solid #e2e8f0; text-align: right;">Caja (Rec.)</th>
                                    <th style="padding: 8px; border: 1px solid #e2e8f0; text-align: right;">Tablet (Pac.)</th>
                                    <th style="padding: 8px; border: 1px solid #e2e8f0; text-align: right;">Dif.</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${data.detalles.map((d: any) => `
                                    <tr style="${!d.cuadra ? 'background: #fff1f2;' : ''}">
                                        <td style="padding: 8px; border: 1px solid #e2e8f0;">${d.forma_pago}</td>
                                        <td style="padding: 8px; border: 1px solid #e2e8f0; text-align: right;">${formatNumber(Number(d.recepcion))}</td>
                                        <td style="padding: 8px; border: 1px solid #e2e8f0; text-align: right;">${formatNumber(Number(d.tablet))}</td>
                                        <td style="padding: 8px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: ${d.diferencia > 0 ? '#d33' : (d.diferencia < 0 ? '#e67e22' : '#059669')};">
                                            ${formatNumber(Number(d.diferencia))}
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>

                        <h4 style="margin: 10px 0; color: #1e3a8a; border-bottom: 2px solid #3b82f6; padding-bottom: 5px; font-size: 15px;">Listado de Pacientes (Tablet)</h4>
                        <div style="max-height: 250px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 6px; box-shadow: inset 0 2px 4px rgba(0,0,0,0.05);">
                            <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
                                <thead style="position: sticky; top: 0; background: #f8fafc; z-index: 10;">
                                    <tr>
                                        <th style="padding: 10px 8px; border-bottom: 2px solid #e2e8f0; text-align: left;">Paciente</th>
                                        <th style="padding: 10px 8px; border-bottom: 2px solid #e2e8f0; text-align: center;">F. Pago</th>
                                        <th style="padding: 10px 8px; border-bottom: 2px solid #e2e8f0; text-align: right;">Monto</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${data.lista_tablet.length === 0 ? '<tr><td colspan="3" style="padding: 20px; text-align: center; color: #94a3b8; font-style: italic;">Sin registros declarados por pacientes</td></tr>' : data.lista_tablet.map((pt: any) => `
                                        <tr style="border-bottom: 1px solid #f1f5f9; hover: background: #fdfdfd;">
                                            <td style="padding: 8px;">${pt.paciente}</td>
                                            <td style="padding: 8px; text-align: center;"><span style="background: #e0f2fe; color: #0369a1; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600;">${pt.forma_pago}</span></td>
                                            <td style="padding: 8px; text-align: right; font-weight: 700; color: #334155;">${formatNumber(Number(pt.monto))} Bs.</td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                        <p style="margin-top: 10px; font-size: 11px; color: #64748b; font-style: italic;">* Los datos de la tablet corresponden a lo que los pacientes declararon al momento de su atención.</p>
                    </div>
                `;

                Swal.fire({
                    icon: 'warning',
                    title: '<span style="color: #e11d48;">Descuadre en Pagos</span>',
                    html: htmlDiff,
                    width: window.innerWidth < 700 ? '95%' : '650px',
                    confirmButtonText: 'Entendido',
                    confirmButtonColor: '#3b82f6',
                    customClass: {
                        container: 'my-swal-container'
                    }
                });
            }
        } catch (error) {
            console.error('Error al realizar cruce:', error);
            Swal.fire('Error', 'No se pudo generar el cruce de pagos. Verifica la conexión.', 'error');
        }
    };

    // Helper function to generate filter info text
    const getFilterInfoText = (): string => {
        if (searchMode === 'single') {
            return `Fecha: ${formatDate(selectedDate)}`;
        } else {
            return `Rango: ${formatDate(rangeStart)} al ${formatDate(rangeEnd)}`;
        }
    };

    // Helper function to generate summary HTML
    const generateSummaryHTML = (summary: Summary): string => {
        const entries = Object.entries(summary);
        if (entries.length === 0) return '<p style="color: #666; font-style: italic;">No hay datos.</p>';

        const totalBs = entries.reduce((acc, [, totals]) => acc + totals.Bs, 0);
        const totalSus = entries.reduce((acc, [, totals]) => acc + totals.Sus, 0);

        return `
            <div style="background-color: #f8f9fa; border: 1px solid #ddd; border-radius: 8px; padding: 15px; margin-top: 20px;">
                <h3 style="font-size: 14px; font-weight: bold; color: #2c3e50; margin: 0 0 15px 0; border-bottom: 1px solid #ddd; padding-bottom: 8px;">Resumen por Forma de Pago</h3>
                ${entries.map(([method, totals]) => `
                    <div style="background-color: white; padding: 10px; margin-bottom: 8px; border-radius: 4px; border: 1px solid #e0e0e0;">
                        <div style="font-weight: bold; color: #333; margin-bottom: 5px;">${method}</div>
                        <div style="display: flex; justify-content: space-between; font-size: 11px;">
                            <span>Bs: <strong style="color: #2563eb;">${formatNumber(totals.Bs)}</strong></span>
                            <span>$us: <strong style="color: #16a34a;">${formatNumber(totals.Sus)}</strong></span>
                        </div>
                    </div>
                `).join('')}
                <div style="margin-top: 12px; padding-top: 12px; border-top: 2px solid #333; font-weight: bold;">
                    <div style="display: flex; justify-content: space-between; font-size: 12px;">
                        <span>Total Bs: ${formatNumber(totalBs)}</span>
                        <span>Total $us: ${formatNumber(totalSus)}</span>
                    </div>
                </div>
            </div>
        `;
    };


    const getActiveLogoUrl = (): string | null => {
        if (clinicaActual?.logo) {
            const url = getLogoUrl(clinicaActual.logo);
            if (url) return url;
        }
        return null;
    };

    const getLogoBase64ForPDF = async (): Promise<{ base64: string, format: 'PNG' | 'JPEG' } | null> => {
        const logoUrl = getActiveLogoUrl();
        if (!logoUrl) return null;

        if (logoUrl.startsWith('data:image')) {
            const format = logoUrl.includes('image/jpeg') || logoUrl.includes('image/jpg') ? 'JPEG' : 'PNG';
            return { base64: logoUrl, format };
        }

        // 1. Try fetch + FileReader
        try {
            const res = await fetch(logoUrl);
            if (res.ok) {
                const blob = await res.blob();
                const base64 = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result as string);
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                });
                const format = blob.type.includes('jpeg') || blob.type.includes('jpg') ? 'JPEG' : 'PNG';
                return { base64, format };
            }
        } catch (e) {
            // Ignore and try canvas
        }

        // 2. Try Image + Canvas
        try {
            const img = new Image();
            if (logoUrl.startsWith('http') || logoUrl.startsWith('//')) {
                img.crossOrigin = 'Anonymous';
            }
            img.src = logoUrl;
            await new Promise((resolve, reject) => {
                img.onload = resolve;
                img.onerror = reject;
            });
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.drawImage(img, 0, 0);
                const base64 = canvas.toDataURL('image/png');
                return { base64, format: 'PNG' };
            }
        } catch (e) {
            // Ignore
        }

        return null;
    };

    const getCoveredTreatmentsForPaymentLocal = (r: any) => {
        if (!r.proforma || !r.proforma.historiaClinica || r.proforma.historiaClinica.length === 0) return [];
        
        let ids: string[] = [];
        if (r.historiaClinicaId) ids.push(String(r.historiaClinicaId));
        
        if (r.tratamientosIds) {
            if (Array.isArray(r.tratamientosIds)) {
                ids = [...ids, ...r.tratamientosIds.map(String)];
            } else if (typeof r.tratamientosIds === 'string') {
                ids = [...ids, ...r.tratamientosIds.split(',')];
            }
        }

        if (ids.length > 0) {
            const uniqueIds = Array.from(new Set(ids));
            return r.proforma.historiaClinica.filter((h: any) => uniqueIds.includes(String(h.id)));
        }

        return [];
    };

    const handlePrintIngresos = () => {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (!doc) {
            document.body.removeChild(iframe);
            return;
        }

        const getCoveredTreatmentsForPaymentLocal = (r: any) => {
            if (!r.proforma || !r.proforma.historiaClinica || r.proforma.historiaClinica.length === 0) return [];
            
            let ids: string[] = [];
            if (r.historiaClinicaId) ids.push(String(r.historiaClinicaId));
            
            if (r.tratamientosIds) {
                if (Array.isArray(r.tratamientosIds)) {
                    ids = [...ids, ...r.tratamientosIds.map(String)];
                } else if (typeof r.tratamientosIds === 'string') {
                    ids = [...ids, ...r.tratamientosIds.split(',')];
                }
            }

            if (ids.length > 0) {
                // Return unique treatments matching the IDs
                const uniqueIds = Array.from(new Set(ids));
                return r.proforma.historiaClinica.filter((h: any) => uniqueIds.includes(String(h.id)));
            }

            // Fallback: If no explicit links, return empty (as we verified all current payments are linked)
            return [];
        };

        const summary = calculateSummary(ingresos, 'ingreso');
        const filterInfo = getFilterInfoText();

        const logoUrl = getActiveLogoUrl();

        const printContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Ingresos - Hoja Diaria</title>
                <style>
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    @page { size: A4 landscape; margin: 1.5cm; }
                    body { font-family: 'Inter', sans-serif; margin: 0; padding: 0; color: #1e293b; background: white; line-height: 1.5; }
                    
                    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 20px; margin-bottom: 25px; }
                    .header img { height: 50px; object-fit: contain; }
                    
                    .title-container h1 { color: #1e293b; margin: 0; font-size: 24px; font-weight: 700; text-transform: uppercase; letter-spacing: -0.025em; }
                    
                    .report-info { background: #f8fafc; padding: 12px 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #475569; }
                    .filter-badge { background: #eff6ff; color: #2563eb; padding: 4px 10px; border-radius: 9999px; font-weight: 600; font-size: 12px; }
                    
                    table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 11px; margin-bottom: 24px; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0; }
                    th { background-color: #3b82f6; color: white; padding: 12px 10px; text-align: left; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em; }
                    td { padding: 10px; border-bottom: 1px solid #e2e8f0; color: #334155; }
                    tr:last-child td { border-bottom: none; }
                    tr:nth-child(even) { background-color: #f8fafc; }
                    
                    .amount { font-weight: 700; color: #16a34a; text-align: right; }
                    
                    @media print {
                        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                        th { background-color: #3b82f6 !important; color: white !important; }
                    }
                </style>
            </head>
            <body>
                <div class="header">
                    <div class="title-container">
                        ${logoUrl ? `<img src="${logoUrl}" alt="Logo">` : ''}
                        <h1>Ingresos - Hoja Diaria</h1>
                    </div>
                </div>
                
                <div class="report-info">
                    <div>Filtro: <span class="filter-badge">${filterInfo}</span></div>
                </div>
                
                <table>
                    <thead>
                        <tr>
                            ${searchMode === 'range' ? '<th style="width: 80px;">Fecha</th>' : ''}
                            <th>Paciente</th>
                            <th style="width: 80px;">Plan de Trat.</th>
                            <th>Tratamientos</th>
                            <th style="text-align: right; width: 80px;">Desc.</th>
                            <th style="text-align: right; width: 100px;">Monto Pago</th>
                            <th style="width: 100px;">Forma Pago</th>
                            <th>Observaciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${ingresos.length === 0 ? `
                            <tr><td colspan="${searchMode === 'range' ? 8 : 7}" style="text-align: center; font-style: italic; color: #64748b;">No hay registros</td></tr>
                        ` : ingresos.map(r => `
                            <tr>
                                ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                <td style="font-weight: 600;">${[r.paciente?.nombre, r.paciente?.paterno, r.paciente?.materno].filter(Boolean).join(' ')}</td>
                                <td>${r.proforma?.numero || '<span style="color: #94a3b8; font-style: italic;">Generales</span>'}</td>
                                <td style="font-size: 9px; line-height: 1.1;">
                                    ${r.observaciones?.includes('Venta de productos') ? '<span style="color: #2563eb; font-weight: bold;">PRODUCTOS COMERCIALES</span>' :
                                        (getCoveredTreatmentsForPaymentLocal(r).length > 0
                                         ? getCoveredTreatmentsForPaymentLocal(r).map((h: any) => `<div>• ${h.tratamiento}${h.pieza ? ` (Pz. ${h.pieza})` : ''}</div>`).join('')
                                         : '-')}
                                </td>
                                <td style="text-align: right; color: #dc2626; font-weight: 600;">${Number(r.descuento) > 0 ? formatMoney(Number(r.descuento), r.moneda) : '-'}</td>
                                <td class="amount">${formatMoney(Number(r.monto), r.moneda)}${r.moneda === 'Dólares' && r.tc ? ` (TC ${formatNumber(r.tc)})` : ''}</td>
                                <td>${r.formaPagoRel?.forma_pago || 'N/A'}${r.formaPagoRel?.forma_pago?.toLowerCase() === 'tarjeta' && r.comisionTarjeta?.redBanco ? ` (${r.comisionTarjeta.redBanco})` : ''}</td>
                                <td style="font-size: 10px;">${r.observaciones || '-'}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>

                ${generateSummaryHTML(summary)}
            </body>
            </html>
        `;

        doc.open();
        doc.write(printContent);
        doc.close();

        const logo = doc.querySelector('img');
        const doPrint = () => {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } catch (e) {
                console.error('Print error:', e);
            } finally {
                setTimeout(() => {
                    if (document.body.contains(iframe)) {
                        document.body.removeChild(iframe);
                    }
                }, 2000);
            }
        };

        if (logo) {
            if (logo.complete) {
                doPrint();
            } else {
                logo.onload = doPrint;
                logo.onerror = doPrint;
            }
        } else {
            doPrint();
        }
    };

    const handlePrintEgresos = () => {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (!doc) {
            document.body.removeChild(iframe);
            return;
        }

        const summary = calculateSummary(egresos, 'egreso');
        const filterInfo = getFilterInfoText();

        const logoUrl = getActiveLogoUrl();

        const printContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Egresos Diarios - Hoja Diaria</title>
                <style>
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    @page { size: A4; margin: 1.5cm; }
                    body { font-family: 'Inter', sans-serif; margin: 0; padding: 0; color: #1e293b; background: white; line-height: 1.5; }
                    
                    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 20px; margin-bottom: 25px; }
                    .header img { height: 50px; object-fit: contain; }
                    
                    .title-container h1 { color: #1e293b; margin: 0; font-size: 24px; font-weight: 700; text-transform: uppercase; letter-spacing: -0.025em; }
                    
                    .report-info { background: #f8fafc; padding: 12px 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #475569; }
                    .filter-badge { background: #eff6ff; color: #2563eb; padding: 4px 10px; border-radius: 9999px; font-weight: 600; font-size: 12px; }
                    
                    table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 11px; margin-bottom: 24px; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0; }
                    th { background-color: #3b82f6; color: white; padding: 12px 10px; text-align: left; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em; }
                    td { padding: 10px; border-bottom: 1px solid #e2e8f0; color: #334155; }
                    tr:last-child td { border-bottom: none; }
                    tr:nth-child(even) { background-color: #f8fafc; }
                    
                    .amount { font-weight: 700; color: #dc2626; text-align: right; }
                    
                    @media print {
                        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                        th { background-color: #3b82f6 !important; color: white !important; }
                    }
                </style>
            </head>
            <body>
                <div class="header">
                    <div class="title-container">
                        ${logoUrl ? `<img src="${logoUrl}" alt="Logo">` : ''}
                        <h1>Egresos Diarios - Hoja Diaria</h1>
                    </div>
                </div>
                
                <div class="report-info">
                    <div>Filtro: <span class="filter-badge">${filterInfo}</span></div>
                </div>
                
                <table>
                    <thead>
                        <tr>
                            ${searchMode === 'range' ? '<th style="width: 100px;">Fecha</th>' : ''}
                            <th>Detalle</th>
                            <th style="text-align: right; width: 120px;">Monto</th>
                            <th style="width: 120px;">Forma Pago</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${egresos.length === 0 ? `
                            <tr><td colspan="${searchMode === 'range' ? 4 : 3}" style="text-align: center; font-style: italic; color: #64748b;">No hay registros</td></tr>
                        ` : egresos.map(r => `
                            <tr>
                                ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                <td style="font-weight: 600;">${r.detalle}</td>
                                <td class="amount">${formatMoney(Number(r.monto), r.moneda)}</td>
                                <td>${r.formaPago?.forma_pago || 'N/A'}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>

                ${generateSummaryHTML(summary)}
            </body>
            </html>
        `;

        doc.open();
        doc.write(printContent);
        doc.close();

        const logo = doc.querySelector('img');
        const doPrint = () => {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } catch (e) {
                console.error('Print error:', e);
            } finally {
                setTimeout(() => {
                    if (document.body.contains(iframe)) {
                        document.body.removeChild(iframe);
                    }
                }, 2000);
            }
        };

        if (logo) {
            if (logo.complete) {
                doPrint();
            } else {
                logo.onload = doPrint;
                logo.onerror = doPrint;
            }
        } else {
            doPrint();
        }
    };


    const handlePrintOtrosIngresos = () => {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (!doc) {
            document.body.removeChild(iframe);
            return;
        }

        const summary = calculateSummary(otrosIngresos, 'egreso');
        const filterInfo = getFilterInfoText();

        const logoUrl = getActiveLogoUrl();

        const printContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Otros Ingresos - Hoja Diaria</title>
                <style>
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    @page { size: A4; margin: 1.5cm; }
                    body { font-family: 'Inter', sans-serif; margin: 0; padding: 0; color: #1e293b; background: white; line-height: 1.5; }
                    
                    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 20px; margin-bottom: 25px; }
                    .header img { height: 50px; object-fit: contain; }
                    
                    .title-container h1 { color: #1e293b; margin: 0; font-size: 24px; font-weight: 700; text-transform: uppercase; letter-spacing: -0.025em; }
                    
                    .report-info { background: #f8fafc; padding: 12px 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #475569; }
                    .filter-badge { background: #eff6ff; color: #2563eb; padding: 4px 10px; border-radius: 9999px; font-weight: 600; font-size: 12px; }
                    
                    table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 11px; margin-bottom: 24px; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0; }
                    th { background-color: #3b82f6; color: white; padding: 12px 10px; text-align: left; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em; }
                    td { padding: 10px; border-bottom: 1px solid #e2e8f0; color: #334155; }
                    tr:last-child td { border-bottom: none; }
                    tr:nth-child(even) { background-color: #f8fafc; }
                    
                    .amount { font-weight: 700; color: #16a34a; text-align: right; }
                    
                    @media print {
                        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                        th { background-color: #3b82f6 !important; color: white !important; }
                    }
                </style>
            </head>
            <body>
                <div class="header">
                    <div class="title-container">
                        ${logoUrl ? `<img src="${logoUrl}" alt="Logo">` : ''}
                        <h1>Otros Ingresos - Hoja Diaria</h1>
                    </div>
                </div>
                
                <div class="report-info">
                    <div>Filtro: <span class="filter-badge">${filterInfo}</span></div>
                </div>
                
                <table>
                    <thead>
                        <tr>
                            ${searchMode === 'range' ? '<th style="width: 100px;">Fecha</th>' : ''}
                            <th>Detalle</th>
                            <th style="text-align: right; width: 120px;">Monto</th>
                            <th style="width: 120px;">Forma Pago</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${otrosIngresos.length === 0 ? `
                            <tr><td colspan="${searchMode === 'range' ? 4 : 3}" style="text-align: center; font-style: italic; color: #64748b;">No hay registros</td></tr>
                        ` : otrosIngresos.map(r => `
                            <tr>
                                ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                <td style="font-weight: 600;">${r.detalle}</td>
                                <td class="amount">${formatMoney(Number(r.monto), r.moneda)}</td>
                                <td>${r.formaPago?.forma_pago || 'N/A'}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>

                ${generateSummaryHTML(summary)}
            </body>
            </html>
        `;

        doc.open();
        doc.write(printContent);
        doc.close();

        const logo = doc.querySelector('img');
        const doPrint = () => {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } catch (e) {
                console.error('Print error:', e);
            } finally {
                setTimeout(() => {
                    if (document.body.contains(iframe)) {
                        document.body.removeChild(iframe);
                    }
                }, 2000);
            }
        };

        if (logo) {
            if (logo.complete) {
                doPrint();
            } else {
                logo.onload = doPrint;
                logo.onerror = doPrint;
            }
        } else {
            doPrint();
        }
    };

    const handlePrintDoctores = () => {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (!doc) {
            document.body.removeChild(iframe);
            return;
        }

        const summary = calculateSummary(pagosDoctores, 'doctor');
        const filterInfo = getFilterInfoText();

        const logoUrl = getActiveLogoUrl();

        const printContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Pagos a Doctores - Hoja Diaria</title>
                <style>
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    @page { size: A4; margin: 1.5cm; }
                    body { font-family: 'Inter', sans-serif; margin: 0; padding: 0; color: #1e293b; background: white; line-height: 1.5; }
                    
                    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 20px; margin-bottom: 25px; }
                    .header img { height: 50px; object-fit: contain; }
                    
                    .title-container h1 { color: #1e293b; margin: 0; font-size: 24px; font-weight: 700; text-transform: uppercase; letter-spacing: -0.025em; }
                    
                    .report-info { background: #f8fafc; padding: 12px 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #475569; }
                    .filter-badge { background: #eff6ff; color: #2563eb; padding: 4px 10px; border-radius: 9999px; font-weight: 600; font-size: 12px; }
                    
                    table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 11px; margin-bottom: 24px; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0; }
                    th { background-color: #3b82f6; color: white; padding: 12px 10px; text-align: left; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em; }
                    td { padding: 10px; border-bottom: 1px solid #e2e8f0; color: #334155; }
                    tr:last-child td { border-bottom: none; }
                    tr:nth-child(even) { background-color: #f8fafc; }
                    
                    .amount { font-weight: 700; color: #dc2626; text-align: right; }
                    
                    @media print {
                        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                        th { background-color: #3b82f6 !important; color: white !important; }
                    }
                </style>
            </head>
            <body>
                <div class="header">
                    <div class="title-container">
                        ${logoUrl ? `<img src="${logoUrl}" alt="Logo">` : ''}
                        <h1>Pagos a Doctores - Hoja Diaria</h1>
                    </div>
                </div>
                
                <div class="report-info">
                    <div>Filtro: <span class="filter-badge">${filterInfo}</span></div>
                </div>
                
                <table>
                    <thead>
                        <tr>
                            ${searchMode === 'range' ? '<th style="width: 100px;">Fecha</th>' : ''}
                            <th>Doctor</th>
                            <th>Pacientes / Tratamientos</th>
                            <th style="text-align: right; width: 120px;">Monto Total</th>
                            <th style="width: 120px;">Forma Pago</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${pagosDoctores.length === 0 ? `
                            <tr><td colspan="${searchMode === 'range' ? 5 : 4}" style="text-align: center; font-style: italic; color: #64748b;">No hay registros</td></tr>
                        ` : pagosDoctores.map(r => `
                            <tr>
                                ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                <td style="font-weight: 600;">Dr. ${[r.doctor?.nombre, r.doctor?.paterno, r.doctor?.materno].filter(Boolean).join(' ')}</td>
                                <td style="font-size: 8px;">
                                    ${r.detalles?.map(d => `• <strong>${[d.historiaClinica?.paciente?.nombre, d.historiaClinica?.paciente?.paterno].filter(Boolean).join(' ')}</strong>: ${d.historiaClinica?.tratamiento}`).join('<br>') || '-'}
                                </td>
                                <td class="amount">${formatMoney(Number(r.total), r.moneda)}</td>
                                <td>${r.formaPago?.forma_pago || 'N/A'}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>

                ${generateSummaryHTML(summary)}
            </body>
            </html>
        `;

        doc.open();
        doc.write(printContent);
        doc.close();

        const logo = doc.querySelector('img');
        const doPrint = () => {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } catch (e) {
                console.error('Print error:', e);
            } finally {
                setTimeout(() => {
                    if (document.body.contains(iframe)) {
                        document.body.removeChild(iframe);
                    }
                }, 2000);
            }
        };

        if (logo) {
            if (logo.complete) {
                doPrint();
            } else {
                logo.onload = doPrint;
                logo.onerror = doPrint;
            }
        } else {
            doPrint();
        }
    };

    const handlePrintLaboratorios = () => {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (!doc) {
            document.body.removeChild(iframe);
            return;
        }

        const summary = calculateSummary(pagosLaboratorios, 'laboratorio');
        const filterInfo = getFilterInfoText();

        const logoUrl = getActiveLogoUrl();

        const printContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Pagos a Laboratorios - Hoja Diaria</title>
                <style>
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    @page { size: A4 landscape; margin: 1.5cm; }
                    body { font-family: 'Inter', sans-serif; margin: 0; padding: 0; color: #1e293b; background: white; line-height: 1.5; }
                    
                    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 20px; margin-bottom: 25px; }
                    .header img { height: 50px; object-fit: contain; }
                    
                    .title-container h1 { color: #1e293b; margin: 0; font-size: 24px; font-weight: 700; text-transform: uppercase; letter-spacing: -0.025em; }
                    
                    .report-info { background: #f8fafc; padding: 12px 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #475569; }
                    .filter-badge { background: #eff6ff; color: #2563eb; padding: 4px 10px; border-radius: 9999px; font-weight: 600; font-size: 12px; }
                    
                    table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 11px; margin-bottom: 24px; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0; }
                    th { background-color: #3b82f6; color: white; padding: 12px 10px; text-align: left; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em; }
                    td { padding: 10px; border-bottom: 1px solid #e2e8f0; color: #334155; }
                    tr:last-child td { border-bottom: none; }
                    tr:nth-child(even) { background-color: #f8fafc; }
                    
                    .amount { font-weight: 700; color: #dc2626; text-align: right; }
                    
                    @media print {
                        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                        th { background-color: #3b82f6 !important; color: white !important; }
                    }
                </style>
            </head>
            <body>
                <div class="header">
                    <div class="title-container">
                        ${logoUrl ? `<img src="${logoUrl}" alt="Logo">` : ''}
                        <h1>Pagos a Laboratorios - Hoja Diaria</h1>
                    </div>
                </div>
                
                <div class="report-info">
                    <div>Filtro: <span class="filter-badge">${filterInfo}</span></div>
                </div>
                
                <table>
                    <thead>
                        <tr>
                            ${searchMode === 'range' ? '<th style="width: 85px;">Fecha</th>' : ''}
                            <th>Laboratorio</th>
                            <th>Trabajo</th>
                            <th>Paciente</th>
                            <th style="text-align: right; width: 110px;">Monto</th>
                            <th style="width: 110px;">Forma Pago</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${pagosLaboratorios.length === 0 ? `
                            <tr><td colspan="${searchMode === 'range' ? 6 : 5}" style="text-align: center; font-style: italic; color: #64748b;">No hay registros</td></tr>
                        ` : pagosLaboratorios.map(r => `
                            <tr>
                                ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                <td style="font-weight: 600;">${r.trabajoLaboratorio?.laboratorio?.laboratorio || '-'}</td>
                                <td>${r.trabajoLaboratorio?.precioLaboratorio?.detalle || '-'}</td>
                                <td>${[r.trabajoLaboratorio?.paciente?.nombre, r.trabajoLaboratorio?.paciente?.paterno, r.trabajoLaboratorio?.paciente?.materno].filter(Boolean).join(' ') || '-'}</td>
                                <td class="amount">${formatMoney(Number(r.monto), r.moneda)}</td>
                                <td>${r.formaPago?.forma_pago || '-'}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>

                ${generateSummaryHTML(summary)}
            </body>
            </html>
        `;

        doc.open();
        doc.write(printContent);
        doc.close();

        const logo = doc.querySelector('img');
        const doPrint = () => {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } catch (e) {
                console.error('Print error:', e);
            } finally {
                setTimeout(() => {
                    if (document.body.contains(iframe)) {
                        document.body.removeChild(iframe);
                    }
                }, 2000);
            }
        };

        if (logo) {
            if (logo.complete) {
                doPrint();
            } else {
                logo.onload = doPrint;
                logo.onerror = doPrint;
            }
        } else {
            doPrint();
        }
    };

    const handlePrintPedidos = () => {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (!doc) {
            document.body.removeChild(iframe);
            return;
        }

        const summary = calculateSummary(pagosPedidos, 'pedido');
        const filterInfo = getFilterInfoText();

        const logoUrl = getActiveLogoUrl();

        const printContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Pagos de Pedidos - Hoja Diaria</title>
                <style>
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    @page { size: A4 landscape; margin: 1.5cm; }
                    body { font-family: 'Inter', sans-serif; margin: 0; padding: 0; color: #1e293b; background: white; line-height: 1.5; }
                    
                    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 20px; margin-bottom: 25px; }
                    .header img { height: 50px; object-fit: contain; }
                    
                    .title-container h1 { color: #1e293b; margin: 0; font-size: 24px; font-weight: 700; text-transform: uppercase; letter-spacing: -0.025em; }
                    
                    .report-info { background: #f8fafc; padding: 12px 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #475569; }
                    .filter-badge { background: #eff6ff; color: #2563eb; padding: 4px 10px; border-radius: 9999px; font-weight: 600; font-size: 12px; }
                    
                    table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 11px; margin-bottom: 24px; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0; }
                    th { background-color: #3b82f6; color: white; padding: 12px 10px; text-align: left; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em; }
                    td { padding: 10px; border-bottom: 1px solid #e2e8f0; color: #334155; }
                    tr:last-child td { border-bottom: none; }
                    tr:nth-child(even) { background-color: #f8fafc; }
                    
                    .amount { font-weight: 700; color: #dc2626; text-align: right; }
                    
                    @media print {
                        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                        th { background-color: #3b82f6 !important; color: white !important; }
                    }
                </style>
            </head>
            <body>
                <div class="header">
                    <div class="title-container">
                        ${logoUrl ? `<img src="${logoUrl}" alt="Logo">` : ''}
                        <h1>Pagos de Pedidos - Hoja Diaria</h1>
                    </div>
                </div>
                
                <div class="report-info">
                    <div>Filtro: <span class="filter-badge">${filterInfo}</span></div>
                </div>
                
                <table>
                    <thead>
                        <tr>
                            ${searchMode === 'range' ? '<th style="width: 85px;">Fecha</th>' : ''}
                            <th>Proveedor</th>
                            <th style="width: 100px;">Factura</th>
                            <th style="width: 100px;">Recibo</th>
                            <th style="text-align: right; width: 110px;">Monto</th>
                            <th style="width: 110px;">Forma Pago</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${pagosPedidos.length === 0 ? `
                            <tr><td colspan="${searchMode === 'range' ? 6 : 5}" style="text-align: center; font-style: italic; color: #64748b;">No hay registros</td></tr>
                        ` : pagosPedidos.map(r => `
                            <tr>
                                ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                <td style="font-weight: 600;">${r.pedido?.proveedor?.proveedor || '-'}</td>
                                <td>${r.factura || '-'}</td>
                                <td>${r.recibo || '-'}</td>
                                <td class="amount">${formatMoney(Number(r.monto), 'Bolivianos')}</td>
                                <td>${r.forma_pago || '-'}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>

                ${generateSummaryHTML(summary)}
            </body>
            </html>
        `;

        doc.open();
        doc.write(printContent);
        doc.close();

        const logo = doc.querySelector('img');
        const doPrint = () => {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } catch (e) {
                console.error('Print error:', e);
            } finally {
                setTimeout(() => {
                    if (document.body.contains(iframe)) {
                        document.body.removeChild(iframe);
                    }
                }, 2000);
            }
        };

        if (logo) {
            if (logo.complete) {
                doPrint();
            } else {
                logo.onload = doPrint;
                logo.onerror = doPrint;
            }
        } else {
            doPrint();
        }
    };

    const handlePrintGastosFijos = () => {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (!doc) {
            document.body.removeChild(iframe);
            return;
        }

        const summary = calculateSummary(pagosGastosFijos, 'gasto');
        const filterInfo = getFilterInfoText();

        const logoUrl = getActiveLogoUrl();

        const printContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Pagos Gastos Fijos - Hoja Diaria</title>
                <style>
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    @page { size: A4 landscape; margin: 1.5cm; }
                    body { font-family: 'Inter', sans-serif; margin: 0; padding: 0; color: #1e293b; background: white; line-height: 1.5; }
                    
                    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 20px; margin-bottom: 25px; }
                    .header img { height: 50px; object-fit: contain; }
                    
                    .title-container h1 { color: #1e293b; margin: 0; font-size: 24px; font-weight: 700; text-transform: uppercase; letter-spacing: -0.025em; }
                    
                    .report-info { background: #f8fafc; padding: 12px 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #475569; }
                    .filter-badge { background: #eff6ff; color: #2563eb; padding: 4px 10px; border-radius: 9999px; font-weight: 600; font-size: 12px; }
                    
                    table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 11px; margin-bottom: 24px; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0; }
                    th { background-color: #3b82f6; color: white; padding: 12px 10px; text-align: left; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em; }
                    td { padding: 10px; border-bottom: 1px solid #e2e8f0; color: #334155; }
                    tr:last-child td { border-bottom: none; }
                    tr:nth-child(even) { background-color: #f8fafc; }
                    
                    .amount { font-weight: 700; color: #dc2626; text-align: right; }
                    
                    @media print {
                        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                        th { background-color: #3b82f6 !important; color: white !important; }
                    }
                </style>
            </head>
            <body>
                <div class="header">
                    <div class="title-container">
                        ${logoUrl ? `<img src="${logoUrl}" alt="Logo">` : ''}
                        <h1>Pagos Gastos Fijos - Hoja Diaria</h1>
                    </div>
                </div>
                
                <div class="report-info">
                    <div>Filtro: <span class="filter-badge">${filterInfo}</span></div>
                </div>
                
                <table>
                    <thead>
                        <tr>
                            ${searchMode === 'range' ? '<th style="width: 85px;">Fecha</th>' : ''}
                            <th>Gasto</th>
                            <th style="text-align: right; width: 110px;">Monto</th>
                            <th style="width: 110px;">Forma Pago</th>
                            <th>Observaciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${pagosGastosFijos.length === 0 ? `
                            <tr><td colspan="${searchMode === 'range' ? 5 : 4}" style="text-align: center; font-style: italic; color: #64748b;">No hay registros</td></tr>
                        ` : pagosGastosFijos.map(r => `
                            <tr>
                                ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                <td style="font-weight: 600;">${r.gastoFijo?.gasto_fijo || '-'}</td>
                                <td class="amount">${formatMoney(Number(r.monto), r.moneda)}</td>
                                <td>${r.formaPago?.forma_pago || '-'}</td>
                                <td style="font-size: 10px;">${r.observaciones || '-'}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>

                ${generateSummaryHTML(summary)}
            </body>
            </html>
        `;

        doc.open();
        doc.write(printContent);
        doc.close();

        const logo = doc.querySelector('img');
        const doPrint = () => {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } catch (e) {
                console.error('Print error:', e);
            } finally {
                setTimeout(() => {
                    if (document.body.contains(iframe)) {
                        document.body.removeChild(iframe);
                    }
                }, 2000);
            }
        };

        if (logo) {
            if (logo.complete) {
                doPrint();
            } else {
                logo.onload = doPrint;
                logo.onerror = doPrint;
            }
        } else {
            doPrint();
        }
    };

    const handlePrintGeneral = () => {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (!doc) {
            document.body.removeChild(iframe);
            return;
        }

        const filterInfo = getFilterInfoText();
        const logoUrl = getActiveLogoUrl();

        const getCoveredTreatmentsLocal = (r: any) => {
            if (!r.proforma || !r.proforma.historiaClinica || r.proforma.historiaClinica.length === 0) return [];
            if (r.historiaClinicaId || (r.tratamientosIds && r.tratamientosIds.length > 0)) {
                let ids: string[] = [];
                if (r.historiaClinicaId) ids.push(String(r.historiaClinicaId));
                if (Array.isArray(r.tratamientosIds)) ids = [...ids, ...r.tratamientosIds.map(String)];
                else if (typeof r.tratamientosIds === 'string') ids = [...ids, ...r.tratamientosIds.split(',')];
                if (ids.length > 0) return r.proforma.historiaClinica.filter((h: any) => ids.includes(String(h.id)));
            }
            return r.proforma.historiaClinica.filter((h: any) => Number(h.cancelado) > 0);
        };

        const renderFinalSummary = () => {
            const { ingresos, egresos, utilidad } = currentTotals;
            const formatVal = (v: any) => `
                <div style="display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 2px;">
                    <span style="font-weight: bold; color: #1e293b;">${formatNumber(v.bs)} Bs</span>
                    <span style="color: #64748b;">${formatNumber(v.sus)} $us</span>
                </div>
            `;
            
            const renderBreakdown = (breakdown: any) => Object.entries(breakdown || {}).map(([m, v]: any) => `
                <div style="display: flex; justify-content: space-between; font-size: 10px; color: #475569; padding-left: 10px;">
                    <span>• ${m}</span>
                    <span>${formatNumber(v.bs)} Bs / ${formatNumber(v.sus)} $us</span>
                </div>
            `).join('');

            return `
                <div style="margin-top: 40px; page-break-inside: avoid; border: 2px solid #3b82f6; border-radius: 12px; padding: 20px; background: #f8fafc;">
                    <h2 style="margin: 0 0 20px 0; color: #1e3a8a; border-bottom: 2px solid #3b82f6; padding-bottom: 10px; text-transform: uppercase;">Resumen de Utilidad General</h2>
                    
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 30px;">
                        <div>
                            <h3 style="font-size: 14px; color: #059669; margin-bottom: 10px;">Total Ingresos</h3>
                            ${formatVal(ingresos)}
                            <div style="border-top: 1px solid #e2e8f0; padding-top: 8px; margin-top: 5px;">
                                ${renderBreakdown(ingresos.breakdown)}
                            </div>
                        </div>
                        <div>
                            <h3 style="font-size: 14px; color: #dc2626; margin-bottom: 10px;">Total Egresos</h3>
                            ${formatVal(egresos)}
                            <div style="border-top: 1px solid #e2e8f0; padding-top: 8px; margin-top: 5px;">
                                ${renderBreakdown(egresos.breakdown)}
                            </div>
                        </div>
                    </div>
                    
                    <div style="margin-top: 25px; padding-top: 15px; border-top: 3px double #3b82f6;">
                        <h3 style="font-size: 16px; color: #1e3a8a; margin-bottom: 10px; display: flex; justify-content: space-between;">
                            <span>Utilidad Neta:</span>
                            <span style="color: ${utilidad.bs >= 0 ? '#2563eb' : '#dc2626'};">${formatNumber(utilidad.bs)} Bs / ${formatNumber(utilidad.sus)} $us</span>
                        </h3>
                        ${renderBreakdown(utilidad.breakdown)}
                    </div>
                </div>
            `;
        };

        const printContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Reporte General - Hoja Diaria</title>
                <style>
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    @page { size: A4 landscape; margin: 1.5cm; }
                    body { font-family: 'Inter', sans-serif; margin: 0; padding: 0; color: #1e293b; background: white; line-height: 1.4; }
                    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 15px; margin-bottom: 20px; }
                    .header img { height: 45px; object-fit: contain; }
                    h1 { color: #1e293b; margin: 0; font-size: 20px; font-weight: 700; text-transform: uppercase; }
                    .report-info { background: #f8fafc; padding: 10px 15px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 20px; font-size: 12px; color: #475569; }
                    .section-title { background: #3b82f6; color: white; padding: 8px 12px; border-radius: 4px; font-size: 14px; font-weight: 700; margin: 30px 0 15px 0; text-transform: uppercase; page-break-after: avoid; }
                    table { width: 100%; border-collapse: collapse; font-size: 10px; margin-bottom: 15px; page-break-inside: auto; }
                    th { background-color: #f1f5f9; color: #475569; padding: 8px; text-align: left; border: 1px solid #e2e8f0; font-weight: 700; }
                    td { padding: 8px; border: 1px solid #e2e8f0; vertical-align: top; }
                    tr:nth-child(even) { background-color: #f8fafc; }
                    .amount { font-weight: 700; text-align: right; }
                    .summary-box { margin-bottom: 40px; page-break-inside: avoid; }
                    @media print {
                        body { -webkit-print-color-adjust: exact; }
                        .section-title { background-color: #3b82f6 !important; -webkit-print-color-adjust: exact; }
                    }
                </style>
            </head>
            <body>
                <div class="header">
                    <div>${logoUrl ? `<img src="${logoUrl}" alt="Logo">` : ''}</div>
                    <h1>Reporte General - Hoja Diaria</h1>
                </div>
                <div class="report-info">Filtro: <strong>${filterInfo}</strong></div>

                ${ingresos.length > 0 ? `
                    <div class="section-title">1. Ingresos de Pacientes</div>
                    <table>
                        <thead>
                            <tr>
                                ${searchMode === 'range' ? '<th>Fecha</th>' : ''}
                                <th>Paciente</th>
                                <th>Plan/Tratamientos</th>
                                <th style="text-align: right;">Desc.</th>
                                <th style="text-align: right;">Monto</th>
                                <th>F. Pago</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${ingresos.map(r => `
                                <tr>
                                    ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                    <td>${[r.paciente?.nombre, r.paciente?.paterno, r.paciente?.materno].filter(Boolean).join(' ')}</td>
                                    <td style="font-size: 9px;">
                                        <strong>#${r.proforma?.numero || 'Gen'}</strong>: 
                                        ${getCoveredTreatmentsLocal(r).map((h: any) => h.tratamiento).join(', ') || r.observaciones || '-'}
                                    </td>
                                    <td class="amount" style="color: #dc2626;">${Number(r.descuento) > 0 ? formatMoney(Number(r.descuento), r.moneda) : '-'}</td>
                                    <td class="amount">${formatMoney(Number(r.monto), r.moneda)}</td>
                                    <td>${r.formaPagoRel?.forma_pago || 'N/A'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <div class="summary-box">${generateSummaryHTML(calculateSummary(ingresos, 'ingreso'))}</div>
                ` : ''}

                ${otrosIngresos.length > 0 ? `
                    <div class="section-title">2. Otros Ingresos</div>
                    <table>
                        <thead>
                            <tr>
                                ${searchMode === 'range' ? '<th>Fecha</th>' : ''}
                                <th>Detalle</th>
                                <th style="text-align: right;">Monto</th>
                                <th>F. Pago</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${otrosIngresos.map(r => `
                                <tr>
                                    ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                    <td>${r.detalle}</td>
                                    <td class="amount">${formatMoney(Number(r.monto), r.moneda)}</td>
                                    <td>${r.formaPago?.forma_pago || 'N/A'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <div class="summary-box">${generateSummaryHTML(calculateSummary(otrosIngresos, 'egreso'))}</div>
                ` : ''}

                ${egresos.length > 0 ? `
                    <div class="section-title">3. Egresos Diarios</div>
                    <table>
                        <thead>
                            <tr>
                                ${searchMode === 'range' ? '<th>Fecha</th>' : ''}
                                <th>Detalle</th>
                                <th style="text-align: right;">Monto</th>
                                <th>F. Pago</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${egresos.map(r => `
                                <tr>
                                    ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                    <td>${r.detalle}</td>
                                    <td class="amount">${formatMoney(Number(r.monto), r.moneda)}</td>
                                    <td>${r.formaPago?.forma_pago || 'N/A'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <div class="summary-box">${generateSummaryHTML(calculateSummary(egresos, 'egreso'))}</div>
                ` : ''}

                ${pagosDoctores.length > 0 ? `
                    <div class="section-title">4. Pagos a Doctores</div>
                    <table>
                        <thead>
                            <tr>
                                ${searchMode === 'range' ? '<th>Fecha</th>' : ''}
                                <th>Doctor</th>
                                <th>Pacientes / Tratamientos</th>
                                <th style="text-align: right;">Monto Total</th>
                                <th>F. Pago</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${pagosDoctores.map(r => `
                                <tr>
                                    ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                    <td>Dr. ${[r.doctor?.nombre, r.doctor?.paterno, r.doctor?.materno].filter(Boolean).join(' ')}</td>
                                    <td style="font-size: 8px;">
                                        ${r.detalles?.map((d: any) => `• <strong>${[d.historiaClinica?.paciente?.nombre, d.historiaClinica?.paciente?.paterno].filter(Boolean).join(' ')}</strong>: ${d.historiaClinica?.tratamiento}`).join('<br>') || '-'}
                                    </td>
                                    <td class="amount">${formatMoney(Number(r.total), r.moneda)}</td>
                                    <td>${r.formaPago?.forma_pago || 'N/A'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <div class="summary-box">${generateSummaryHTML(calculateSummary(pagosDoctores, 'doctor'))}</div>
                ` : ''}

                ${pagosLaboratorios.length > 0 ? `
                    <div class="section-title">5. Pagos a Laboratorios</div>
                    <table>
                        <thead>
                            <tr>
                                ${searchMode === 'range' ? '<th>Fecha</th>' : ''}
                                <th>Laboratorio</th>
                                <th>Paciente</th>
                                <th style="text-align: right;">Monto</th>
                                <th>F. Pago</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${pagosLaboratorios.map(r => `
                                <tr>
                                    ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                    <td>${r.trabajoLaboratorio?.laboratorio?.laboratorio || '-'}</td>
                                    <td>${[r.trabajoLaboratorio?.paciente?.nombre, r.trabajoLaboratorio?.paciente?.paterno, r.trabajoLaboratorio?.paciente?.materno].filter(Boolean).join(' ')}</td>
                                    <td class="amount">${formatMoney(Number(r.monto), r.moneda)}</td>
                                    <td>${r.formaPago?.forma_pago || '-'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <div class="summary-box">${generateSummaryHTML(calculateSummary(pagosLaboratorios, 'laboratorio'))}</div>
                ` : ''}

                ${pagosPedidos.length > 0 ? `
                    <div class="section-title">6. Pagos de Pedidos / Compras</div>
                    <table>
                        <thead>
                            <tr>
                                ${searchMode === 'range' ? '<th>Fecha</th>' : ''}
                                <th>Proveedor</th>
                                <th>Detalle</th>
                                <th style="text-align: right;">Monto</th>
                                <th>F. Pago</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${pagosPedidos.map(r => `
                                <tr>
                                    ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                    <td>${r.pedido?.proveedor?.proveedor || '-'}</td>
                                    <td>${r.pedido?.descripcion || '-'}</td>
                                    <td class="amount">${formatMoney(Number(r.monto), 'Bolivianos')}</td>
                                    <td>${r.forma_pago || '-'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <div class="summary-box">${generateSummaryHTML(calculateSummary(pagosPedidos, 'pedido'))}</div>
                ` : ''}

                ${pagosGastosFijos.length > 0 ? `
                    <div class="section-title">7. Pagos Gastos Fijos</div>
                    <table>
                        <thead>
                            <tr>
                                ${searchMode === 'range' ? '<th>Fecha</th>' : ''}
                                <th>Gasto</th>
                                <th style="text-align: right;">Monto</th>
                                <th>F. Pago</th>
                                <th>Obs.</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${pagosGastosFijos.map(r => `
                                <tr>
                                    ${searchMode === 'range' ? `<td>${formatDate(r.fecha.split('T')[0])}</td>` : ''}
                                    <td>${r.gastoFijo?.gasto_fijo || '-'}</td>
                                    <td class="amount">${formatMoney(Number(r.monto), r.moneda)}</td>
                                    <td>${r.formaPago?.forma_pago || '-'}</td>
                                    <td>${r.observaciones || '-'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <div class="summary-box">${generateSummaryHTML(calculateSummary(pagosGastosFijos, 'gasto'))}</div>
                ` : ''}

                ${renderFinalSummary()}
                
                <div style="margin-top: 50px; text-align: center; font-size: 10px; color: #94a3b8;">
                    Generado el ${new Date().toLocaleString()} - Sistema de Gestión Clínicas Lens
                </div>
            </body>
            </html>
        `;

        doc.open();
        doc.write(printContent);
        doc.close();

        const logo = doc.querySelector('img');
        const doPrint = () => {
            try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); }
            catch (e) { console.error('Print error:', e); }
            finally { setTimeout(() => { if (document.body.contains(iframe)) document.body.removeChild(iframe); }, 2000); }
        };

        if (logo) {
            if (logo.complete) doPrint();
            else { logo.onload = doPrint; logo.onerror = doPrint; }
        } else doPrint();
    };

    const handlePrint = () => {
        switch (activeTab) {
            case 0: handlePrintIngresos(); break;
            case 1: handlePrintOtrosIngresos(); break;
            case 2: handlePrintEgresos(); break;
            case 3: handlePrintDoctores(); break;
            case 4: handlePrintLaboratorios(); break;
            case 5: handlePrintPedidos(); break;
            case 6: handlePrintGastosFijos(); break;
            default: window.print();
        }
    };




    // Summary Engine
    type Summary = Record<string, { Bs: number; Sus: number }>;

    const calculateSummary = (data: any[], type: 'ingreso' | 'egreso' | 'doctor' | 'laboratorio' | 'pedido' | 'gasto'): Summary => {
        const summary: Summary = {};

        data.forEach(item => {
            let paymentMethod = 'Desconocido';
            let amount = 0;
            let currency = 'Bolivianos';

            switch (type) {
                case 'ingreso':
                    paymentMethod = item.formaPagoRel?.forma_pago || 'N/A';
                    amount = Number(item.monto) || 0;

                    // APPLY DISCOUNT FOR TARJETA
                    if (paymentMethod.toLowerCase() === 'tarjeta' && item.comisionTarjeta?.monto) {
                        const discountPercent = Number(item.comisionTarjeta.monto);
                        if (!isNaN(discountPercent)) {
                            // Subtract discount (e.g., 3%). Amount = Amount - (Amount * 0.03)
                            amount = amount - (amount * (discountPercent / 100));
                        }
                    }

                    currency = item.moneda || 'Bolivianos';
                    break;
                case 'egreso':
                    paymentMethod = item.formaPago?.forma_pago || 'N/A';
                    amount = Number(item.monto) || 0;
                    currency = item.moneda || 'Bolivianos';
                    break;
                case 'doctor':
                    paymentMethod = item.formaPago?.forma_pago || 'N/A';
                    amount = Number(item.total) || 0;
                    currency = item.moneda || 'Bolivianos';
                    break;
                case 'laboratorio':
                    paymentMethod = item.formaPago?.forma_pago || 'N/A';
                    amount = Number(item.monto) || 0;
                    currency = item.moneda || 'Bolivianos';
                    break;
                case 'pedido':
                    paymentMethod = item.forma_pago || 'N/A';
                    amount = Number(item.monto) || 0;
                    currency = item.moneda || 'Bolivianos';
                    break;
                case 'gasto':
                    paymentMethod = item.formaPago?.forma_pago || 'N/A';
                    amount = Number(item.monto) || 0;
                    currency = item.moneda || 'Bolivianos';
                    break;
            }

            if (!summary[paymentMethod]) {
                summary[paymentMethod] = { Bs: 0, Sus: 0 };
            }

            const currUpper = currency.toUpperCase();
            if (currUpper.includes('BOLIVIANO') || currUpper === 'BS') {
                summary[paymentMethod].Bs += amount;
            } else {
                summary[paymentMethod].Sus += amount;
            }
        });

        return summary;
    };


    // Helper to add standard PDF Header
    const addPDFHeader = async (doc: any, title: string) => {
        const pageWidth = doc.internal.pageSize.getWidth();
        let startTextX = 14;

        try {
            const logoData = await getLogoBase64ForPDF();
            if (logoData && logoData.base64) {
                doc.addImage(logoData.base64, logoData.format, 14, 7, 28, 14);
                startTextX = 46;
            }
        } catch (e) {
            console.warn('Failed to add logo to PDF:', e);
        }

        const clinicaName = (clinicaActual?.nombre || 'CLÍNICA DENTAL').toUpperCase();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(30, 58, 138); // #1e3a8a
        doc.text(`${clinicaName} - ${title.toUpperCase()}`, startTextX, 14);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139); // #64748b
        doc.text('Hoja Diaria - Resumen de Movimientos Financieros', startTextX, 19);

        // Filter info on right
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(37, 99, 235); // #2563eb
        doc.text(`Filtro: ${getFilterInfoText()}`, pageWidth - 14, 16, { align: 'right' });

        // Accent line
        doc.setDrawColor(59, 130, 246);
        doc.setLineWidth(0.6);
        doc.line(14, 24, pageWidth - 14, 24);

        return 28; // next Y position
    };

    // Helper to add summary table to PDF
    const addPDFSummary = (doc: any, summary: Summary, startY: number) => {
        const pageHeight = doc.internal.pageSize.getHeight();
        let currentY = startY;

        if (currentY + 40 > pageHeight) {
            doc.addPage();
            currentY = 15;
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(30, 58, 138);
        doc.text('RESUMEN POR FORMA DE PAGO', 14, currentY);

        const summaryEntries = Object.entries(summary);
        const totalBs = summaryEntries.reduce((acc, [, t]) => acc + t.Bs, 0);
        const totalSus = summaryEntries.reduce((acc, [, t]) => acc + t.Sus, 0);

        const body: any[] = summaryEntries.map(([method, totals]) => [
            method,
            `${formatNumber(totals.Bs)} Bs`,
            `${formatNumber(totals.Sus)} $us`
        ]);

        body.push([
            'Total General',
            `${formatNumber(totalBs)} Bs`,
            `${formatNumber(totalSus)} $us`
        ]);

        const totalRowIndex = body.length - 1;

        autoTable(doc, {
            startY: currentY + 3,
            head: [['Forma de Pago', 'Total Bs', 'Total $us']],
            body: body,
            tableWidth: 125,
            margin: { left: 14 },
            headStyles: {
                fillColor: [59, 130, 246],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                fontSize: 8
            },
            styles: {
                fontSize: 7.5,
                cellPadding: 1.8
            },
            columnStyles: {
                0: { fontStyle: 'bold' },
                1: { halign: 'right', fontStyle: 'bold', textColor: [37, 99, 235] },
                2: { halign: 'right', fontStyle: 'bold', textColor: [22, 163, 74] }
            },
            didParseCell: (data: any) => {
                if (data.row.index === totalRowIndex) {
                    data.cell.styles.fillColor = [226, 232, 240];
                    data.cell.styles.fontStyle = 'bold';
                    data.cell.styles.textColor = [15, 23, 42];
                }
            }
        });

        return (doc as any).lastAutoTable.finalY + 8;
    };

    // Helper to sort records by fecha ASC for PDF export
    const sortByFechaAsc = <T extends { fecha?: string; createdAt?: string; id?: number }>(data: T[]): T[] => {
        return [...data].sort((a, b) => {
            const fechaA = String(a.fecha || a.createdAt || '').split('T')[0];
            const fechaB = String(b.fecha || b.createdAt || '').split('T')[0];
            if (fechaA !== fechaB) {
                return fechaA.localeCompare(fechaB);
            }
            const timeA = new Date(a.fecha || a.createdAt || 0).getTime();
            const timeB = new Date(b.fecha || b.createdAt || 0).getTime();
            if (timeA !== timeB) {
                return timeA - timeB;
            }
            return (a.id || 0) - (b.id || 0);
        });
    };

    // Export Active Tab to PDF
    const handleExportTabPDF = async () => {
        const isRange = searchMode === 'range';
        const fileNameDate = isRange ? `${rangeStart}_al_${rangeEnd}` : selectedDate;

        switch (activeTab) {
            case 0: { // Ingresos
                const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
                const startY = await addPDFHeader(doc, 'Ingresos');
                const sortedIngresos = sortByFechaAsc(ingresos);

                const head = [
                    ...(isRange ? ['Fecha'] : []),
                    'Paciente',
                    'Plan',
                    'Tratamientos',
                    'Desc.',
                    'Monto Pago',
                    'Forma Pago',
                    'Recibo/Fact.',
                    'Observaciones'
                ];

                const body = sortedIngresos.map(r => {
                    const covered = getCoveredTreatmentsForPaymentLocal(r);
                    const treatments = r.observaciones?.includes('Venta de productos')
                        ? 'PRODUCTOS COMERCIALES'
                        : covered.length > 0
                            ? covered.map((h: any) => `• ${h.tratamiento}${h.pieza ? ` (Pz. ${h.pieza})` : ''}`).join('\n')
                            : '-';

                    return [
                        ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                        [r.paciente?.nombre, r.paciente?.paterno, r.paciente?.materno].filter(Boolean).join(' '),
                        r.proforma?.numero ? String(r.proforma.numero) : 'Generales',
                        treatments,
                        Number(r.descuento) > 0 ? formatMoney(Number(r.descuento), r.moneda) : '-',
                        `${formatMoney(Number(r.monto), r.moneda)}${r.moneda === 'Dólares' && r.tc ? ` (TC ${formatNumber(r.tc)})` : ''}`,
                        `${r.formaPagoRel?.forma_pago || 'N/A'}${r.formaPagoRel?.forma_pago?.toLowerCase() === 'tarjeta' && r.comisionTarjeta?.redBanco ? ` (${r.comisionTarjeta.redBanco})` : ''}`,
                        [r.recibo ? `R: ${r.recibo}` : '', r.factura ? `F: ${r.factura}` : ''].filter(Boolean).join(' / ') || '-',
                        r.observaciones || '-'
                    ];
                });

                const descIdx = isRange ? 4 : 3;
                const montoIdx = isRange ? 5 : 4;
                const recIdx = isRange ? 7 : 6;

                autoTable(doc, {
                    startY,
                    head: [head],
                    body: body.length === 0 ? [['No hay registros para esta consulta']] : body,
                    headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
                    alternateRowStyles: { fillColor: [248, 250, 252] },
                    styles: { fontSize: 7.5, cellPadding: 2, overflow: 'linebreak' },
                    columnStyles: {
                        1: { fontStyle: 'bold' },
                        [descIdx]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' },
                        [montoIdx]: { halign: 'right', textColor: [22, 163, 74], fontStyle: 'bold' },
                        [recIdx]: { halign: 'center', fontStyle: 'bold' }
                    }
                });

                const finalY = (doc as any).lastAutoTable.finalY + 8;
                addPDFSummary(doc, calculateSummary(sortedIngresos, 'ingreso'), finalY);
                doc.save(`Hoja_Diaria_Ingresos_${fileNameDate}.pdf`);
                break;
            }
            case 1: { // Otros Ingresos
                const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                const startY = await addPDFHeader(doc, 'Otros Ingresos');
                const sortedOtrosIngresos = sortByFechaAsc(otrosIngresos);

                const head = [
                    ...(isRange ? ['Fecha'] : []),
                    'Detalle',
                    'Monto',
                    'Forma Pago'
                ];

                const body = sortedOtrosIngresos.map(r => [
                    ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                    r.detalle || '-',
                    formatMoney(Number(r.monto), r.moneda),
                    r.formaPago?.forma_pago || 'N/A'
                ]);

                const montoIdx = isRange ? 2 : 1;

                autoTable(doc, {
                    startY,
                    head: [head],
                    body: body.length === 0 ? [['No hay registros para esta consulta']] : body,
                    headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
                    alternateRowStyles: { fillColor: [248, 250, 252] },
                    styles: { fontSize: 8, cellPadding: 2.5 },
                    columnStyles: {
                        [montoIdx]: { halign: 'right', textColor: [22, 163, 74], fontStyle: 'bold' }
                    }
                });

                const finalY = (doc as any).lastAutoTable.finalY + 8;
                addPDFSummary(doc, calculateSummary(sortedOtrosIngresos, 'egreso'), finalY);
                doc.save(`Hoja_Diaria_Otros_Ingresos_${fileNameDate}.pdf`);
                break;
            }
            case 2: { // Egresos Diarios
                const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                const startY = await addPDFHeader(doc, 'Egresos Diarios');
                const sortedEgresos = sortByFechaAsc(egresos);

                const head = [
                    ...(isRange ? ['Fecha'] : []),
                    'Detalle',
                    'Monto',
                    'Forma Pago'
                ];

                const body = sortedEgresos.map(r => [
                    ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                    r.detalle || '-',
                    formatMoney(Number(r.monto), r.moneda),
                    r.formaPago?.forma_pago || 'N/A'
                ]);

                const montoIdx = isRange ? 2 : 1;

                autoTable(doc, {
                    startY,
                    head: [head],
                    body: body.length === 0 ? [['No hay registros para esta consulta']] : body,
                    headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
                    alternateRowStyles: { fillColor: [248, 250, 252] },
                    styles: { fontSize: 8, cellPadding: 2.5 },
                    columnStyles: {
                        [montoIdx]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                    }
                });

                const finalY = (doc as any).lastAutoTable.finalY + 8;
                addPDFSummary(doc, calculateSummary(sortedEgresos, 'egreso'), finalY);
                doc.save(`Hoja_Diaria_Egresos_${fileNameDate}.pdf`);
                break;
            }
            case 3: { // Pagos Doctores
                const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                const startY = await addPDFHeader(doc, 'Pagos a Doctores');
                const sortedPagosDoctores = sortByFechaAsc(pagosDoctores);

                const head = [
                    ...(isRange ? ['Fecha'] : []),
                    'Doctor',
                    'Pacientes / Tratamientos',
                    'Monto Total',
                    'Forma Pago'
                ];

                const body = sortedPagosDoctores.map(r => {
                    const doctorName = `Dr. ${[r.doctor?.nombre, r.doctor?.paterno, r.doctor?.materno].filter(Boolean).join(' ')}`;
                    const treatments = r.detalles?.map(d => `• ${[d.historiaClinica?.paciente?.nombre, d.historiaClinica?.paciente?.paterno].filter(Boolean).join(' ')}: ${d.historiaClinica?.tratamiento || ''}`).join('\n') || '-';

                    return [
                        ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                        doctorName,
                        treatments,
                        formatMoney(Number(r.total), r.moneda),
                        r.formaPago?.forma_pago || 'N/A'
                    ];
                });

                const montoIdx = isRange ? 3 : 2;

                autoTable(doc, {
                    startY,
                    head: [head],
                    body: body.length === 0 ? [['No hay registros para esta consulta']] : body,
                    headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
                    alternateRowStyles: { fillColor: [248, 250, 252] },
                    styles: { fontSize: 7.5, cellPadding: 2, overflow: 'linebreak' },
                    columnStyles: {
                        [montoIdx]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                    }
                });

                const finalY = (doc as any).lastAutoTable.finalY + 8;
                addPDFSummary(doc, calculateSummary(sortedPagosDoctores, 'doctor'), finalY);
                doc.save(`Hoja_Diaria_Pagos_Doctores_${fileNameDate}.pdf`);
                break;
            }
            case 4: { // Pagos Laboratorios
                const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                const startY = await addPDFHeader(doc, 'Pagos a Laboratorios');
                const sortedPagosLaboratorios = sortByFechaAsc(pagosLaboratorios);

                const head = [
                    ...(isRange ? ['Fecha'] : []),
                    'Laboratorio',
                    'Trabajo',
                    'Paciente',
                    'Monto',
                    'Forma Pago'
                ];

                const body = sortedPagosLaboratorios.map(r => [
                    ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                    r.trabajoLaboratorio?.laboratorio?.laboratorio || '-',
                    r.trabajoLaboratorio?.precioLaboratorio?.detalle || '-',
                    [r.trabajoLaboratorio?.paciente?.nombre, r.trabajoLaboratorio?.paciente?.paterno, r.trabajoLaboratorio?.paciente?.materno].filter(Boolean).join(' ') || '-',
                    formatMoney(Number(r.monto), r.moneda),
                    r.formaPago?.forma_pago || '-'
                ]);

                const montoIdx = isRange ? 4 : 3;

                autoTable(doc, {
                    startY,
                    head: [head],
                    body: body.length === 0 ? [['No hay registros para esta consulta']] : body,
                    headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
                    alternateRowStyles: { fillColor: [248, 250, 252] },
                    styles: { fontSize: 8, cellPadding: 2 },
                    columnStyles: {
                        [montoIdx]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                    }
                });

                const finalY = (doc as any).lastAutoTable.finalY + 8;
                addPDFSummary(doc, calculateSummary(sortedPagosLaboratorios, 'laboratorio'), finalY);
                doc.save(`Hoja_Diaria_Pagos_Laboratorios_${fileNameDate}.pdf`);
                break;
            }
            case 5: { // Pagos Pedidos
                const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
                const startY = await addPDFHeader(doc, 'Pagos de Pedidos');
                const sortedPagosPedidos = sortByFechaAsc(pagosPedidos);

                const head = [
                    ...(isRange ? ['Fecha'] : []),
                    'Proveedor',
                    'Factura',
                    'Recibo',
                    'Monto',
                    'Forma Pago'
                ];

                const body = sortedPagosPedidos.map(r => [
                    ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                    r.pedido?.proveedor?.proveedor || '-',
                    r.factura || '-',
                    r.recibo || '-',
                    formatMoney(Number(r.monto), 'Bolivianos'),
                    r.forma_pago || '-'
                ]);

                const montoIdx = isRange ? 4 : 3;

                autoTable(doc, {
                    startY,
                    head: [head],
                    body: body.length === 0 ? [['No hay registros para esta consulta']] : body,
                    headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
                    alternateRowStyles: { fillColor: [248, 250, 252] },
                    styles: { fontSize: 8, cellPadding: 2.2 },
                    columnStyles: {
                        [montoIdx]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                    }
                });

                const finalY = (doc as any).lastAutoTable.finalY + 8;
                addPDFSummary(doc, calculateSummary(sortedPagosPedidos, 'pedido'), finalY);
                doc.save(`Hoja_Diaria_Pagos_Pedidos_${fileNameDate}.pdf`);
                break;
            }
            case 6: { // Gastos Fijos
                const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
                const startY = await addPDFHeader(doc, 'Pagos Gastos Fijos');
                const sortedPagosGastosFijos = sortByFechaAsc(pagosGastosFijos);

                const head = [
                    ...(isRange ? ['Fecha'] : []),
                    'Gasto',
                    'Monto',
                    'Forma Pago',
                    'Observaciones'
                ];

                const body = sortedPagosGastosFijos.map(r => [
                    ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                    r.gastoFijo?.gasto_fijo || '-',
                    formatMoney(Number(r.monto), r.moneda),
                    r.formaPago?.forma_pago || '-',
                    r.observaciones || '-'
                ]);

                const montoIdx = isRange ? 2 : 1;

                autoTable(doc, {
                    startY,
                    head: [head],
                    body: body.length === 0 ? [['No hay registros para esta consulta']] : body,
                    headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
                    alternateRowStyles: { fillColor: [248, 250, 252] },
                    styles: { fontSize: 8, cellPadding: 2.2 },
                    columnStyles: {
                        [montoIdx]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                    }
                });

                const finalY = (doc as any).lastAutoTable.finalY + 8;
                addPDFSummary(doc, calculateSummary(sortedPagosGastosFijos, 'gasto'), finalY);
                doc.save(`Hoja_Diaria_Gastos_Fijos_${fileNameDate}.pdf`);
                break;
            }
        }
    };

    // Export Complete General Report to PDF
    const handleExportGeneralPDF = async () => {
        const isRange = searchMode === 'range';
        const fileNameDate = isRange ? `${rangeStart}_al_${rangeEnd}` : selectedDate;
        const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        let currentY = await addPDFHeader(doc, 'Reporte General');

        const addSectionTitle = (title: string) => {
            const pageHeight = doc.internal.pageSize.getHeight();
            if (currentY + 25 > pageHeight) {
                doc.addPage();
                currentY = 15;
            }
            doc.setFillColor(59, 130, 246);
            doc.roundedRect(14, currentY, doc.internal.pageSize.getWidth() - 28, 7, 1.5, 1.5, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(255, 255, 255);
            doc.text(title.toUpperCase(), 18, currentY + 5);
            currentY += 10;
        };

        // 1. Ingresos
        if (ingresos.length > 0) {
            addSectionTitle('1. Ingresos de Pacientes');
            const sortedIngresos = sortByFechaAsc(ingresos);
            const head = [
                ...(isRange ? ['Fecha'] : []),
                'Paciente',
                'Plan/Tratamientos',
                'Desc.',
                'Monto',
                'F. Pago',
                'Recibo/Fact.'
            ];
            const body = sortedIngresos.map(r => {
                const covered = getCoveredTreatmentsForPaymentLocal(r);
                const treatments = r.observaciones?.includes('Venta de productos')
                    ? 'PRODUCTOS COMERCIALES'
                    : covered.length > 0
                        ? covered.map((h: any) => h.tratamiento).join(', ')
                        : r.observaciones || '-';

                return [
                    ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                    [r.paciente?.nombre, r.paciente?.paterno, r.paciente?.materno].filter(Boolean).join(' '),
                    `#${r.proforma?.numero || 'Gen'}: ${treatments}`,
                    Number(r.descuento) > 0 ? formatMoney(Number(r.descuento), r.moneda) : '-',
                    formatMoney(Number(r.monto), r.moneda),
                    r.formaPagoRel?.forma_pago || 'N/A',
                    [r.recibo ? `R: ${r.recibo}` : '', r.factura ? `F: ${r.factura}` : ''].filter(Boolean).join(' / ') || '-'
                ];
            });

            autoTable(doc, {
                startY: currentY,
                head: [head],
                body,
                headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold', fontSize: 8 },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                styles: { fontSize: 7.5, cellPadding: 1.8 },
                columnStyles: {
                    [isRange ? 3 : 2]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' },
                    [isRange ? 4 : 3]: { halign: 'right', textColor: [22, 163, 74], fontStyle: 'bold' }
                }
            });

            currentY = (doc as any).lastAutoTable.finalY + 6;
            currentY = addPDFSummary(doc, calculateSummary(sortedIngresos, 'ingreso'), currentY);
        }

        // 2. Otros Ingresos
        if (otrosIngresos.length > 0) {
            addSectionTitle('2. Otros Ingresos');
            const sortedOtrosIngresos = sortByFechaAsc(otrosIngresos);
            const head = [...(isRange ? ['Fecha'] : []), 'Detalle', 'Monto', 'F. Pago'];
            const body = sortedOtrosIngresos.map(r => [
                ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                r.detalle,
                formatMoney(Number(r.monto), r.moneda),
                r.formaPago?.forma_pago || 'N/A'
            ]);

            autoTable(doc, {
                startY: currentY,
                head: [head],
                body,
                headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold', fontSize: 8 },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                styles: { fontSize: 7.5, cellPadding: 1.8 },
                columnStyles: {
                    [isRange ? 2 : 1]: { halign: 'right', textColor: [22, 163, 74], fontStyle: 'bold' }
                }
            });

            currentY = (doc as any).lastAutoTable.finalY + 6;
            currentY = addPDFSummary(doc, calculateSummary(sortedOtrosIngresos, 'egreso'), currentY);
        }

        // 3. Egresos
        if (egresos.length > 0) {
            addSectionTitle('3. Egresos Diarios');
            const sortedEgresos = sortByFechaAsc(egresos);
            const head = [...(isRange ? ['Fecha'] : []), 'Detalle', 'Monto', 'F. Pago'];
            const body = sortedEgresos.map(r => [
                ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                r.detalle,
                formatMoney(Number(r.monto), r.moneda),
                r.formaPago?.forma_pago || 'N/A'
            ]);

            autoTable(doc, {
                startY: currentY,
                head: [head],
                body,
                headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold', fontSize: 8 },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                styles: { fontSize: 7.5, cellPadding: 1.8 },
                columnStyles: {
                    [isRange ? 2 : 1]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                }
            });

            currentY = (doc as any).lastAutoTable.finalY + 6;
            currentY = addPDFSummary(doc, calculateSummary(sortedEgresos, 'egreso'), currentY);
        }

        // 4. Pagos Doctores
        if (pagosDoctores.length > 0) {
            addSectionTitle('4. Pagos a Doctores');
            const sortedPagosDoctores = sortByFechaAsc(pagosDoctores);
            const head = [...(isRange ? ['Fecha'] : []), 'Doctor', 'Pacientes / Tratamientos', 'Monto Total', 'F. Pago'];
            const body = sortedPagosDoctores.map(r => [
                ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                `Dr. ${[r.doctor?.nombre, r.doctor?.paterno, r.doctor?.materno].filter(Boolean).join(' ')}`,
                r.detalles?.map(d => `${[d.historiaClinica?.paciente?.nombre, d.historiaClinica?.paciente?.paterno].filter(Boolean).join(' ')}: ${d.historiaClinica?.tratamiento || ''}`).join(', ') || '-',
                formatMoney(Number(r.total), r.moneda),
                r.formaPago?.forma_pago || 'N/A'
            ]);

            autoTable(doc, {
                startY: currentY,
                head: [head],
                body,
                headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold', fontSize: 8 },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                styles: { fontSize: 7.5, cellPadding: 1.8 },
                columnStyles: {
                    [isRange ? 3 : 2]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                }
            });

            currentY = (doc as any).lastAutoTable.finalY + 6;
            currentY = addPDFSummary(doc, calculateSummary(sortedPagosDoctores, 'doctor'), currentY);
        }

        // 5. Pagos Laboratorios
        if (pagosLaboratorios.length > 0) {
            addSectionTitle('5. Pagos a Laboratorios');
            const sortedPagosLaboratorios = sortByFechaAsc(pagosLaboratorios);
            const head = [...(isRange ? ['Fecha'] : []), 'Laboratorio', 'Trabajo', 'Paciente', 'Monto', 'F. Pago'];
            const body = sortedPagosLaboratorios.map(r => [
                ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                r.trabajoLaboratorio?.laboratorio?.laboratorio || '-',
                r.trabajoLaboratorio?.precioLaboratorio?.detalle || '-',
                [r.trabajoLaboratorio?.paciente?.nombre, r.trabajoLaboratorio?.paciente?.paterno, r.trabajoLaboratorio?.paciente?.materno].filter(Boolean).join(' ') || '-',
                formatMoney(Number(r.monto), r.moneda),
                r.formaPago?.forma_pago || '-'
            ]);

            autoTable(doc, {
                startY: currentY,
                head: [head],
                body,
                headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold', fontSize: 8 },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                styles: { fontSize: 7.5, cellPadding: 1.8 },
                columnStyles: {
                    [isRange ? 4 : 3]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                }
            });

            currentY = (doc as any).lastAutoTable.finalY + 6;
            currentY = addPDFSummary(doc, calculateSummary(sortedPagosLaboratorios, 'laboratorio'), currentY);
        }

        // 6. Pagos Pedidos
        if (pagosPedidos.length > 0) {
            addSectionTitle('6. Pagos de Pedidos');
            const sortedPagosPedidos = sortByFechaAsc(pagosPedidos);
            const head = [...(isRange ? ['Fecha'] : []), 'Proveedor', 'Factura', 'Recibo', 'Monto', 'F. Pago'];
            const body = sortedPagosPedidos.map(r => [
                ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                r.pedido?.proveedor?.proveedor || '-',
                r.factura || '-',
                r.recibo || '-',
                formatMoney(Number(r.monto), 'Bolivianos'),
                r.forma_pago || '-'
            ]);

            autoTable(doc, {
                startY: currentY,
                head: [head],
                body,
                headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold', fontSize: 8 },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                styles: { fontSize: 7.5, cellPadding: 1.8 },
                columnStyles: {
                    [isRange ? 4 : 3]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                }
            });

            currentY = (doc as any).lastAutoTable.finalY + 6;
            currentY = addPDFSummary(doc, calculateSummary(sortedPagosPedidos, 'pedido'), currentY);
        }

        // 7. Pagos Gastos Fijos
        if (pagosGastosFijos.length > 0) {
            addSectionTitle('7. Pagos Gastos Fijos');
            const sortedPagosGastosFijos = sortByFechaAsc(pagosGastosFijos);
            const head = [...(isRange ? ['Fecha'] : []), 'Gasto', 'Monto', 'F. Pago', 'Observaciones'];
            const body = sortedPagosGastosFijos.map(r => [
                ...(isRange ? [formatDate(r.fecha.split('T')[0])] : []),
                r.gastoFijo?.gasto_fijo || '-',
                formatMoney(Number(r.monto), r.moneda),
                r.formaPago?.forma_pago || '-',
                r.observaciones || '-'
            ]);

            autoTable(doc, {
                startY: currentY,
                head: [head],
                body,
                headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold', fontSize: 8 },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                styles: { fontSize: 7.5, cellPadding: 1.8 },
                columnStyles: {
                    [isRange ? 2 : 1]: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' }
                }
            });

            currentY = (doc as any).lastAutoTable.finalY + 6;
            currentY = addPDFSummary(doc, calculateSummary(sortedPagosGastosFijos, 'gasto'), currentY);
        }

        // Final Section: Resumen de Utilidad General
        const pageHeight = doc.internal.pageSize.getHeight();
        if (currentY + 45 > pageHeight) {
            doc.addPage();
            currentY = 15;
        }

        addSectionTitle('Resumen de Utilidad General');

        const { ingresos: ingTotal, egresos: egTotal, utilidad: utTotal } = currentTotals;
        const utilidadBody = [
            ['Total Ingresos', `${formatNumber(ingTotal.bs)} Bs`, `${formatNumber(ingTotal.sus)} $us`],
            ['Total Egresos', `${formatNumber(egTotal.bs)} Bs`, `${formatNumber(egTotal.sus)} $us`],
            ['Utilidad Neta', `${formatNumber(utTotal.bs)} Bs`, `${formatNumber(utTotal.sus)} $us`]
        ];

        autoTable(doc, {
            startY: currentY,
            head: [['Concepto', 'Total Bs', 'Total $us']],
            body: utilidadBody,
            tableWidth: 150,
            margin: { left: 14 },
            headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
            styles: { fontSize: 8, cellPadding: 2.2 },
            columnStyles: {
                0: { fontStyle: 'bold' },
                1: { halign: 'right', fontStyle: 'bold' },
                2: { halign: 'right', fontStyle: 'bold' }
            },
            didParseCell: (data: any) => {
                if (data.row.index === 0) {
                    data.cell.styles.textColor = [22, 163, 74];
                } else if (data.row.index === 1) {
                    data.cell.styles.textColor = [220, 38, 38];
                } else if (data.row.index === 2) {
                    data.cell.styles.fillColor = [226, 232, 240];
                    data.cell.styles.fontStyle = 'bold';
                    data.cell.styles.textColor = utTotal.bs >= 0 ? [37, 99, 235] : [220, 38, 38];
                }
            }
        });

        doc.save(`Hoja_Diaria_Reporte_General_${fileNameDate}.pdf`);
    };

    const renderSummary = (summary: Summary) => (
        <div className="bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-4 shadow-sm w-full md:w-80 flex-shrink-0 text-gray-800 dark:text-gray-200">
            <h3 className="text-lg font-bold text-gray-700 dark:text-gray-300 mb-4 border-b dark:border-gray-700 pb-2">Resumen</h3>
            {Object.keys(summary).length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 italic">No hay datos.</p>
            ) : (
                <ul className="space-y-3">
                    {Object.entries(summary).map(([method, totals], idx) => (
                        <li key={idx} className="flex flex-col bg-white dark:bg-gray-700 p-3 rounded border border-gray-100 dark:border-gray-600 shadow-sm">
                            <span className="font-semibold text-gray-800 dark:text-gray-200 mb-1">{method}</span>
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-600 dark:text-gray-300">Bs: <span className="font-bold text-blue-600 dark:text-blue-400">{formatNumber(totals.Bs)}</span></span>
                                <span className="text-gray-600 dark:text-gray-300">Sus: <span className="font-bold text-green-600 dark:text-green-400">{formatNumber(totals.Sus)}</span></span>
                            </div>
                        </li>
                    ))}
                    <li className="pt-2 mt-2 border-t dark:border-gray-600 flex flex-col">
                        <span className="font-bold text-gray-900 dark:text-white">Total General</span>
                        <div className="flex justify-between text-sm">
                            <span className="text-gray-800 dark:text-gray-300">Bs: {formatNumber(Object.values(summary).reduce((acc, v) => acc + v.Bs, 0))}</span>
                            <span className="text-gray-800 dark:text-gray-300">Sus: {formatNumber(Object.values(summary).reduce((acc, v) => acc + v.Sus, 0))}</span>
                        </div>
                    </li>
                </ul>
            )}
        </div>
    );

    const renderTableWithSummary = (
        columns: { header: string, accessor: (row: any) => React.ReactNode }[],
        data: any[],
        type: 'ingreso' | 'egreso' | 'doctor' | 'laboratorio' | 'pedido' | 'gasto'
    ) => {
        const summary = calculateSummary(data, type);
        const total = data.length;
        const totalPages = Math.ceil(total / itemsPerPage);
        const startIndex = (currentPage - 1) * itemsPerPage;
        const paginatedData = data.slice(startIndex, startIndex + itemsPerPage);

        return (
            <div className="flex flex-col gap-4">
                <div className="mb-2 text-sm text-gray-500 dark:text-gray-400">
                    Mostrando {total === 0 ? 0 : startIndex + 1} - {Math.min(currentPage * itemsPerPage, total)} de {total} registros
                </div>
                <div className="flex flex-col lg:flex-row gap-6">
                    <div className="flex-grow overflow-x-auto">
                        <table className="min-w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-sm rounded-lg">
                            <thead>
                                <tr className="bg-blue-600 dark:bg-blue-900/50 text-white uppercase text-sm leading-normal">
                                    {columns.map((col, idx) => (
                                        <th key={idx} className="p-3 text-left text-xs font-semibold text-white uppercase tracking-wider">{col.header}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="text-gray-600 dark:text-gray-300 text-sm font-light">
                                {paginatedData.length === 0 ? (
                                    <tr>
                                        <td colSpan={columns.length} className="py-3 px-6 text-center italic text-gray-400 dark:text-gray-500">No hay registros para esta {searchMode === 'single' ? 'fecha' : 'rango'}.</td>
                                    </tr>
                                ) : (
                                    paginatedData.map((row, idx) => (
                                        <tr key={idx} className="border-b border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                                            {columns.map((col, colIdx) => (
                                                <td key={colIdx} className="p-3 text-gray-800 dark:text-gray-300 font-medium whitespace-nowrap">
                                                    {col.accessor(row)}
                                                </td>
                                            ))}
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                        
                        <div className="no-print">
                            <Pagination 
                                currentPage={currentPage} 
                                totalPages={totalPages} 
                                onPageChange={(page) => setCurrentPage(page)} 
                            />
                        </div>
                    </div>
                    {renderSummary(summary)}
                </div>
            </div>
        );
    };

    const renderContent = () => {
        const getDateColumn = () => searchMode === 'range'
            ? [{
                header: 'Fecha',
                accessor: (r: any) => formatDate(r.fecha)
            }]
            : [];

        switch (activeTab) {
            case 0: // Ingresos
                return renderTableWithSummary([
                    ...getDateColumn(),
                    { header: 'Paciente', accessor: r => [r.paciente?.nombre, r.paciente?.paterno, r.paciente?.materno].filter(Boolean).join(' ') || '-' },
                    { header: 'Plan de Trat.', accessor: r => r.proforma?.numero || (r.observaciones?.includes('Venta de productos') ? 'VENTA COMERCIAL' : 'Generales') },
                    { 
                        header: 'Tratamientos', 
                        accessor: r => {
                            if (r.observaciones?.includes('Venta de productos')) {
                                return <span className="text-blue-600 font-bold text-[10px]">PRODUCTOS COMERCIALES</span>;
                            }
                            if (!r.proforma?.historiaClinica) return '-';
                            
                            const getCoveredTreatmentsForPaymentLocal = (r: any) => {
                                if (!r.proforma || !r.proforma.historiaClinica || r.proforma.historiaClinica.length === 0) return [];
                                
            if (r.historiaClinicaId || (r.tratamientosIds && r.tratamientosIds.length > 0)) {
                let ids: string[] = [];
                if (r.historiaClinicaId) ids.push(String(r.historiaClinicaId));

                if (Array.isArray(r.tratamientosIds)) {
                    ids = [...ids, ...r.tratamientosIds.map(String)];
                } else if (typeof r.tratamientosIds === 'string') {
                    ids = [...ids, ...r.tratamientosIds.split(',')];
                }

                if (ids.length > 0) {
                    return r.proforma.historiaClinica.filter((h: any) => ids.includes(String(h.id)));
                }
            }

                                const tratamientosPlan = r.proforma.historiaClinica;
                                const allPagos = r.proforma.pagos || [r];

                                let discountFactor = 1;
                                if (Number(r.proforma.sub_total) > 0) {
                                    discountFactor = Number(r.proforma.total) / Number(r.proforma.sub_total);
                                }

                                const sortedPagos = [...allPagos].sort((a: any, b: any) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime() || a.id - b.id);
                                const sortedTreatments = [...tratamientosPlan].sort((a: any, b: any) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime() || a.id - b.id);

                                // Capacity heuristic based on price for legacy payments
                                const capacities = sortedTreatments.map((t: any) => Number(t.precio) * discountFactor);

                                let tratIndex = 0;

                                for (const p of sortedPagos) {
                                    let pAmount = Number(p.monto);
                                    const thisPaymentCovers: any[] = [];

                                    while (pAmount > 0.01 && tratIndex < sortedTreatments.length) {
                                        if (capacities[tratIndex] > 0.01) {
                                            const filled = Math.min(pAmount, capacities[tratIndex]);
                                            capacities[tratIndex] -= filled;
                                            pAmount -= filled;
                                            thisPaymentCovers.push(sortedTreatments[tratIndex]);
                                        }
                                        
                                        if (capacities[tratIndex] <= 0.01) {
                                            tratIndex++;
                                        }
                                    }

                                    if (p.id === r.id) {
                                        return Array.from(new Set(thisPaymentCovers));
                                    }
                                }
                                return r.proforma.historiaClinica.filter((h: any) => Number(h.cancelado) > 0);
                            };

                            const coveredItems = getCoveredTreatmentsForPaymentLocal(r);
                            if (coveredItems.length === 0) return '-';
                            return (
                                <div className="flex flex-col gap-0.5 text-[9px] leading-tight py-1">
                                    {coveredItems.map((h: any, i: number) => (
                                        <div key={i} className="whitespace-nowrap">
                                            • {h.tratamiento}{h.pieza ? ` (Pz. ${h.pieza})` : ''}
                                        </div>
                                    ))}
                                </div>
                            );
                        }
                    },
                    {
                        header: 'Desc.',
                        accessor: r => (
                            <span className="text-red-600 dark:text-red-400 font-semibold">
                                {Number(r.descuento) > 0 ? formatMoney(Number(r.descuento), r.moneda) : '-'}
                            </span>
                        )
                    },
                    {
                        header: 'Monto Pago',
                        accessor: r => {
                            const isDollar = r.moneda === 'Dólares';
                            return (
                                <span className="font-bold text-green-600 dark:text-green-400">
                                    {formatMoney(Number(r.monto), r.moneda)}
                                    {isDollar && r.tc && ` (TC. ${formatNumber(Number(r.tc))})`}
                                </span>
                            );
                        }
                    },
                    {
                        header: 'Forma Pago',
                        accessor: r => {
                            const method = r.formaPagoRel?.forma_pago || 'N/A';
                            // Show Bank for Tarjeta
                            if (method.toLowerCase() === 'tarjeta' && r.comisionTarjeta?.redBanco) {
                                return `${method} (${r.comisionTarjeta.redBanco})`;
                            }
                            return method;
                        }
                    },
                    { header: 'Observaciones', accessor: r => r.observaciones || '-' },
                ], ingresos, 'ingreso');
            case 1: // Otros Ingresos
                return renderTableWithSummary([
                    ...getDateColumn(),
                    { header: 'Detalle', accessor: r => r.detalle },
                    { header: 'Monto', accessor: r => <span className="font-bold text-green-600 dark:text-green-400">{formatMoney(Number(r.monto), r.moneda)}</span> },
                    { header: 'Forma Pago', accessor: r => r.formaPago?.forma_pago || 'N/A' },
                ], otrosIngresos, 'egreso');
            case 2: // Egresos Diarios
                return renderTableWithSummary([
                    ...getDateColumn(),
                    { header: 'Detalle', accessor: r => r.detalle },
                    { header: 'Monto', accessor: r => <span className="font-bold text-red-600 dark:text-red-400">{formatMoney(Number(r.monto), r.moneda)}</span> },
                    { header: 'Forma Pago', accessor: r => r.formaPago?.forma_pago || 'N/A' },
                ], egresos, 'egreso');
            case 3: // Pagos Doctores
                return renderTableWithSummary([
                    ...getDateColumn(),
                    { header: 'Doctor', accessor: r => `Dr. ${[r.doctor?.nombre, r.doctor?.paterno, r.doctor?.materno].filter(Boolean).join(' ')}` },
                    { 
                        header: 'Pacientes / Tratamientos', 
                        accessor: r => {
                            if (!r.detalles || r.detalles.length === 0) return '-';
                            return (
                                <div className="flex flex-col gap-0.5 text-[9px] leading-tight py-1">
                                    {r.detalles.map((d: any, i: number) => (
                                        <div key={i} className="whitespace-nowrap">
                                            • <span className="font-bold">{[d.historiaClinica?.paciente?.nombre, d.historiaClinica?.paciente?.paterno].filter(Boolean).join(' ')}</span>: {d.historiaClinica?.tratamiento}
                                        </div>
                                    ))}
                                </div>
                            );
                        }
                    },
                    { header: 'Monto Total', accessor: r => <span className="font-bold text-red-600 dark:text-red-400">{formatMoney(Number(r.total), r.moneda)}</span> },
                    { header: 'Forma Pago', accessor: r => r.formaPago?.forma_pago || 'N/A' },
                ], pagosDoctores, 'doctor');
            case 4: // Pagos Laboratorios
                return renderTableWithSummary([
                    ...getDateColumn(),
                    { header: 'Laboratorio', accessor: r => r.trabajoLaboratorio?.laboratorio?.laboratorio || '-' },
                    { header: 'Trabajo', accessor: r => r.trabajoLaboratorio?.precioLaboratorio?.detalle || '-' },
                    { header: 'Paciente', accessor: r => [r.trabajoLaboratorio?.paciente?.nombre, r.trabajoLaboratorio?.paciente?.paterno, r.trabajoLaboratorio?.paciente?.materno].filter(Boolean).join(' ') || '-' },
                    { header: 'Monto', accessor: r => <span className="font-bold text-red-600 dark:text-red-400">{formatMoney(Number(r.monto), r.moneda)}</span> },
                    { header: 'Forma Pago', accessor: r => r.formaPago?.forma_pago || '-' },
                ], pagosLaboratorios, 'laboratorio');
            case 5: // Pagos Pedidos
                return renderTableWithSummary([
                    ...getDateColumn(),
                    { header: 'Proveedor', accessor: r => r.pedido?.proveedor?.proveedor || '-' },
                    { header: 'Factura', accessor: r => r.factura || '-' },
                    { header: 'Recibo', accessor: r => r.recibo || '-' },
                    { header: 'Monto', accessor: r => <span className="font-bold text-red-600 dark:text-red-400">{formatMoney(Number(r.monto), 'Bolivianos')}</span> },
                    { header: 'Forma Pago', accessor: r => r.forma_pago || '-' },
                ], pagosPedidos, 'pedido');
            case 6: // Gastos Fijos
                return renderTableWithSummary([
                    ...getDateColumn(),
                    { header: 'Gasto', accessor: r => r.gastoFijo?.gasto_fijo || '-' },
                    { header: 'Monto', accessor: r => <span className="font-bold text-red-600 dark:text-red-400">{formatMoney(Number(r.monto), r.moneda)}</span> },
                    { header: 'Forma Pago', accessor: r => r.formaPago?.forma_pago || '-' },
                    { header: 'Observaciones', accessor: r => r.observaciones || '-' },
                ], pagosGastosFijos, 'gasto');
            default:
                return null;
        }
    };


    const currentTotals = calculateAllTotals(ingresos, egresos, pagosDoctores, pagosLaboratorios, pagosPedidos, pagosGastosFijos, otrosIngresos);

    return (
        <div className="p-3 sm:p-6 min-h-screen bg-gray-50 dark:bg-gray-800 flex flex-col text-gray-800 dark:text-white">
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-6 no-print gap-4">
                <div className="flex flex-col w-full lg:w-auto">
                    <div className="flex items-center justify-between lg:justify-start gap-3">
                        <h1 className="text-2xl sm:text-3xl font-bold text-gray-800 dark:text-white flex items-center gap-2 sm:gap-3">
                            <FileText className="text-blue-600 flex-shrink-0" size={28} />
                            <span>Hoja Diaria</span>
                        </h1>
                        <button
                            onClick={() => setShowManual(true)}
                            className="bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 p-1.5 rounded-full flex items-center justify-center w-[28px] h-[28px] text-xs text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                            title="Ayuda / Manual"
                        >
                            ?
                        </button>
                    </div>
                    <p className="text-gray-500 dark:text-gray-400 text-xs sm:text-sm mt-1">Resumen diario de movimientos financieros</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-start lg:justify-end">
                    <div className="w-full sm:w-auto text-sm sm:text-base font-semibold text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-750 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm flex items-center justify-between sm:justify-start gap-2 mb-1 sm:mb-0">
                        <span className="text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400 font-bold">
                            {searchMode === 'single' ? 'Fecha:' : 'Rango:'}
                        </span>
                        <span className="text-blue-600 dark:text-blue-400 font-bold">
                            {searchMode === 'single' ? formatDate(selectedDate) : `${formatDate(rangeStart)} al ${formatDate(rangeEnd)}`}
                        </span>
                    </div>

                    <button
                        onClick={handleExportTabPDF}
                        className="bg-red-600 hover:bg-red-700 text-white font-semibold py-2 px-3 sm:px-3.5 rounded-lg flex items-center justify-center shadow-md transition-all transform hover:-translate-y-0.5 gap-1.5 text-xs sm:text-sm"
                        title="Exportar Pestaña Actual a PDF"
                    >
                        <FileText size={16} />
                        <span>PDF</span>
                    </button>
                    <button
                        onClick={handleExportGeneralPDF}
                        className="bg-rose-700 hover:bg-rose-800 text-white font-semibold py-2 px-3 sm:px-3.5 rounded-lg flex items-center justify-center shadow-md transition-all transform hover:-translate-y-0.5 gap-1.5 text-xs sm:text-sm"
                        title="Exportar Reporte General a PDF"
                    >
                        <FileText size={16} />
                        <span>PDF General</span>
                    </button>
                    <button
                        onClick={handlePrint}
                        className="bg-purple-600 hover:bg-purple-700 text-white font-semibold py-2 px-3 sm:px-3.5 rounded-lg flex items-center justify-center shadow-md transition-all transform hover:-translate-y-0.5 gap-1.5 text-xs sm:text-sm"
                        title="Imprimir Pestaña Actual"
                    >
                        <Printer size={16} />
                        <span>Imprimir</span>
                    </button>
                    <button
                        onClick={handlePrintGeneral}
                        className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-3 sm:px-3.5 rounded-lg flex items-center justify-center shadow-md transition-all transform hover:-translate-y-0.5 gap-1.5 text-xs sm:text-sm"
                        title="Imprimir Reporte General"
                    >
                        <FileText size={16} />
                        <span>Rep. General</span>
                    </button>
                    {canCrucePagos && searchMode === 'single' && (
                        <button
                            onClick={handleCrucePagos}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-3 sm:px-3.5 rounded-lg flex items-center justify-center shadow-md transition-all transform hover:-translate-y-0.5 gap-1.5 text-xs sm:text-sm"
                            title="Cruce Pagos Tablet"
                        >
                            <Tablet size={16} />
                            <span>Cruce Pagos</span>
                        </button>
                    )}
                    {canCerrarCaja && searchMode === 'single' && (
                        <button
                            onClick={handleCerrarCaja}
                            disabled={!!(clinicaActual?.fecha_cierre_caja && selectedDate <= clinicaActual.fecha_cierre_caja)}
                            className={`font-semibold py-2 px-3 sm:px-3.5 rounded-lg flex items-center justify-center shadow-md transition-all transform hover:-translate-y-0.5 gap-1.5 text-xs sm:text-sm ${clinicaActual?.fecha_cierre_caja && selectedDate <= clinicaActual.fecha_cierre_caja ? 'bg-gray-400 dark:bg-gray-600 text-gray-200 cursor-not-allowed opacity-75' : 'bg-red-600 hover:bg-red-700 text-white'}`}
                            title={clinicaActual?.fecha_cierre_caja && selectedDate <= clinicaActual.fecha_cierre_caja ? "Caja Cerrada" : "Cerrar Caja"}
                        >
                            <Lock size={16} />
                            <span>{clinicaActual?.fecha_cierre_caja && selectedDate <= clinicaActual.fecha_cierre_caja ? 'Cerrada' : 'Cerrar Caja'}</span>
                        </button>
                    )}
                </div>
            </div>

            <div className="mb-6">
                {/* Tabs Navigation */}
                <div className="no-print flex overflow-x-auto border-b border-gray-200 dark:border-gray-600 mb-5 bg-white dark:bg-gray-800 rounded-t-lg pt-2 px-2 gap-1 scrollbar-thin">
                    {tabs.map((tab, idx) => (
                        <div
                            key={idx}
                            onClick={() => setActiveTab(idx)}
                            className={`px-3 sm:px-5 py-2.5 cursor-pointer border-b-4 flex items-center gap-2 transition-all duration-200 text-sm sm:text-base whitespace-nowrap flex-shrink-0 ${activeTab === idx
                                ? 'border-blue-500 text-blue-500 font-bold dark:border-blue-400 dark:text-blue-400'
                                : 'border-transparent text-gray-600 dark:text-gray-400 font-normal hover:text-blue-500 dark:hover:text-blue-300'
                                }`}
                        >
                            {tab.icon}
                            {tab.label}
                        </div>
                    ))}
                </div>
            </div>

            <div className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow-md mb-8 flex-grow overflow-hidden" id="printable-section">
                {loading ? (
                    <div className="flex justify-center items-center h-64">
                        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 dark:border-blue-400"></div>
                    </div>
                ) : (
                    renderContent()
                )}
            </div>

            {/* Bottom Section: Calendar + Range Search */}
            <div className="flex flex-col md:flex-row items-stretch justify-center mt-auto gap-6">

                {/* 1. Calendar (Single Date) */}
                <div className="bg-white dark:bg-gray-800 p-4 rounded-lg shadow-md w-full md:w-[350px]">
                    <h3 className="text-lg font-semibold text-gray-700 dark:text-white mb-4 text-center">Seleccionar Fecha</h3>
                    <div className="flex justify-center calendar-container">
                        <Calendar
                            onChange={handleCalendarChange}
                            value={calendarValue}
                            locale="es-ES"
                        />
                    </div>
                </div>

                {/* 2. Range Search (Right Side) */}
                <div className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow-md flex flex-col justify-center w-full md:w-[350px]">
                    <h3 className="text-lg font-semibold text-gray-700 dark:text-white mb-4 border-b dark:border-gray-700 pb-2">Búsqueda por Rango</h3>

                    <div className="flex flex-col gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Fecha Inicio</label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-gray-600 dark:text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                    </svg>
                                </div>
                                <input
                                    type="date"
                                    className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 dark:focus:ring-blue-400"
                                    value={rangeStart}
                                    onChange={(e) => setRangeStart(e.target.value)}
                                />
                            </div>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Fecha Fin</label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-gray-600 dark:text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                    </svg>
                                </div>
                                <input
                                    type="date"
                                    className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 dark:focus:ring-blue-400"
                                    value={rangeEnd}
                                    onChange={(e) => setRangeEnd(e.target.value)}
                                />
                            </div>
                        </div>
                        <button
                            onClick={handleRangeSearch}
                            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-4 rounded-lg shadow-md transition-all transform hover:-translate-y-0.5 mt-2 flex items-center justify-center gap-2"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                            Buscar por Rango
                        </button>

                        {(searchMode === 'range' || rangeStart || rangeEnd) && (
                            <button
                                onClick={handleClearRange}
                                className="w-full bg-gray-500 hover:bg-gray-600 text-white font-semibold py-2 px-4 rounded-lg shadow-md transition-all transform hover:-translate-y-0.5 mt-1 flex items-center justify-center gap-2"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                                Limpiar / Cancelar
                            </button>
                        )}
                    </div>
                </div>

                {/* 3. Utilidad Card & Chart */}
                <div className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow-md flex flex-col w-full md:w-[400px]">
                    <h3 className="text-lg font-semibold text-gray-700 dark:text-white mb-4 border-b dark:border-gray-700 pb-2">Resumen de Utilidad</h3>
                    <div className="flex flex-col gap-2 flex-grow">
                        <div className="bg-gray-50 dark:bg-gray-700/50 p-2 rounded">
                            <div className="flex justify-between items-center mb-1">
                                <span className="text-sm font-bold text-gray-700 dark:text-gray-200">Ingresos:</span>
                                <div className="flex flex-col text-right">
                                    <span className="font-bold text-green-600 dark:text-green-400">{formatNumber(currentTotals.ingresos.bs)} Bs</span>
                                    <span className="text-xs text-green-500">{formatNumber(currentTotals.ingresos.sus)} $us</span>
                                </div>
                            </div>
                            <div className="border-t border-gray-200 dark:border-gray-600 mt-1 pt-1 space-y-1">
                                {Object.entries(currentTotals.ingresos.breakdown || {}).map(([method, val]: any) => (
                                    <div key={method} className="flex justify-between text-[10px] text-gray-500 dark:text-gray-400">
                                        <span>• {method}</span>
                                        <span>
                                            {val.bs > 0 && `${formatNumber(val.bs)} Bs`}
                                            {val.bs > 0 && val.sus > 0 && ' / '}
                                            {val.sus > 0 && `${formatNumber(val.sus)} $us`}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="bg-gray-50 dark:bg-gray-700/50 p-2 rounded">
                            <div className="flex justify-between items-center mb-1">
                                <span className="text-sm font-bold text-gray-700 dark:text-gray-200">Egresos:</span>
                                <div className="flex flex-col text-right">
                                    <span className="font-bold text-red-600 dark:text-red-400">{formatNumber(currentTotals.egresos.bs)} Bs</span>
                                    <span className="text-xs text-red-500">{formatNumber(currentTotals.egresos.sus)} $us</span>
                                </div>
                            </div>
                            <div className="border-t border-gray-200 dark:border-gray-600 mt-1 pt-1 space-y-1">
                                {Object.entries(currentTotals.egresos.breakdown || {}).map(([method, val]: any) => (
                                    <div key={method} className="flex justify-between text-[10px] text-gray-500 dark:text-gray-400">
                                        <span>• {method}</span>
                                        <span>
                                            {val.bs > 0 && `${formatNumber(val.bs)} Bs`}
                                            {val.bs > 0 && val.sus > 0 && ' / '}
                                            {val.sus > 0 && `${formatNumber(val.sus)} $us`}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="border-t-2 dark:border-gray-600 pt-2">
                            <div className="flex justify-between items-center font-bold">
                                <span className="text-sm text-gray-800 dark:text-gray-200">Utilidad Neta:</span>
                                <div className="flex flex-col text-right">
                                    <span className={currentTotals.utilidad.bs >= 0 ? "text-blue-600 dark:text-blue-400" : "text-red-500"}>{formatNumber(currentTotals.utilidad.bs)} Bs</span>
                                    <span className={`text-xs ${currentTotals.utilidad.sus >= 0 ? "text-blue-500" : "text-red-400"}`}>{formatNumber(currentTotals.utilidad.sus)} $us</span>
                                </div>
                            </div>
                            <div className="mt-1 space-y-1">
                                {Object.entries(currentTotals.utilidad.breakdown || {}).map(([method, val]: any) => (
                                    <div key={method} className="flex justify-between text-[10px] text-gray-500 dark:text-gray-400">
                                        <span>• {method}</span>
                                        <span className={val.bs >= 0 ? "text-blue-500" : "text-red-400"}>
                                            {val.bs !== 0 && `${formatNumber(val.bs)} Bs`}
                                            {val.bs !== 0 && val.sus !== 0 && ' / '}
                                            {val.sus !== 0 && `${formatNumber(val.sus)} $us`}
                                            {val.bs === 0 && val.sus === 0 && '0,00 Bs'}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Chart */}
                        {prevTotals && (
                            <div className="mt-4 pt-4 border-t dark:border-gray-700 flex-grow" style={{ height: 120 }}>
                                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1 text-center">Comparación con {searchMode === 'single' ? 'Día Anterior' : 'Período Anterior'} (Bs)</p>
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={[
                                        { name: 'Anterior', Utilidad: prevTotals.utilidad.bs },
                                        { name: 'Actual', Utilidad: currentTotals.utilidad.bs }
                                    ]}>
                                        <XAxis dataKey="name" fontSize={10} tick={{ fill: '#888' }} />
                                        <Tooltip 
                                            contentStyle={{ backgroundColor: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: 4, padding: 4, fontSize: 10 }}
                                            formatter={(value: any) => [`${formatNumber(Number(value))} Bs`, 'Utilidad']}
                                        />
                                        <Bar dataKey="Utilidad" fill="#3b82f6" radius={[4, 4, 0, 0]}>
                                            {
                                                [0, 1].map((_, index) => (
                                                    <Cell key={`cell-${index}`} fill={index === 1 ? (currentTotals.utilidad.bs >= 0 ? '#10b981' : '#ef4444') : '#9ca3af'} />
                                                ))
                                            }
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </div>
                </div>

            </div>

            <style>{`
                .react-calendar { 
                    border: none; 
                    font-family: inherit;
                    width: 100%;
                    color: inherit;
                    background-color: transparent;
                }
                .react-calendar__navigation button {
                    min-width: 44px;
                    background: none;
                }
                .react-calendar__navigation__label {
                    font-weight: bold;
                }
                
                /* Dark Mode Styles for Calendar */
                .dark .calendar-container .react-calendar {
                    background-color: #1f2937; /* gray-800 */
                    color: white;
                }
                .dark .calendar-container .react-calendar__navigation button {
                    color: white;
                }
                .dark .calendar-container .react-calendar__navigation button:enabled:hover,
                .dark .calendar-container .react-calendar__navigation button:enabled:focus {
                    background-color: #374151; /* gray-700 */
                }
                .dark .calendar-container .react-calendar__month-view__days__day {
                    color: #d1d5db; /* gray-300 */
                }
                .dark .calendar-container .react-calendar__month-view__days__day--weekend {
                    color: #f87171; /* red-400 */
                }
                .dark .calendar-container .react-calendar__month-view__days__day--neighboringMonth {
                    color: #6b7280; /* gray-500 */
                }
                .dark .calendar-container .react-calendar__tile:enabled:hover,
                .dark .calendar-container .react-calendar__tile:enabled:focus {
                    background-color: #374151; /* gray-700 */
                }
                .dark .calendar-container .react-calendar__tile--now {
                    background: #eab308; /* yellow-500 */
                    color: black;
                }
                .dark .calendar-container .react-calendar__tile--now:enabled:hover,
                .dark .calendar-container .react-calendar__tile--now:enabled:focus {
                    background: #ca8a04; /* yellow-600 */
                }
                .dark .calendar-container .react-calendar__tile--active {
                    background: #2563eb; /* blue-600 */
                    color: white;
                }
                .dark .calendar-container .react-calendar__tile--active:enabled:hover,
                .dark .calendar-container .react-calendar__tile--active:enabled:focus {
                    background: #1d4ed8; /* blue-700 */
                }
                
                @media print {
                    .no-print {
                        display: none !important;
                    }
                    body {
                        background-color: white !important;
                        color: black !important;
                    }
                    #printable-section {
                        box-shadow: none !important;
                        position: static !important;
                        width: 100% !important;
                        overflow: visible !important;
                    }
                     table {
                        width: 100% !important;
                        border-collapse: collapse !important;
                    }
                    th, td {
                        border: 1px solid #ddd !important;
                        padding: 8px !important;
                        color: black !important;
                    }
                    .bg-blue-100 { /* Tailwind classes might not print background colors by default in browsers without settings */
                        background-color: #dbeafe !important;
                        -webkit-print-color-adjust: exact;
                    }
                }
            `}</style>
            {/* Manual Modal */}
            <ManualModal
                isOpen={showManual}
                onClose={() => setShowManual(false)}
                title="Manual de Usuario - Hoja Diaria"
                sections={manualSections}
            />
        </div>
    );
};

export default HojaDiaria;
