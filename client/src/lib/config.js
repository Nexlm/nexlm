const configured = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/**
 * API origin. In development it's empty so Vite proxies /api and /socket.io.
 * Production builds default to the Vercel-hosted API; set VITE_API_URL to
 * point a deployment somewhere else.
 */
export const API_URL = configured || (import.meta.env.PROD ? 'https://nexlm-server.vercel.app' : '');

/**
 * Stellar network shown in the UI. Defaults to mainnet; set
 * VITE_STELLAR_NETWORK=testnet for a testnet deployment. Must match the
 * server's STELLAR_NETWORK.
 */
export const STELLAR_NETWORK = import.meta.env.VITE_STELLAR_NETWORK === 'testnet' ? 'testnet' : 'public';
