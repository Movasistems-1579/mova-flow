import { clamp, coverRect } from './photoEditorModel.ts'
import {
  STUDIO_FORMATS, effectiveAdjustments, transformPixels,
  type StudioLayer, type StudioProject,
} from './studioModel.ts'

const FONT = 'Montserrat, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'

function spacedWidth(ctx: CanvasRenderingContext2D, text: string, spacing: number) {
  let width = 0
  for (const char of text) width += ctx.measureText(char).width + spacing
  return Math.max(0, width - spacing)
}
function drawSpaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number) {
  let cursor = x
  for (const char of text) { ctx.fillText(char, cursor, y); cursor += ctx.measureText(char).width + spacing }
}
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, spacing: number) {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (spacedWidth(ctx, candidate, spacing) <= maxWidth || !line) line = candidate
      else { lines.push(line); line = word }
    }
    lines.push(line)
  }
  return lines
}

function sharpen(ctx: CanvasRenderingContext2D, width: number, height: number, amount: number) {
  if (amount <= 0 || width < 3 || height < 3) return
  const image = ctx.getImageData(0, 0, width, height)
  const src = new Uint8ClampedArray(image.data)
  const k = clamp(amount, 0, 100) / 100 * 0.65
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const blur = (src[i - width * 4 + c] + src[i + width * 4 + c] + src[i - 4 + c] + src[i + 4 + c]) / 4
        image.data[i + c] = src[i + c] + (src[i + c] - blur) * k
      }
    }
  }
  ctx.putImageData(image, 0, 0)
}

function drawPhoto(ctx: CanvasRenderingContext2D, project: StudioProject, layer: StudioLayer,
  image: HTMLImageElement | null, W: number, H: number, compare: number | null) {
  const x = layer.x * W; const y = layer.y * H; const w = layer.width * W; const h = layer.height * H
  ctx.save()
  ctx.beginPath()
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, layer.radius ?? 0); else ctx.rect(x, y, w, h)
  ctx.clip()
  if (!image) {
    const gradient = ctx.createLinearGradient(x, y, x + w, y + h)
    gradient.addColorStop(0, '#ddd6c8'); gradient.addColorStop(1, '#b9ac96')
    ctx.fillStyle = gradient; ctx.fillRect(x, y, w, h)
    ctx.fillStyle = '#4c463c'; ctx.font = `500 ${Math.max(18, Math.min(W, H) * 0.024)}px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText(layer.slot === 'second' ? 'Escolha a foto 2' : 'Escolha uma foto do projeto', x + w / 2, y + h / 2)
    ctx.textAlign = 'left'
  } else {
    const rect = coverRect(image.naturalWidth, image.naturalHeight, w, h,
      layer.zoom ?? 1, layer.offsetX ?? 0, layer.offsetY ?? 0)
    const off = document.createElement('canvas')
    off.width = Math.max(1, Math.round(w)); off.height = Math.max(1, Math.round(h))
    const octx = off.getContext('2d')
    if (octx) {
      const adj = effectiveAdjustments(project.adjustments, project.filter, project.filterIntensity)
      octx.save()
      octx.translate(w / 2, h / 2)
      octx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1)
      octx.filter = adj.blur > 0 ? `blur(${adj.blur / 12}px)` : 'none'
      octx.drawImage(image, rect.x - w / 2, rect.y - h / 2, rect.width, rect.height)
      octx.restore()
      const pixels = octx.getImageData(0, 0, off.width, off.height)
      transformPixels(pixels.data, adj)
      octx.putImageData(pixels, 0, 0)
      sharpen(octx, off.width, off.height, adj.sharpness)
      if (adj.vignette > 0) {
        const radial = octx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75)
        radial.addColorStop(0, 'rgba(0,0,0,0)')
        radial.addColorStop(1, `rgba(0,0,0,${adj.vignette / 160})`)
        octx.fillStyle = radial; octx.fillRect(0, 0, w, h)
      }
      ctx.drawImage(off, x, y, w, h)
      if (compare !== null) {
        ctx.save(); ctx.beginPath(); ctx.rect(x, y, w * clamp(compare, 0, 1), h); ctx.clip()
        ctx.translate(x + w / 2, y + h / 2); ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1)
        ctx.drawImage(image, rect.x - w / 2, rect.y - h / 2, rect.width, rect.height)
        ctx.restore()
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x + w * clamp(compare, 0, 1) - 2, y, 4, h)
        ctx.font = `500 ${Math.max(15, Math.min(W, H) * 0.017)}px ${FONT}`; ctx.fillStyle = '#242424'
        ctx.fillText('ANTES', x + 16, y + 34); ctx.fillText('DEPOIS', x + w - 110, y + 34)
      }
    }
  }
  ctx.restore()
  if ((layer.borderWidth ?? 0) > 0) {
    ctx.strokeStyle = layer.borderColor ?? '#242424'; ctx.lineWidth = layer.borderWidth ?? 0
    ctx.strokeRect(x, y, w, h)
  }
}

export function drawStudio(canvas: HTMLCanvasElement, project: StudioProject,
  photos: Record<string, HTMLImageElement | null>, logo: HTMLImageElement | null,
  options: { maxWidth?: number; compare?: number | null; selectedId?: string | null } = {}) {
  const format = STUDIO_FORMATS[project.format]
  const scale = options.maxWidth ? Math.min(1, options.maxWidth / format.width) : 1
  canvas.width = Math.round(format.width * scale)
  canvas.height = Math.round(format.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.scale(scale, scale)
  const W = format.width; const H = format.height
  ctx.fillStyle = project.background; ctx.fillRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'
  for (const layer of project.layers) {
    if (!layer.visible) continue
    ctx.save()
    ctx.globalAlpha = clamp(layer.opacity, 0, 1)
    const cx = (layer.x + layer.width / 2) * W; const cy = (layer.y + layer.height / 2) * H
    ctx.translate(cx, cy); ctx.rotate((layer.rotation * Math.PI) / 180); ctx.translate(-cx, -cy)
    if (layer.kind === 'photo') {
      drawPhoto(ctx, project, layer, photos[layer.slot ?? 'main'] ?? null, W, H, options.compare ?? null)
    } else if (layer.kind === 'logo' && logo) {
      ctx.drawImage(logo, layer.x * W, layer.y * H, layer.width * W, layer.width * W)
    } else if (layer.kind === 'text') {
      // Escala pelo lado menor: a mesma proporção tipográfica em retrato, quadrado,
      // Stories e paisagem, sem a fonte explodir nos 1920 px de largura.
      const typeScale = Math.min(W, H) / 1080
      const size = (layer.fontSize ?? 28) * typeScale
      const spacing = (layer.letterSpacing ?? 0) * typeScale
      ctx.font = `${layer.fontWeight ?? 400} ${size}px ${FONT}`
      ctx.fillStyle = layer.color ?? '#242424'
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = layer.shadow ?? 0
      ctx.shadowOffsetY = (layer.shadow ?? 0) / 3
      const stretch = clamp(layer.fontStretch ?? 1, 0.6, 1.2)
      const lines = wrapText(ctx, layer.text ?? '', (layer.width * W) / stretch, spacing)
      ctx.save()
      ctx.translate(layer.x * W, 0); ctx.scale(stretch, 1); ctx.translate(-layer.x * W, 0)
      lines.forEach((line, index) => {
        const lineWidth = spacedWidth(ctx, line, spacing) * stretch
        const visualStartX = layer.align === 'center' ? layer.x * W + (layer.width * W - lineWidth) / 2
          : layer.align === 'right' ? (layer.x + layer.width) * W - lineWidth : layer.x * W
        const startX = layer.x * W + (visualStartX - layer.x * W) / stretch
        const lineY = layer.y * H + size + index * size * 1.25
        if ((layer.outline ?? 0) > 0) {
          ctx.strokeStyle = layer.outlineColor ?? '#242424'; ctx.lineWidth = layer.outline ?? 0
          let cursor = startX
          for (const char of line) { ctx.strokeText(char, cursor, lineY); cursor += ctx.measureText(char).width + spacing }
        }
        drawSpaced(ctx, line, startX, lineY, spacing)
      })
      ctx.restore()
    } else if (layer.kind === 'shape' || layer.kind === 'decor') {
      ctx.fillStyle = layer.color ?? project.accent
      const x = layer.x * W; const y = layer.y * H; const w = layer.width * W; const h = Math.max(2, layer.height * H)
      if (layer.shape === 'circle') { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill() }
      else if (layer.kind === 'decor') {
        for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(x + i * (w / 4), y + h / 2, Math.max(4, h / 3), 0, Math.PI * 2); ctx.fill() }
      } else ctx.fillRect(x, y, w, h)
    } else if (layer.kind === 'icon') {
      ctx.fillStyle = layer.color ?? project.accent
      ctx.font = `500 ${(layer.fontSize ?? 54) * (Math.min(W, H) / 1080)}px ${FONT}`
      ctx.textAlign = 'center'
      ctx.fillText(layer.glyph ?? '★', (layer.x + layer.width / 2) * W, layer.y * H + (layer.fontSize ?? 54))
      ctx.textAlign = 'left'
    }
    ctx.restore()
    if (options.selectedId === layer.id) {
      ctx.save(); ctx.strokeStyle = '#f26a1b'; ctx.lineWidth = 3; ctx.setLineDash([10, 8])
      ctx.strokeRect(layer.x * W - 6, layer.y * H - 6, layer.width * W + 12, Math.max(28, layer.height * H) + 12)
      ctx.restore()
    }
  }
}

export function layerAtPoint(project: StudioProject, nx: number, ny: number): StudioLayer | null {
  for (let i = project.layers.length - 1; i >= 0; i--) {
    const layer = project.layers[i]
    if (!layer.visible || layer.locked) continue
    const height = Math.max(layer.height, layer.kind === 'text' ? 0.055 : layer.height)
    if (nx >= layer.x && nx <= layer.x + layer.width && ny >= layer.y && ny <= layer.y + height) return layer
  }
  return null
}
