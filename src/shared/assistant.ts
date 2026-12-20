export const providerNames = { codex: 'Codex', claude: 'Claude Code' } as const
export type Provider = keyof typeof providerNames
export type TaskContext = {
  provider: Provider
  version: string
  checkout?: string
  file?: string
}
export type TaskPreview = TaskContext & {
  ticket: string
  project: string
  private: boolean
  number: number
  title: string
  description: boolean
  prompt: string
}
