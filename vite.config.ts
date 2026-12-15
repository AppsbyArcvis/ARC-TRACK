import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

import { handleApiRequest } from './server/api.ts'
import { generateAppIconPng } from './server/icons.ts'

function loadSiteConfiguration(): FigmaSiteConfiguration {
  const siteConfigPath = path.resolve(__dirname, '.figma/make/site.json')
  if (fs.existsSync(siteConfigPath)) {
    try {
      return JSON.parse(fs.readFileSync(siteConfigPath, 'utf-8')) as FigmaSiteConfiguration
    } catch {
      // fall back to defaults
    }
  }
  return {
    title: 'ARC-TRACK · Workforce & Site Operations',
    description: 'Unified office attendance, OJT progress, site personnel, overtime, cash advances, and payroll with QR badges and 3D Face ID by Arcvis.',
    language: 'en',
    icons: { icon: './favicon.png' },
  }
}

const siteConfiguration = loadSiteConfiguration()

function arcTrackBackendPlugin(): Plugin {
  const attach = (middlewares: {
    use: (fn: (req: Parameters<typeof handleApiRequest>[0], res: Parameters<typeof handleApiRequest>[1], next: () => void) => void) => void
  }) => {
    middlewares.use((req, res, next) => {
      handleApiRequest(req, res)
        .then((handled) => {
          if (!handled) next()
        })
        .catch((err) => {
          console.error('[ARC-TRACK API middleware]', err)
          next()
        })
    })
  }
  return {
    name: 'arc-track-backend',
    configureServer(server) {
      attach(server.middlewares)
    },
    configurePreviewServer(server) {
      attach(server.middlewares)
    },
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist')
      if (!fs.existsSync(distDir)) return

      // Emit real 192x192 and 512x512 RGBA PNG PWA icons into dist/
      fs.writeFileSync(path.join(distDir, 'icon-192.png'), generateAppIconPng(192))
      fs.writeFileSync(path.join(distDir, 'icon-512.png'), generateAppIconPng(512))

      // Copy only the 6 model weights/manifests actually loaded by src/face.ts
      const srcDir = path.resolve(__dirname, 'node_modules/@vladmandic/face-api/model')
      if (!fs.existsSync(srcDir)) return
      const outDir = path.join(distDir, 'face-models')
      fs.mkdirSync(outDir, { recursive: true })
      const files = [
        'ssd_mobilenetv1_model-weights_manifest.json',
        'ssd_mobilenetv1_model.bin',
        'face_landmark_68_model-weights_manifest.json',
        'face_landmark_68_model.bin',
        'face_recognition_model-weights_manifest.json',
        'face_recognition_model.bin',
      ]
      for (const f of files) {
        const s = path.join(srcDir, f)
        if (fs.existsSync(s)) fs.copyFileSync(s, path.join(outDir, f))
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const emitSourcemaps = mode === 'development'

  return {
    base: process.env.FIGMA_PUBLIC_URL ? `${process.env.FIGMA_PUBLIC_URL}/` : './',
    build: {
      sourcemap: emitSourcemaps ? 'inline' : false,
      minify: !emitSourcemaps,
    },
    plugins: [
      react(),
      tailwindcss(),
      arcTrackBackendPlugin(),
      figmaSiteConfiguration(siteConfiguration),
      figmaPublicDirSync(),
      figmaErrorOverlayReplay(),
      figmaMissedUpdateReload(),
      figmaReactRefreshBoundaryFallback(),
      figmaMakeKitPlugin({ storiesGlob: '/src/**/*.stories.{ts,tsx,js,jsx}' }),
      figmaLinkedPackageSourcemaps(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      host: process.env.FIGMA_DEV_SERVER_HOST || '0.0.0.0',
      port: parseInt(process.env.PORT || '8443'),
      strictPort: true,
      allowedHosts: true,
      watch: {
        ignored: ['**/.figma/**', '**/data/**'],
      },
    },
    preview: {
      host: process.env.FIGMA_DEV_SERVER_HOST || '0.0.0.0',
      port: parseInt(process.env.PORT || '8443'),
      allowedHosts: true,
    },
  }
})

type FigmaSiteConfiguration = {
  title?: string
  description?: string
  language?: string
  robots?: { index?: boolean }
  icons?: { icon?: string }
  openGraph?: { image?: string }
  analytics?: { googleAnalyticsId?: string }
  customScripts?: { headStart?: string; headEnd?: string; bodyStart?: string; bodyEnd?: string }
  accessibility?: { addBypassLinks?: boolean }
}

function figmaSiteConfiguration(config: FigmaSiteConfiguration): Plugin {
  function sanitizeHtmlValue(value: string | undefined): string {
    return value?.replace(/[^a-zA-Z0-9_-]/g, '') || ''
  }
  function escapeHtmlText(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
  function replaceHtmlCommentSlot(html: string, slotName: string, content: string): string {
    return html.replace(`<!-- ${slotName} -->`, content)
  }

  const title = config.title ?? 'ARC-TRACK'
  const description = config.description ?? ''
  const favicon = config.icons?.icon ?? '/favicon.png'
  const socialImage = config.openGraph?.image ?? ''
  const language = sanitizeHtmlValue(config.language) || 'en'
  const googleAnalyticsId = sanitizeHtmlValue(config.analytics?.googleAnalyticsId)
  const headStart = config.customScripts?.headStart ?? ''
  const headEnd = config.customScripts?.headEnd ?? ''
  const bodyStart = config.customScripts?.bodyStart ?? ''
  const bodyEnd = config.customScripts?.bodyEnd ?? ''
  const robotsTxt = config.robots?.index === false ? 'User-agent: *\nDisallow: /\n' : ''

  return {
    name: 'figma-site-configuration',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!robotsTxt || req.url?.split('?')[0] !== '/robots.txt') return next()
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(robotsTxt)
      })
    },
    generateBundle() {
      if (!robotsTxt) return
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt })
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        let result = html
        result = replaceHtmlCommentSlot(result, 'figma:lang', language)
        result = replaceHtmlCommentSlot(result, 'figma:title', escapeHtmlText(title))
        result = replaceHtmlCommentSlot(result, 'figma:head-start', headStart)
        result = replaceHtmlCommentSlot(result, 'figma:head-end', headEnd)
        result = replaceHtmlCommentSlot(result, 'figma:body-start', bodyStart)
        result = replaceHtmlCommentSlot(result, 'figma:body-end', bodyEnd)

        const tags: HtmlTagDescriptor[] = []
        if (description) tags.push({ tag: 'meta', attrs: { name: 'description', content: description }, injectTo: 'head' })
        if (config.robots?.index === false) tags.push({ tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow' }, injectTo: 'head' })
        if (favicon) tags.push({ tag: 'link', attrs: { rel: 'icon', href: favicon }, injectTo: 'head' })
        if (title) tags.push({ tag: 'meta', attrs: { property: 'og:title', content: title }, injectTo: 'head' })
        if (description) tags.push({ tag: 'meta', attrs: { property: 'og:description', content: description }, injectTo: 'head' })
        if (socialImage) {
          tags.push(
            { tag: 'meta', attrs: { property: 'og:image', content: socialImage }, injectTo: 'head' },
            { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' },
            { tag: 'meta', attrs: { name: 'twitter:image', content: socialImage }, injectTo: 'head' },
          )
        }
        if (googleAnalyticsId) {
          tags.push(
            { tag: 'script', attrs: { async: true, src: `https://www.googletagmanager.com/gtag/js?id=${googleAnalyticsId}` }, injectTo: 'head' },
            { tag: 'script', children: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(googleAnalyticsId)});`, injectTo: 'head' },
          )
        }
        if (config.accessibility?.addBypassLinks) {
          tags.push(
            { tag: 'style', children: `.figma-bypass-link{position:fixed;top:8px;left:8px;z-index:2147483647;transform:translateY(-150%);border-radius:6px;background:#111827;color:#fff;padding:8px 12px;font:600 14px/1.2 system-ui,sans-serif;text-decoration:none}.figma-bypass-link:focus{transform:translateY(0)}`, injectTo: 'head' },
            { tag: 'a', attrs: { class: 'figma-bypass-link', href: '#root' }, children: 'Skip to content', injectTo: 'body-prepend' },
          )
        }
        return { html: result, tags }
      },
    },
  }
}

function figmaErrorOverlayReplay(): Plugin {
  return {
    name: 'figma-error-overlay-replay',
    apply: 'serve',
    configureServer(server) {
      let lastError: object | null = null
      const origSend = server.ws.send.bind(server.ws) as (...args: any[]) => void
      server.ws.send = ((...args: any[]) => {
        const payload = args[0]
        if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
          const type = (payload as { type?: string }).type
          if (type === 'error') lastError = payload as object
          else if (type === 'update' || type === 'full-reload') lastError = null
        }
        return origSend(...args)
      }) as typeof server.ws.send
      server.ws.on('connection', (socket) => {
        if (lastError !== null) socket.send(JSON.stringify(lastError))
      })
    },
  }
}

function figmaMissedUpdateReload(): Plugin {
  const event = 'figma:missed-update-check'
  const servedAtGlobal = '__FIGMA_HTML_SERVED_AT__'
  const moduleId = 'virtual:figma-missed-update-check'
  const resolvedModuleId = '\0' + moduleId
  let lastChangeAt = 0

  return {
    name: 'figma-missed-update-reload',
    apply: 'serve',
    configureServer(server) {
      server.watcher.on('all', () => { lastChangeAt = Date.now() })
      server.ws.on(event, (data: unknown, client) => {
        const servedAt = (data as { servedAt?: unknown } | null)?.servedAt
        if (typeof servedAt === 'number' && lastChangeAt >= servedAt) {
          client.send({ type: 'full-reload', path: '*' })
        }
      })
    },
    resolveId(id) { return id === moduleId ? resolvedModuleId : undefined },
    load(id) {
      if (id !== resolvedModuleId) return undefined
      return `const servedAt = window[${JSON.stringify(servedAtGlobal)}]
if (import.meta.hot && typeof servedAt === 'number') {
  const hot = import.meta.hot
  const send = () => hot.send(${JSON.stringify(event)}, { servedAt })
  if (document.readyState === 'complete') send()
  else {
    const onReady = () => { document.removeEventListener('DOMContentLoaded', onReady); window.removeEventListener('load', onReady); send() }
    document.addEventListener('DOMContentLoaded', onReady, { once: true })
    window.addEventListener('load', onReady, { once: true })
  }
}`
    },
    transformIndexHtml: {
      order: 'pre',
      handler() {
        return [
          { tag: 'script', children: `window[${JSON.stringify(servedAtGlobal)}] = ${Date.now()}`, injectTo: 'head-prepend' },
          { tag: 'script', attrs: { type: 'module' }, children: `import ${JSON.stringify(moduleId)}`, injectTo: 'head' },
        ]
      },
    },
  }
}

function figmaReactRefreshBoundaryFallback(): Plugin {
  type ModuleNode = import('vite').ModuleNode
  const hadRefreshBoundary = new Map<string, boolean>()
  const lostRefreshBoundaries = new Set<string>()
  let sendFullReload: (() => void) | null = null

  return {
    name: 'figma-react-refresh-boundary-fallback',
    apply: 'serve',
    enforce: 'post',
    configureServer(server) { sendFullReload = () => server.ws.send({ type: 'full-reload', path: '*' }) },
    handleHotUpdate({ modules, server, timestamp }) {
      if (lostRefreshBoundaries.size === 0) return
      const visited = new Set<ModuleNode>()
      const pending = [...modules]
      while (pending.length > 0) {
        const current = pending.pop()
        if (!current || visited.has(current)) continue
        visited.add(current)
        const moduleId = current.id?.split('?')[0]
        if (moduleId && lostRefreshBoundaries.has(moduleId)) {
          const invalidated = new Set<ModuleNode>()
          for (const updatedModule of modules) server.moduleGraph.invalidateModule(updatedModule, invalidated, timestamp, true)
          sendFullReload?.()
          return []
        }
        pending.push(...current.importers)
      }
    },
    transform(code, id) {
      if (!/\.[jt]sx?(?:\?|$)/.test(id) || id.includes('/node_modules/')) return null
      const moduleId = id.split('?')[0] ?? id
      const hasRefreshBoundary = code.includes('registerExportsForReactRefresh')
      const previousHadRefreshBoundary = hadRefreshBoundary.get(moduleId)
      hadRefreshBoundary.set(moduleId, hasRefreshBoundary)
      if (hasRefreshBoundary) lostRefreshBoundaries.delete(moduleId)
      if (previousHadRefreshBoundary && !hasRefreshBoundary) {
        lostRefreshBoundaries.add(moduleId)
        queueMicrotask(() => sendFullReload?.())
      }
      return null
    },
  }
}

function figmaMakeKitPlugin(options: { storiesGlob: string | string[] }): Plugin {
  const storiesGlob = Array.isArray(options.storiesGlob) ? options.storiesGlob : [options.storiesGlob]
  const ROUTE = '/.figma/make/kit.html'
  const VIRTUAL_ID = 'virtual:figma-stories'
  const RESOLVED_ID = '\0' + VIRTUAL_ID
  const STORIES_MODULE = `export const stories = import.meta.glob(${JSON.stringify(storiesGlob)})`
  const HTML_BOOTSTRAP = `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head><body><div id="figma-make-kit-root"></div><script type="module">import { stories } from 'virtual:figma-stories';window.__FIGMA__=Object.assign(window.__FIGMA__??{},{stories});window.dispatchEvent(new CustomEvent('figma.ready'))</script></body></html>`
  return {
    name: 'figma-make-kit',
    apply: 'serve',
    resolveId(id) { return id === VIRTUAL_ID ? RESOLVED_ID : null },
    load(id) { return id === RESOLVED_ID ? STORIES_MODULE : null },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || ''
        if (url.split('?')[0] !== ROUTE) return next()
        try {
          res.setHeader('Content-Type', 'text/html')
          res.end(await server.transformIndexHtml(url, HTML_BOOTSTRAP))
        } catch (err) {
          next(err as Error)
        }
      })
    },
  }
}

function figmaLinkedPackageSourcemaps(): Plugin {
  const packageJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'))
  const linkedPackages = Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies }).flatMap((name) => {
    const installedDir = path.resolve(__dirname, 'node_modules', name)
    try {
      const realDir = fs.realpathSync(installedDir)
      return realDir.split(path.sep).includes('node_modules') ? [] : [{ installedDir, realDir }]
    } catch {
      return []
    }
  })
  const sourceMappingUrl = /\/\/# sourceMappingURL=(\S+)\s*$/
  function installedPath(file: string) {
    const linked = linkedPackages.find(({ realDir }) => file.startsWith(realDir + path.sep))
    return linked && path.join(linked.installedDir, path.relative(linked.realDir, file))
  }
  function readSourceMap(file: string, code: string) {
    const url = sourceMappingUrl.exec(code)?.[1]
    try {
      if (url?.startsWith('data:')) return { map: JSON.parse(Buffer.from(url.split(',')[1], 'base64').toString()), mapDir: path.dirname(file) }
      if (url) {
        const mapFile = path.resolve(path.dirname(file), url)
        return { map: JSON.parse(fs.readFileSync(mapFile, 'utf8')), mapDir: path.dirname(mapFile) }
      }
    } catch {}
    const mappings = code.split('\n').map((_, i) => (i ? 'AACA' : 'AAAA'))
    return { map: { version: 3, sources: [file], sourcesContent: [code], names: [], mappings: mappings.join(';') }, mapDir: path.dirname(file) }
  }
  return {
    name: 'figma-linked-package-sourcemaps',
    enforce: 'pre',
    load(id) {
      if (id.includes('?') || !/\.[cm]?[jt]sx?$/.test(id) || !installedPath(id)) return null
      const code = fs.readFileSync(id, 'utf8')
      const { map, mapDir } = readSourceMap(id, code)
      const sourceRoot = path.resolve(mapDir, map.sourceRoot ?? '')
      map.sources = map.sources.map((source: string) => installedPath(path.resolve(sourceRoot, source)) ?? path.resolve(sourceRoot, source))
      delete map.sourceRoot
      return { code: code.replace(sourceMappingUrl, ''), map }
    },
  }
}

function figmaPublicDirSync(): Plugin {
  return {
    name: 'figma-public-dir-sync',
    apply: 'serve',
    configureServer(server) {
      const publicDir = server.config.publicDir
      if (!publicDir) return
      const resolvedPublicDir = path.resolve(publicDir)
      const base = server.config.base || '/'
      const seenFiles = new Set<string>()
      const inFlightSyncs = new Map<string, Promise<void>>()
      function seedExisting(dir: string) {
        try {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name)
            if (entry.isDirectory()) seedExisting(full)
            else if (entry.isFile()) seenFiles.add(full)
          }
        } catch {}
      }
      seedExisting(resolvedPublicDir)
      const onAdd = (file: string) => {
        const resolved = path.resolve(file)
        if (resolved.startsWith(resolvedPublicDir + path.sep)) seenFiles.add(resolved)
      }
      server.watcher.on('add', onAdd)
      server.watcher.on('unlink', (file: string) => { seenFiles.delete(path.resolve(file)) })
      server.middlewares.use(async (req, _res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next()
        const rawUrl = req.url?.split('?')[0]
        if (!rawUrl || !rawUrl.startsWith(base)) return next()
        let relPath: string
        try { relPath = decodeURIComponent(rawUrl.slice(base.length)) } catch { return next() }
        if (!relPath || relPath.endsWith('/')) return next()
        const candidate = path.resolve(resolvedPublicDir, relPath)
        if (!candidate.startsWith(resolvedPublicDir + path.sep)) return next()
        if (seenFiles.has(candidate)) return next()
        try {
          if (fs.statSync(candidate).isFile()) {
            let sync = inFlightSyncs.get(candidate)
            if (!sync) {
              const listeners = server.watcher.listeners('add').filter((fn) => fn !== onAdd)
              sync = Promise.allSettled(listeners.map((fn) => (fn as (file: string) => unknown)(candidate)))
                .then(() => { seenFiles.add(candidate) })
                .finally(() => { inFlightSyncs.delete(candidate) })
              inFlightSyncs.set(candidate, sync)
            }
            await sync
          }
        } catch {}
        next()
      })
    },
  }
}
