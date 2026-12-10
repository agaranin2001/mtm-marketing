import type { IncomingMessage, ServerResponse } from 'node:http'

export const VOICE_FILL_PATH: string
export function voiceFill(body: unknown): Promise<{ status: number, json: object }>
export function voiceFillMiddleware(req: IncomingMessage, res: ServerResponse): Promise<void>
