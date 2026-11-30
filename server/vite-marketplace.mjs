import { once } from 'node:events'

export function marketplaceDev() {
  let api

  function closeApi() {
    if (!api) return
    api.disconnectAll()
    const { server } = api
    api = undefined
    return new Promise((resolve) => server.close(() => resolve()))
  }

  return {
    name: 'estate-marketplace-api',
    apply: 'serve',
    async configureServer(vite) {
      const { createMarketplace } = await import('./index.mjs')
      // Keep the browser's Host on proxied requests and ignore any deployment origin in local dev.
      api = createMarketplace({ secure: false, origin: null })
      try {
        if (process.env.ESTATE_DEMO === '1' || (!process.env.ESTATE_DATA && process.env.ESTATE_DEMO !== '0')) {
          await api.seedDemo()
        }
        api.server.listen(0, '127.0.0.1')
        await once(api.server, 'listening')
        vite.config.server.proxy = {
          ...vite.config.server.proxy,
          '/api': { target: `http://127.0.0.1:${api.server.address().port}`, changeOrigin: false },
        }
      } catch (error) {
        await closeApi()
        throw error
      }
    },
    closeBundle: closeApi,
  }
}
