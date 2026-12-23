import { OpenAPIHono } from '@hono/zod-openapi'
import { apiReference } from '@scalar/hono-api-reference'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { prettyJSON } from 'hono/pretty-json'
import { Home } from './pages/home'
import type { Routes } from '#common/types'
import type { HTTPException } from 'hono/http-exception'

export class App {
  private app: OpenAPIHono

  constructor(routes: Routes[]) {
    this.app = new OpenAPIHono()

    this.initializeGlobalMiddlewares()
    this.initializeRoutes(routes)
    this.initializeSwaggerUI()
    this.initializeRouteFallback()
    this.initializeErrorHandler()
  }

  private initializeRoutes(routes: Routes[]) {
    this.app.get('/api/health', (ctx) => {
      return ctx.json({ success: true, status: 'ok', timestamp: new Date().toISOString() })
    })

    routes.forEach((route) => {
      route.initRoutes()
      this.app.route('/api', route.controller)
    })

    this.app.route('/', Home)
  }

  private initializeGlobalMiddlewares() {
    this.app.use(logger())
    this.app.use(prettyJSON())

    const allowedOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)

    this.app.use(
      cors({
        origin: (origin) => {
          if (!origin) return ''
          if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return origin
          return ''
        },
        allowMethods: ['GET', 'OPTIONS'],
        maxAge: 600
      })
    )

    const rateWindowMs = 60_000
    const maxRequests = Number(process.env.RATE_LIMIT_MAX ?? 120)
    const hits = new Map<string, { count: number; resetAt: number }>()

    this.app.use('/api/*', async (ctx, next) => {
      if (ctx.req.path === '/api/health') return next()
      const ip = ctx.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
      const now = Date.now()
      const entry = hits.get(ip)
      if (!entry || now > entry.resetAt) {
        hits.set(ip, { count: 1, resetAt: now + rateWindowMs })
      } else {
        entry.count += 1
        if (entry.count > maxRequests) {
          return ctx.json({ success: false, message: 'Too many requests. Please slow down.' }, 429)
        }
      }
      await next()
    })
  }

  private initializeSwaggerUI() {
    this.app.doc31('/swagger', (c) => {
      const { protocol: urlProtocol, hostname, port } = new URL(c.req.url)
      const protocol = c.req.header('x-forwarded-proto') ? `${c.req.header('x-forwarded-proto')}:` : urlProtocol

      return {
        openapi: '3.1.0',

        info: {
          version: '1.0.0',
          title: 'JioSaavn API',
          description: `# Introduction 
        \nJioSaavn API, accessible at [saavn.dev](https://saavn.dev), is an unofficial API that allows users to download high-quality songs from [JioSaavn](https://jiosaavn.com). 
        It offers a fast, reliable, and easy-to-use API for developers. \n`
        },
        servers: [{ url: `${protocol}//${hostname}${port ? `:${port}` : ''}`, description: 'Current environment' }]
      }
    })

    this.app.get(
      '/docs',
      apiReference({
        pageTitle: 'JioSaavn API Documentation',
        theme: 'deepSpace',
        isEditable: false,
        layout: 'modern',
        darkMode: true,
        metaData: {
          applicationName: 'JioSaavn API',
          author: 'Sumit Kolhe',
          creator: 'Sumit Kolhe',
          publisher: 'Sumit Kolhe',
          robots: 'index, follow',
          description:
            'JioSaavn API is an unofficial wrapper written in TypeScript for jiosaavn.com providing programmatic access to a vast library of songs, albums, artists, playlists, and more.'
        },
        url: '/swagger'
      })
    )
  }

  private initializeRouteFallback() {
    this.app.notFound((ctx) => {
      return ctx.json({ success: false, message: 'route not found, check docs at https://saavn.dev/docs' }, 404)
    })
  }

  private initializeErrorHandler() {
    this.app.onError((err, ctx) => {
      const error = err as HTTPException
      const status = error.status || 500
      const isProd = process.env.NODE_ENV === 'production'
      const message = isProd && status >= 500 ? 'Internal server error' : error.message
      return ctx.json({ success: false, message }, status)
    })
  }

  public getApp() {
    return this.app
  }
}
