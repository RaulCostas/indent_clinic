import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { RefreshCw, X } from 'lucide-react';

const CHECK_INTERVAL_MS = 60 * 1000; // Revisar cada 60 segundos
const FOCUS_THROTTLE_MS = 10 * 1000; // Evitar consultas repetidas al cambiar rápido de pestaña
const SNOOZE_MS = 10 * 60 * 1000; // Si el usuario elige "Más tarde", volver a avisar en 10 minutos

/**
 * Detecta en segundo plano si se publicó una nueva compilación (/version.json)
 * y muestra un aviso flotante no intrusivo con el botón "Actualizar ahora",
 * sin recargar la página por sorpresa ni interrumpir el trabajo del usuario.
 */
export const AutoUpdateWatcher: React.FC = () => {
    const location = useLocation();
    const [availableVersion, setAvailableVersion] = useState<string | null>(() => {
        if (!import.meta.env.PROD) {
            try {
                const params = new URLSearchParams(window.location.search);
                if (params.get('preview_update') === '1') {
                    return 'preview-local';
                }
            } catch {
                // Ignorar
            }
        }
        return null;
    });
    const [isDismissed, setIsDismissed] = useState(false);
    const [isUpdating, setIsUpdating] = useState(false);

    const isCheckingRef = useRef(false);
    const lastCheckTsRef = useRef(0);
    const snoozeUntilRef = useRef(0);
    const prevPathRef = useRef(location.pathname);

    const checkForUpdate = async (force = false) => {
        if (!import.meta.env.PROD || isCheckingRef.current || isUpdating) return;

        const now = Date.now();
        if (!force && now - lastCheckTsRef.current < FOCUS_THROTTLE_MS) return;

        isCheckingRef.current = true;
        lastCheckTsRef.current = now;

        try {
            const res = await fetch(`/version.json?t=${now}`, {
                cache: 'no-store',
                headers: {
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    Pragma: 'no-cache',
                },
            });

            if (!res.ok) return;
            const contentType = res.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) return;

            const data = await res.json();
            const serverVersion = data?.version ? String(data.version) : null;

            if (!serverVersion) return;

            if (serverVersion === __APP_VERSION__) {
                setAvailableVersion(null);
                setIsDismissed(false);
                return;
            }

            setAvailableVersion(serverVersion);
            if (Date.now() >= snoozeUntilRef.current) {
                setIsDismissed(false);
            }
        } catch {
            // Silencioso si no hay red o el servidor está reiniciando
        } finally {
            isCheckingRef.current = false;
        }
    };

    const handleUpdateNow = async () => {
        if (isUpdating) return;
        setIsUpdating(true);

        try {
            // Limpiar Cache Storage del navegador si existiera (con límite de tiempo para no retrasar)
            if ('caches' in window) {
                await Promise.race([
                    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))),
                    new Promise((resolve) => setTimeout(resolve, 1000)),
                ]);
            }
        } catch {
            // Ignorar errores de Cache Storage
        }

        // Navegar con ?_v=<version> para saltar por completo el caché HTTP de index.html (equivalente a Ctrl+F5)
        const targetVersion = availableVersion || String(Date.now());
        const url = new URL(window.location.href);
        url.searchParams.set('_v', targetVersion);
        window.location.replace(url.toString());
    };

    const handleRemindLater = () => {
        snoozeUntilRef.current = Date.now() + SNOOZE_MS;
        setIsDismissed(true);
    };

    // Al cambiar de pantalla, volver a comprobar si hay nueva versión
    useEffect(() => {
        if (prevPathRef.current !== location.pathname) {
            prevPathRef.current = location.pathname;
            checkForUpdate(true);
        }
    }, [location.pathname]);

    useEffect(() => {
        if (!import.meta.env.PROD) {
            const params = new URLSearchParams(window.location.search);
            if (params.get('preview_update') === '1') {
                setAvailableVersion('preview-local');
                setIsDismissed(false);
            }
            return;
        }

        // Comprobación inicial tras 3s
        const initialTimer = window.setTimeout(() => {
            checkForUpdate(true);
        }, 3000);

        // Comprobación periódica cada minuto
        const checkInterval = window.setInterval(() => {
            checkForUpdate(true);
        }, CHECK_INTERVAL_MS);

        // Comprobar al volver a la pestaña
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                checkForUpdate(false);
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.clearTimeout(initialTimer);
            window.clearInterval(checkInterval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, []);

    if (!availableVersion || isDismissed) return null;

    return (
        <div
            role="status"
            aria-live="polite"
            className="fixed inset-x-3 bottom-24 sm:inset-x-auto sm:bottom-24 sm:right-5 z-[9999] sm:w-full sm:max-w-sm bg-white dark:bg-gray-800 border-2 border-blue-500/50 dark:border-blue-400/50 text-gray-800 dark:text-gray-100 rounded-2xl shadow-2xl p-4 no-print"
        >
            <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                    <RefreshCw className={`w-5 h-5 ${isUpdating ? 'animate-spin' : ''}`} />
                </div>

                <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-bold text-gray-900 dark:text-white leading-tight">
                            Nueva actualización disponible
                        </h4>
                        {!isUpdating && (
                            <button
                                type="button"
                                onClick={handleRemindLater}
                                className="p-0.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded transition-colors cursor-pointer shrink-0"
                                title="Recordar más tarde"
                                aria-label="Cerrar aviso temporalmente"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>

                    <p className="text-xs text-gray-600 dark:text-gray-300 mt-1 leading-relaxed">
                        Hay mejoras y correcciones nuevas del sistema. Haz clic para aplicar los cambios.
                    </p>

                    <div className="flex flex-wrap items-center gap-2 mt-3">
                        <button
                            type="button"
                            onClick={handleUpdateNow}
                            disabled={isUpdating}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold active:scale-95 transition-all transform hover:-translate-y-0.5 shadow-md cursor-pointer disabled:opacity-60 disabled:transform-none"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${isUpdating ? 'animate-spin' : ''}`} />
                            {isUpdating ? 'Actualizando...' : 'Actualizar ahora'}
                        </button>
                        {!isUpdating && (
                            <button
                                type="button"
                                onClick={handleRemindLater}
                                className="px-2.5 py-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors cursor-pointer"
                            >
                                Más tarde
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default AutoUpdateWatcher;
