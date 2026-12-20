import { useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import type { Preferences } from '../shared/model'
import { Segment, Modal, LayoutChoice, Trouble } from './ui'
import { call } from './api'

export function Appearance({
  prefs,
  set,
  close,
}: {
  prefs: Preferences
  set: (p: Preferences) => void
  close: () => void
}) {
  const [error, setError] = useState<unknown>()
  const [saving, setSaving] = useState(false)
  const choose = async (next: Preferences) => {
    setError(undefined)
    const panel = document.querySelector<HTMLElement>('main.reader')
    if (panel && prefs.layout !== next.layout) {
      const top = panel.getBoundingClientRect().top
      const marker = Array.from(
        panel.querySelectorAll<HTMLElement>(
          '[data-return],h1,h2,.message,.editor,.file-patch,.line-note',
        ),
      ).find((node) => node.getBoundingClientRect().bottom >= top && node.offsetHeight)
      if (marker) {
        const distance = marker.getBoundingClientRect().top - top
        requestAnimationFrame(() => {
          if (marker.isConnected)
            panel.scrollTop +=
              marker.getBoundingClientRect().top - panel.getBoundingClientRect().top - distance
        })
      }
    }
    set(next)
    setSaving(true)
    try {
      await call('appearance', next)
    } catch (e) {
      setError(e)
      set(prefs)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal title="Appearance" close={close} locked={saving}>
      <h3>Layout</h3>
      <Segment
        label="Layout"
        values={['Sheet', 'Index']}
        value={prefs.layout}
        className="layout-choice"
        onChange={(layout) => void choose({ ...prefs, layout })}
        render={(v) => <LayoutChoice value={v} current={v === prefs.layout} />}
      />
      <h3>Theme</h3>
      <Segment
        label="Theme"
        values={['System', 'Light', 'Dark']}
        value={prefs.theme}
        className="theme-choice"
        onChange={(theme) => void choose({ ...prefs, theme })}
        render={(v) => (
          <>
            {v === 'System' ? <Monitor /> : v === 'Light' ? <Sun /> : <Moon />}
            {v}
          </>
        )}
      />
      <Trouble error={error} />
      <footer>
        <span className="muted">Your project and drafts stay open.</span>
        <button className="primary" disabled={saving} onClick={close}>
          Done
        </button>
      </footer>
    </Modal>
  )
}
