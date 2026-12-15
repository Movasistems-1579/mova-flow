export type IntegrationStatus = 'pending' | 'connected' | 'error' | 'disabled'
export interface IntegrationSummary { id: string; provider: string; displayName: string; status: IntegrationStatus; lastCheckedAt: string | null }
