import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, beforeEach, test } from 'node:test'
import { HttpError } from '../src/main/http'
import { GitHubProvider } from '../src/main/providers/github'

const TOKEN = 'test-token-abc'
const TODAY = new Date('2026-05-10T00:00:00Z')
let server: Server
let base = ''
let graphqlCalls = 0
let route: (url: URL, body: string) => [number, unknown] = () => [404, {}]

before(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', base)
      if (url.pathname.endsWith('/graphql')) graphqlCalls++
      const [code, payload] = route(url, body)
      res.writeHead(code, { 'content-type': 'application/json' })
      res.end(JSON.stringify(payload))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

after(() => server.close())
beforeEach(() => (graphqlCalls = 0))

const gh = (): GitHubProvider => new GitHubProvider('a1', base, TOKEN)

type Day = [string, number]
function collection(total: number, days: Day[], restricted = 0): unknown {
  return {
    data: {
      viewer: {
        contributionsCollection: {
          totalCommitContributions: total,
          restrictedContributionsCount: restricted,
          commitContributionsByRepository: [
            {
              repository: {
                id: 'R_secret',
                languages: { edges: [{ size: 10, node: { name: 'TypeScript' } }] }
              },
              contributions: {
                nodes: days.map(([date, commitCount]) => ({
                  occurredAt: `${date}T07:00:00Z`,
                  commitCount
                }))
              }
            }
          ]
        }
      }
    }
  }
}

const ghRoute =
  (graphql: (from: string) => unknown): typeof route =>
  (url, body) => {
    if (url.pathname.endsWith('/user')) return [200, { login: 'octo' }]
    return [200, graphql((JSON.parse(body) as { variables: { from: string } }).variables.from)]
  }

test('github wrapped sums quarters', async () => {
  route = ghRoute((from) =>
    from.startsWith('2026-01')
      ? collection(3, [
          ['2026-01-05', 2],
          ['2026-03-31', 1]
        ])
      : collection(2, [['2026-04-01', 2]])
  )
  const data = await gh().wrapped(TODAY)
  assert.equal(graphqlCalls, 2)
  assert.equal(data.total, 5)
  assert.equal(data.username, 'octo')
  assert.equal(data.year, 2026)
  assert.equal(data.days.length, 130)
  assert.deepEqual(
    data.days.filter((d) => d.count),
    [
      { date: '2026-01-05', count: 2 },
      { date: '2026-03-31', count: 1 },
      { date: '2026-04-01', count: 2 }
    ]
  )
  assert.deepEqual(data.languages, ['TypeScript'])
  assert.equal(data.estimated, false)
  assert.equal(data.partial, false)
  assert.equal(data.restricted, false)
  assert.ok(!JSON.stringify(data).includes('R_secret'))
})

test('github wrapped flags partial and restricted', async () => {
  route = ghRoute((from) =>
    from.startsWith('2026-01') ? collection(10, [['2026-01-05', 4]], 2) : collection(0, [])
  )
  const data = await gh().wrapped(TODAY)
  assert.equal(data.partial, true)
  assert.equal(data.restricted, true)
})

test('github wrapped rejects GraphQL errors', async () => {
  for (const answer of [{ errors: [{ message: 'nope' }] }, { data: {} }]) {
    route = ghRoute(() => answer)
    await assert.rejects(
      gh().wrapped(TODAY),
      (err: Error) => err instanceof HttpError && !err.message.includes(TOKEN)
    )
  }
})
