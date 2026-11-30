import { useEffect, useState } from 'react'

export const types = ['Apartment', 'House', 'Villa', 'Townhouse', 'Land', 'Commercial']
export const currencies = ['INR', 'USD', 'CAD', 'GBP', 'EUR', 'AUD']
export const statuses = ['available', 'reserved', 'sold']
export const money = (value, currency) =>
  new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value)
export const dateTime = (seconds) =>
  new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const fields = (event) => Object.fromEntries(new FormData(event.currentTarget))
export const refresh = () => window.dispatchEvent(new Event('estate-update'))
export async function api(path, method = 'GET', data, signal) {
  const isFile = data instanceof File
  const response = await fetch(`/api${path}`, {
    method,
    signal,
    headers: data === undefined ? {} : { 'Content-Type': isFile ? data.type : 'application/json' },
    body: data === undefined ? undefined : isFile ? data : JSON.stringify(data),
  })
  const result = await response.json()
  if (!response.ok)
    throw Object.assign(new Error(result.error ?? 'The request failed.'), { status: response.status })
  return result
}

export function useResource(path, live = false) {
  const [state, setState] = useState({ path: null, data: null, error: '' })
  useEffect(() => {
    if (!path) return
    let controller
    function load() {
      controller?.abort()
      controller = new AbortController()
      api(path, 'GET', undefined, controller.signal)
        .then((data) => setState({ path, data, error: '' }))
        .catch((error) => {
          if (error.name !== 'AbortError')
            setState({ path, data: null, error: error.message, status: error.status })
        })
    }
    load()
    if (live) window.addEventListener('estate-update', load)
    return () => {
      controller?.abort()
      if (live) window.removeEventListener('estate-update', load)
    }
  }, [path, live])
  return path && state.path === path ? state : { data: null, error: '', loading: Boolean(path) }
}

export function useAction() {
  const [state, setState] = useState({ busy: false, error: '', success: '' })
  async function perform(task, success = '') {
    setState({ busy: true, error: '', success: '' })
    try {
      const result = await task()
      setState({ busy: false, error: '', success })
      refresh()
      return result
    } catch (error) {
      setState({ busy: false, error: error.message, success: '' })
      return undefined
    }
  }
  return { ...state, perform }
}

export function readCompare() {
  try {
    const saved = JSON.parse(localStorage.getItem('estate-compare') ?? '[]')
    return Array.isArray(saved) ? saved.filter(Number.isSafeInteger).slice(0, 3) : []
  } catch {
    return []
  }
}
