function readEnv(name: string): string | undefined { const value = import.meta.env[name]; return typeof value === 'string' && value.length > 0 ? value : undefined }
export const appConfig = { apiBaseUrl: readEnv('VITE_API_BASE_URL'), neonAuthUrl: readEnv('VITE_NEON_AUTH_URL') }
