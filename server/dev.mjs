import { createServer } from 'vite'

const server = await createServer()
try {
  await server.listen()
  server.printUrls()
} catch (error) {
  await server.close()
  throw error
}
