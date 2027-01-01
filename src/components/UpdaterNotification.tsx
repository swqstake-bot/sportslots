import { useState, useEffect, useRef } from 'react';
import { useT } from '../i18n/useT';
import { formatPercent } from './Pult/pultFormat';

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours

export function UpdaterNotification() {
    const t = useT();
    const [status, setStatus] = useState<'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'rate-limited'>('idle');
    const [progress, setProgress] = useState<number>(0);
    const [info, setInfo] = useState<any>(null);
    const [errorMsg, setErrorMsg] = useState<string>('');
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const triggerCheck = () => {
        const api = (window as any).electronAPI;
        if (api?.invoke) {
            api.invoke('check-for-updates').catch((err: unknown) => {
                console.warn('[Updater] check-for-updates failed:', err);
            });
        }
    };

    useEffect(() => {
        const api = (window as any).electronAPI;
        if (!api?.invoke || !api?.on) return;

        const unsubscribe = api.on('update-status', (data: any) => {
            if (data.status === 'rate-limited') {
                setStatus('idle');
                return;
            }
            setStatus(data.status);
            if (data.progress) setProgress(data.progress.percent ?? 0);
            if (data.info) setInfo(data.info);
            if (data.error) setErrorMsg(data.error);
        });

        // Delay first check — GitHub 429s if we hit the API right after install/download.
        const first = setTimeout(triggerCheck, 45_000);
        // Then check periodically so long-running sessions see new releases
        intervalRef.current = setInterval(triggerCheck, CHECK_INTERVAL_MS);

        return () => {
            clearTimeout(first);
            if (intervalRef.current) clearInterval(intervalRef.current);
            if (typeof unsubscribe === 'function') unsubscribe();
        };
    }, []);

    const handleRestart = () => {
        (window as any).electronAPI.invoke('quit-and-install');
    };
    
    const handleDownload = () => {
        (window as any).electronAPI.invoke('start-download');
        setStatus('downloading'); // Optimistic update
    };

    if (status === 'idle' || status === 'checking' || status === 'not-available' || status === 'rate-limited') return null;

    const retry = () => {
        setStatus('checking');
        setErrorMsg('');
        triggerCheck();
    };

    return (
        <section className="kit update-card" role="status">
            {status === 'available' && (
                <>
                    <h2>{t(`Version ${info?.version ?? ''} ist da`, `Version ${info?.version ?? ''} is available`)}</h2>
                    <p>{t(`Du hast ${window.electronAPI.version || '—'}. Laufende Bots laufen beim Laden weiter.`, `You have ${window.electronAPI.version || '—'}. Running bots keep going during the download.`)}</p>
                    <button type="button" className="pult-btn is-primary" onClick={handleDownload}>{t('Herunterladen', 'Download')}</button>
                </>
            )}
            {status === 'downloading' && (
                <>
                    <h2>{t('Update wird geladen', 'Downloading update')}</h2>
                    <progress max={100} value={progress} aria-label={t('Fortschritt', 'Progress')} />
                    <p>{formatPercent(Math.round(progress))}</p>
                </>
            )}
            {status === 'downloaded' && (
                <>
                    <h2>{t('Update ist bereit', 'Update is ready')}</h2>
                    <p>{t('Der Neustart beendet alle laufenden Bots.', 'Restarting stops all running bots.')}</p>
                    <button type="button" className="pult-btn is-primary" onClick={handleRestart}>{t('Neu starten und installieren', 'Restart and install')}</button>
                </>
            )}
            {status === 'error' && (
                <>
                    <h2>{t('Update hat nicht geklappt', 'Update failed')}</h2>
                    <p>{t('Kurz nach einer neuen Version ist das normal, weil sie noch hochgeladen wird. Versuch es in ein paar Minuten noch einmal.', 'This is normal shortly after a release, while it is still being uploaded. Try again in a few minutes.')}</p>
                    {errorMsg && <details><summary>{t('Meldung ansehen', 'Show message')}</summary><p>{errorMsg.slice(0, 300)}</p></details>}
                    <button type="button" className="pult-btn" onClick={retry}>{t('Noch einmal versuchen', 'Try again')}</button>
                </>
            )}
            {status !== 'downloading' && <button type="button" className="pult-btn is-quiet" onClick={() => setStatus('idle')}>{t('Später', 'Later')}</button>}
        </section>
    );
}
