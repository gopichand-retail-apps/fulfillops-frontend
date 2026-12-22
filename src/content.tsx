import { useEffect, useMemo, useState, type ReactNode } from 'react'
import bundledModelJson from '../public/fulfillops-model.json'
import { ContentContext, contentModelSchema, type ContentContextValue, type ContentModel } from './content-model'

type ContentProviderProps = {
  appId: string
  modelUrl: string
  children: ReactNode
}

type ContentLoadErrorCode =
  | 'CONTENT_MODEL_REQUEST_FAILED'
  | 'CONTENT_MODEL_INVALID'
  | 'CONTENT_MODEL_METADATA_MISSING'
  | 'CONTENT_MODEL_UNAVAILABLE'

class ContentModelLoadError extends Error {
  readonly code: ContentLoadErrorCode

  constructor(code: ContentLoadErrorCode) {
    super(code)
    this.code = code
  }
}

const REQUIRED_MODEL_KEYS = [
  'meta.title',
  'meta.description',
  'contentFallback.message',
  'contentFallback.retry',
  'contentFallback.retrying',
] as const

function parseBundledContentModel(): ContentModel {
  const parsed = contentModelSchema.parse(bundledModelJson)
  for (const key of REQUIRED_MODEL_KEYS) {
    if (!parsed.messages[key]) {
      throw new Error(`Bundled content model missing required key: ${key}`)
    }
  }
  return parsed
}

const bundledContentModel = parseBundledContentModel()

function applyDocumentMetadata(contentModel: ContentModel): void {
  document.documentElement.lang = contentModel.locale
  document.title = contentModel.messages['meta.title']
  let description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (!description) {
    description = document.createElement('meta')
    description.name = 'description'
    document.head.append(description)
  }
  description.content = contentModel.messages['meta.description']
}

async function fetchValidatedModel(appId: string, modelUrl: string, signal: AbortSignal): Promise<ContentModel> {
  const response = await fetch(modelUrl, { cache: 'no-store', signal })
  if (!response.ok) throw new ContentModelLoadError('CONTENT_MODEL_REQUEST_FAILED')

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ContentModelLoadError('CONTENT_MODEL_INVALID')
  }

  const parsed = contentModelSchema.safeParse(payload)
  if (!parsed.success || parsed.data.appId !== appId) {
    throw new ContentModelLoadError('CONTENT_MODEL_INVALID')
  }
  if (!parsed.data.messages['meta.title'] || !parsed.data.messages['meta.description']) {
    throw new ContentModelLoadError('CONTENT_MODEL_METADATA_MISSING')
  }
  return parsed.data
}

function createContentValue(model: ContentModel): ContentContextValue {
  return {
    model,
    t: (key, values = {}) => {
      const template = model.messages[key]
      if (template === undefined) throw new Error(`Missing content key: ${key}`)
      return template.replace(/\{\{([A-Za-z0-9_]+)\}\}/g, (_match, name: string) => {
        const replacement = values[name]
        if (replacement === undefined) {
          throw new Error(`Missing content value: ${name}`)
        }
        return String(replacement)
      })
    },
  }
}

export function ContentProvider({ appId, modelUrl, children }: ContentProviderProps) {
  const [model, setModel] = useState<ContentModel | null>(null)
  const [loadError, setLoadError] = useState<ContentLoadErrorCode | null>(null)
  const [usingFallback, setUsingFallback] = useState(false)
  const [isRetrying, setIsRetrying] = useState(false)
  const [retryAttempt, setRetryAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    void fetchValidatedModel(appId, modelUrl, controller.signal)
      .then((contentModel) => {
        applyDocumentMetadata(contentModel)
        setModel(contentModel)
        setUsingFallback(false)
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const code = error instanceof ContentModelLoadError ? error.code : 'CONTENT_MODEL_UNAVAILABLE'
        setLoadError(code)
        if (appId === bundledContentModel.appId) {
          applyDocumentMetadata(bundledContentModel)
          setModel(bundledContentModel)
          setUsingFallback(true)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsRetrying(false)
        }
      })

    return () => controller.abort()
  }, [appId, modelUrl, retryAttempt])

  const value = useMemo<ContentContextValue | null>(() => (model ? createContentValue(model) : null), [model])

  if (!value) {
    return (
      <main
        className="content-model-state"
        role={loadError ? 'alert' : 'status'}
        aria-busy={!loadError}
        data-error={loadError ?? undefined}
      >
        {loadError ? <code>{loadError}</code> : <span className="content-model-spinner" aria-hidden="true" />}
      </main>
    )
  }

  return (
    <ContentContext.Provider value={value}>
      {usingFallback && (
        <div className="content-fallback-banner" role="status" data-error={loadError ?? undefined}>
          <span>{value.t('contentFallback.message')}</span>
          <button
            type="button"
            disabled={isRetrying}
            onClick={() => {
              setIsRetrying(true)
              setRetryAttempt((attempt) => attempt + 1)
            }}
          >
            {isRetrying ? value.t('contentFallback.retrying') : value.t('contentFallback.retry')}
          </button>
        </div>
      )}
      {children}
    </ContentContext.Provider>
  )
}
