import { defineConfig, devices } from '@playwright/test'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const python = existsSync('.venv314/Scripts/python.exe') ? '.venv314/Scripts/python.exe' : '.venv/Scripts/python.exe'
process.env.KIESIS_E2E_PORT ||= String(18000 + process.pid % 15000)
const port = Number(process.env.KIESIS_E2E_PORT)
const origin = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: './tests/browser',
  timeout: 65_000,
  workers: 1,
  use: { ...devices['Desktop Edge'], channel: 'msedge', baseURL: origin, acceptDownloads: true },
  webServer: {
    command: '"' + python + '" -m backend --port ' + port,
    url: origin,
    timeout: 60_000,
    reuseExistingServer: false,
    env: { KIESIS_DATA: 'data/e2e-' + randomUUID() },
  },
})
