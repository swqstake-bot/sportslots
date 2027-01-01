import { useCallback, useEffect, useState } from 'react'
import { useT } from '../../../../i18n/useT'
import { readStorageJson, writeStorageJson } from '../../utils/storageRegistry'

const CHANNEL_KEY = 'slotbot_telegram_channel_v1'

/** Anmeldung bei Telegram und Mitlesen eines Kanals. */
export function TelegramAccount({ listening, onListening, onMessage }) {
  const t = useT()
  const api = window.electronAPI
  const [apiId, setApiId] = useState('')
  const [apiHash, setApiHash] = useState('')
  const [phone, setPhone] = useState('')
  const [channel, setChannel] = useState(() => readStorageJson(CHANNEL_KEY, ''))
  const [signedIn, setSignedIn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lastMessage, setLastMessage] = useState('')
  /** Womit Telegram die Anmeldung bestätigt haben will: { kind: 'code' | 'password', hint } */
  const [ask, setAsk] = useState(null)
  const [answer, setAnswer] = useState('')

  const refresh = useCallback(async () => {
    const status = await api?.invoke?.('telegram-status').catch(() => null)
    setSignedIn(Boolean(status?.authorized))
    if (status?.listening) onListening(true)
  }, [api, onListening])

  useEffect(() => {
    if (!api?.invoke) return
    let gone = false
    api.invoke('telegram-config-get').then((config) => {
      if (gone || !config) return
      setApiId(config.apiId != null ? String(config.apiId) : '')
      setApiHash(config.apiHash || '')
      void refresh()
    }, () => {})
    return () => {
      gone = true
    }
  }, [api, refresh])

  useEffect(() => {
    if (!api?.on) return
    const offs = [
      api.on('telegram-auth-needs-code', (payload) => setAsk({ kind: 'code', hint: payload?.isCodeViaApp ? t('Der Code steht in deiner Telegram-App.', 'The code is in your Telegram app.') : t('Der Code kommt per SMS.', 'The code arrives by SMS.') })),
      api.on('telegram-auth-needs-password', (payload) => setAsk({ kind: 'password', hint: payload?.hint ? t(`Dein Hinweis: ${payload.hint}`, `Your hint: ${payload.hint}`) : '' })),
      api.on('telegram-live-message', (payload) => {
        const text = String(payload?.text || '').trim()
        if (!text) return
        setLastMessage(text)
        onMessage(text, payload?.id != null ? String(payload.id) : `t${Date.now()}`)
      }),
    ]
    return () => offs.forEach((off) => off?.())
  }, [api, onMessage, t])

  const run = async (action) => {
    setError('')
    setBusy(true)
    try {
      const result = await action()
      if (result && result.ok === false) setError(result.error || t('Telegram hat abgelehnt.', 'Telegram declined.'))
      return Boolean(result?.ok)
    } catch (e) {
      setError(e?.message || String(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  const login = (e) => {
    e.preventDefault()
    void run(async () => {
      try {
        return await api.invoke('telegram-login', { phone: phone.trim(), apiId: parseInt(apiId, 10), apiHash: apiHash.trim() })
      } finally {
        setAsk(null)
        setAnswer('')
        void refresh()
      }
    })
  }
  const logout = () => run(async () => {
    await api.invoke('telegram-listen-stop')
    onListening(false)
    const result = await api.invoke('telegram-logout')
    setSignedIn(false)
    return result
  })
  const listen = (e) => {
    e.preventDefault()
    void run(async () => {
      if (listening) {
        await api.invoke('telegram-listen-stop')
        onListening(false)
        return { ok: true }
      }
      writeStorageJson(CHANNEL_KEY, channel.trim())
      const result = await api.invoke('telegram-listen-start', { channel: channel.trim() })
      onListening(Boolean(result?.ok))
      return result
    })
  }
  const confirm = (e) => {
    e.preventDefault()
    void api.invoke(ask.kind === 'code' ? 'telegram-submit-auth-code' : 'telegram-submit-auth-password', answer)
    setAsk(null)
    setAnswer('')
  }

  if (!api?.invoke) return null
  return (
    <section className="kit-panel">
      <div className="kit-head">
        <h2>{t('Kanal mitlesen', 'Follow a channel')}{listening && <small>{t('aktiv', 'active')}</small>}</h2>
        {signedIn && <button type="button" className="pult-btn is-quiet" disabled={busy} onClick={logout}>{t('Von Telegram abmelden', 'Sign out of Telegram')}</button>}
      </div>
      {error && <p className="kit-alert">{error}</p>}
      {signedIn ? (
        <form className="kit-bar" onSubmit={listen}>
          <input type="search" value={channel} disabled={listening} placeholder={t('@kanal', '@channel')} aria-label={t('Name des Kanals', 'Channel name')} onChange={(e) => setChannel(e.target.value)} />
          <button type="submit" className="pult-btn is-quiet" disabled={busy || (!listening && !channel.trim())}>{listening ? t('Mitlesen beenden', 'Stop following') : t('Mitlesen', 'Follow')}</button>
        </form>
      ) : (
        <form className="kit-form" onSubmit={login}>
          <p className="kit-note">{t('API-ID und API-Hash bekommst du auf my.telegram.org. Beides bleibt auf diesem Rechner.', 'You get the API ID and API hash on my.telegram.org. Both stay on this computer.')}</p>
          <label className="pult-set-field"><span>API-ID</span><input type="text" inputMode="numeric" value={apiId} onChange={(e) => setApiId(e.target.value)} /></label>
          <label className="pult-set-field"><span>API-Hash</span><input type="password" value={apiHash} onChange={(e) => setApiHash(e.target.value)} /></label>
          <label className="pult-set-field"><span>{t('Telefonnummer', 'Phone number')}</span><input type="tel" value={phone} placeholder="+49…" onChange={(e) => setPhone(e.target.value)} /></label>
          <button type="submit" className="pult-btn is-primary" disabled={busy || !apiId.trim() || !apiHash.trim() || !phone.trim()}>{busy ? t('Warte auf Telegram', 'Waiting for Telegram') : t('Bei Telegram anmelden', 'Sign in to Telegram')}</button>
        </form>
      )}
      {ask && (
        <form className="kit-go" onSubmit={confirm}>
          <input type={ask.kind === 'code' ? 'text' : 'password'} autoFocus value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={ask.kind === 'code' ? 'Code' : t('Passwort', 'Password')} aria-label={ask.kind === 'code' ? t('Anmeldecode', 'Sign-in code') : t('Passwort der Bestätigung in zwei Schritten', 'Two-step verification password')} />
          <button type="submit" className="pult-btn is-primary" disabled={!answer.trim()}>{t('Bestätigen', 'Confirm')}</button>
          {ask.hint && <span className="kit-note">{ask.hint}</span>}
        </form>
      )}
      {lastMessage && <p className="kit-note">{t('Letzte Nachricht', 'Latest message')}: {lastMessage.length > 200 ? `${lastMessage.slice(0, 200)}…` : lastMessage}</p>}
    </section>
  )
}
