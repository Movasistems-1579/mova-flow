export type PhotoFormat = 'vertical' | 'square'

export interface PhotoLayout {
  width: number
  height: number
  margin: number
  headerBrandY: number
  headerSubY: number
  headerLineY: number
  photo: { x: number; y: number; width: number; height: number }
  footerLineY: number
  footerBarY: number
  footerTitleY: number
  footerSubY: number
  logoSize: number
}

export function photoLayout(format: PhotoFormat): PhotoLayout {
  if (format === 'square') {
    return {
      width: 1080,
      height: 1080,
      margin: 64,
      headerBrandY: 78,
      headerSubY: 112,
      headerLineY: 138,
      photo: { x: 40, y: 172, width: 1000, height: 664 },
      footerLineY: 902,
      footerBarY: 930,
      footerTitleY: 958,
      footerSubY: 990,
      logoSize: 76,
    }
  }
  return {
    width: 1080,
    height: 1350,
    margin: 68,
    headerBrandY: 88,
    headerSubY: 124,
    headerLineY: 152,
    photo: { x: 40, y: 278, width: 1000, height: 792 },
    footerLineY: 1228,
    footerBarY: 1258,
    footerTitleY: 1288,
    footerSubY: 1320,
    logoSize: 82,
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Retângulo da foto em modo "cobrir a moldura", com zoom e deslocamento -1..1. */
export function coverRect(
  imageWidth: number,
  imageHeight: number,
  frameWidth: number,
  frameHeight: number,
  zoom: number,
  offsetX: number,
  offsetY: number,
): { x: number; y: number; width: number; height: number } {
  const safeZoom = clamp(zoom, 1, 3)
  const scale = Math.max(frameWidth / imageWidth, frameHeight / imageHeight) * safeZoom
  const width = imageWidth * scale
  const height = imageHeight * scale
  const overflowX = Math.max(0, width - frameWidth)
  const overflowY = Math.max(0, height - frameHeight)
  return {
    x: -overflowX / 2 + clamp(offsetX, -1, 1) * (overflowX / 2),
    y: -overflowY / 2 + clamp(offsetY, -1, 1) * (overflowY / 2),
    width,
    height,
  }
}

export function photoFileName(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `movescolar-${slug || 'projeto'}.png`
}
