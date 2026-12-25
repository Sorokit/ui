import './index.css'

import React, { useCallback, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'

import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { PerformanceMonitor, Profiled } from './components/PerformanceMonitor'
import type { SorokitClient } from './lib/client'
import { createMockClient } from './lib/mock-client'
import { initPerformanceMonitoring } from './lib/performance'
import { trackClientCalls } from './lib/rate-limit'

interface E2EErrorTrigger {
  /** Number of retry cycles that should still throw before recovering. */
  remainingThrows: number
  message?: string
}

type E2EWindow = Window & {
  __E2E_THROW_ON_RENDER__?: E2EErrorTrigger
}

// Collect load/Web Vitals metrics and log them to the console in dev mode.
if (import.meta.env.DEV) {
  initPerformanceMonitoring()
}

const createClient = (): SorokitClient => {
  try {
    return trackClientCalls(createMockClient() as SorokitClient)
  } catch (err) {
    const rootEl = document.getElementById('root')
    if (rootEl) {
      const errorDiv = document.createElement('div')
      errorDiv.textContent = `Failed to initialize Sorokit: ${err instanceof Error ? err.message : String(err)}`
      rootEl.replaceChildren(errorDiv)
    }
    throw err
  }
}

/**
 * Test-only render error injector used by Playwright E2E tests (#1264) to
 * verify ErrorBoundary catching, fallback UI rendering, and retry recovery.
 */
function E2EErrorInjector() {
  const [triggeredError, setTriggeredError] = useState<string | null>(null)

  useEffect(() => {
    const handleTrigger = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail
      setTriggeredError(detail?.message ?? 'Simulated E2E render failure')
    }
    window.addEventListener('sorokit:e2e-trigger-error', handleTrigger)
    return () => {
      window.removeEventListener('sorokit:e2e-trigger-error', handleTrigger)
    }
  }, [])

  if (triggeredError) {
    throw new Error(triggeredError)
  }

  const trigger =
    typeof window !== 'undefined'
      ? (window as E2EWindow).__E2E_THROW_ON_RENDER__
      : undefined
  if (trigger && trigger.remainingThrows > 0) {
    throw new Error(trigger.message ?? 'Simulated E2E render failure')
  }

  return null
}

function Root() {
  const [client, setClient] = useState<SorokitClient>(createClient)

  // Retrying re-attempts client creation, so a boundary tripped by a failed
  // initialisation comes back with a fresh client instead of the broken one.
  const handleRetry = useCallback(() => {
    if (typeof window !== 'undefined') {
      const trigger = (window as E2EWindow).__E2E_THROW_ON_RENDER__
      if (trigger && trigger.remainingThrows > 0) {
        trigger.remainingThrows -= 1
      }
    }
    setClient(createClient())
  }, [])

  return (
    <ErrorBoundary onRetry={handleRetry}>
      <E2EErrorInjector />
      <Profiled id="App">
        <App client={client} />
      </Profiled>
      <PerformanceMonitor />
    </ErrorBoundary>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
)
