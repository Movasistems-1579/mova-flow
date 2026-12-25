/** Vídeo curto (Reels) feito no navegador: fotos com transição suave + logo no final. Sem servidor, custo R$ 0. */
export const REEL = { width: 720, height: 1280, photoSeconds: 2.5, fadeSeconds: 0.5, endSeconds: 2, fps: 30 }

export interface ReelFrame { index: number; next: number | null; mix: number; endCard: boolean; zoom: number }

export function reelDuration(photos: number): number { return photos * REEL.photoSeconds + REEL.endSeconds }

/** Qual foto (e qual mistura) aparece no instante t. Puro, para testar sem navegador. */
export function reelFrameAt(t: number, photos: number): ReelFrame {
  const photoEnd = photos * REEL.photoSeconds
  if (t >= photoEnd) return { index: photos - 1, next: null, mix: 0, endCard: true, zoom: 1 }
  const index = Math.min(photos - 1, Math.floor(t / REEL.photoSeconds))
  const local = t - index * REEL.photoSeconds
  const zoom = 1 + 0.05 * (local / REEL.photoSeconds)
  const fadeStart = REEL.photoSeconds - REEL.fadeSeconds
  const mix = index < photos - 1 && local > fadeStart ? (local - fadeStart) / REEL.fadeSeconds : 0
  return { index, next: mix > 0 ? index + 1 : null, mix, endCard: false, zoom }
}

function pickMime(): { mime: string; ext: string } {
  const options = [['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=vp9', 'webm'], ['video/webm', 'webm']]
  for (const [mime, ext] of options) if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return { mime, ext }
  throw new Error('Este navegador não consegue gravar vídeo. Tente no Safari atualizado.')
}

/** slides: imagens já prontas (cada foto no modelo atual). Grava em tempo real (~ duração do vídeo). */
export async function renderReel(slides: CanvasImageSource[], logo: HTMLImageElement | null, onProgress?: (p: number) => void, brand?: {name:string; tagline:string}): Promise<{ blob: Blob; ext: string }> {
  const { mime, ext } = pickMime()
  const canvas = document.createElement('canvas'); canvas.width = REEL.width; canvas.height = REEL.height
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Não foi possível preparar o vídeo.')
  const drawSlide = (src: CanvasImageSource, alpha: number, zoom: number) => {
    const w = REEL.width * zoom; const h = (w * 1350) / 1080
    ctx.globalAlpha = alpha; ctx.drawImage(src, (REEL.width - w) / 2, (REEL.height - h) / 2, w, h); ctx.globalAlpha = 1
  }
  const draw = (t: number) => {
    ctx.fillStyle = '#f4f1ea'; ctx.fillRect(0, 0, REEL.width, REEL.height)
    const f = reelFrameAt(t, slides.length)
    if (f.endCard) {
      ctx.fillStyle = '#242424'; ctx.fillRect(0, 0, REEL.width, REEL.height)
      if (logo) { const s = 260; ctx.drawImage(logo, (REEL.width - s) / 2, REEL.height / 2 - s, s, s) }
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'
      ctx.font = '500 44px Montserrat, sans-serif'; ctx.fillText(brand?.name ?? 'MOVESCOLAR', REEL.width / 2, REEL.height / 2 + 60)
      ctx.font = '300 28px Montserrat, sans-serif'; ctx.fillText(brand?.tagline ?? 'Móveis sob medida · (79) 99924-9034', REEL.width / 2, REEL.height / 2 + 110)
      return
    }
    drawSlide(slides[f.index], 1, f.zoom)
    if (f.next !== null) drawSlide(slides[f.next], f.mix, 1)
  }
  const stream = canvas.captureStream(REEL.fps)
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
  const done = new Promise<void>((resolve) => { recorder.onstop = () => resolve() })
  const total = reelDuration(slides.length)
  draw(0); recorder.start(250)
  await new Promise<void>((resolve) => {
    const t0 = performance.now()
    const tick = () => {
      const t = (performance.now() - t0) / 1000
      draw(Math.min(t, total - 0.001)); onProgress?.(Math.min(1, t / total))
      if (t >= total) resolve(); else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  recorder.stop(); await done
  stream.getTracks().forEach(track=>track.stop())
  const blob = new Blob(chunks, { type: mime.split(';')[0] })
  if(!blob.size) throw new Error('Não foi possível gravar o vídeo neste navegador.')
  return { blob, ext }
}
