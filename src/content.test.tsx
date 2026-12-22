import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import bundledModelJson from '../public/fulfillops-model.json'
import { ContentProvider } from './content'
import { contentModelSchema, useContent } from './content-model'
import type { ContentModel } from './content-model'

function model(locale = 'en-US'): ContentModel {
  return {
    version: 1,
    appId: 'fulfillops',
    locale,
    messages: {
      'meta.title': 'FulfillOps | Warehouse operations',
      'meta.description': 'Synthetic warehouse workflow.',
      'page.floor.title': 'Work queue',
    },
    data: {},
  }
}

function ContentProbe() {
  const { t } = useContent()
  return <h1>{t('page.floor.title')}</h1>
}

function MissingKeyProbe() {
  const { t } = useContent()
  let output = ''
  try {
    t('missing.heading')
  } catch (error) {
    output = error instanceof Error ? error.message : 'UNEXPECTED_ERROR'
  }
  return <output>{output}</output>
}

describe('FulfillOps content model', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    document.documentElement.lang = ''
    document.title = ''
  })

  it('loads the model without cache and updates document metadata', async () => {
    const activeModel = model('fr-CA')
    const description = document.createElement('meta')
    description.name = 'description'
    document.head.append(description)
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => activeModel,
    }))
    vi.stubGlobal('fetch', fetchMock)

    render(
      <ContentProvider appId="fulfillops" modelUrl="/fulfillops-model.json">
        <ContentProbe />
      </ContentProvider>,
    )

    expect(await screen.findByRole('heading', { name: 'Work queue' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('fr-CA')
    expect(document.title).toBe(activeModel.messages['meta.title'])
    expect(description.content).toBe(activeModel.messages['meta.description'])
    expect(fetchMock).toHaveBeenCalledWith(
      '/fulfillops-model.json',
      expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }),
    )
  })

  it('validates the bundled fallback model at startup', () => {
    const parsed = contentModelSchema.parse(bundledModelJson)
    expect(parsed.appId).toBe('fulfillops')
    expect(parsed.messages['meta.title']).toBeTruthy()
    expect(parsed.messages['meta.description']).toBeTruthy()
    expect(parsed.messages['contentFallback.message']).toBeTruthy()
    expect(parsed.messages['contentFallback.retry']).toBeTruthy()
  })

  it('falls back to the bundled copy with a polite banner and retries without cache', async () => {
    const freshModel = {
      ...model('fr-CA'),
      messages: {
        ...model('fr-CA').messages,
        'page.floor.title': 'File fraîche',
      },
    }
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new SyntaxError('Unexpected token <')
        },
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...model(), appId: 'other' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => freshModel })
    vi.stubGlobal('fetch', fetchMock)

    render(
      <ContentProvider appId="fulfillops" modelUrl="/fulfillops-model.json">
        <ContentProbe />
      </ContentProvider>,
    )

    expect(await screen.findByRole('heading', { name: 'Fulfillment floor' })).toBeTruthy()
    const banner = screen.getByRole('status')
    expect(banner.getAttribute('data-error')).toBe('CONTENT_MODEL_REQUEST_FAILED')
    expect(banner.textContent).not.toContain('Unexpected token')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByRole('status').getAttribute('data-error')).toBe('CONTENT_MODEL_INVALID'))

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByRole('status').getAttribute('data-error')).toBe('CONTENT_MODEL_INVALID'))

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { name: 'File fraîche' })).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/fulfillops-model.json',
      expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }),
    )
  })

  it('falls back on network errors without leaking raw error text and still throws on absent message keys', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network secret details')))
    const failed = render(
      <ContentProvider appId="fulfillops" modelUrl="/unavailable-model.json">
        <ContentProbe />
      </ContentProvider>,
    )
    expect(await screen.findByRole('heading', { name: 'Fulfillment floor' })).toBeTruthy()
    expect(screen.getByRole('status').getAttribute('data-error')).toBe('CONTENT_MODEL_UNAVAILABLE')
    expect(document.body.textContent).not.toContain('network secret details')

    failed.unmount()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => model() }))
    render(
      <ContentProvider appId="fulfillops" modelUrl="/model-with-missing-copy.json">
        <MissingKeyProbe />
      </ContentProvider>,
    )
    expect(await screen.findByText('Missing content key: missing.heading')).toBeTruthy()
  })
})
