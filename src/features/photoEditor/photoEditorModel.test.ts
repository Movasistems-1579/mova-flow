import { describe, expect, it } from 'vitest'
import { coverRect, photoFileName, photoLayout } from './photoEditorModel.ts'

describe('editor de fotos MOVESCOLAR', () => {
  it('usa os formatos do Instagram pedidos', () => {
    expect(photoLayout('vertical')).toMatchObject({ width: 1080, height: 1350 })
    expect(photoLayout('square')).toMatchObject({ width: 1080, height: 1080 })
  })

  it('foto sempre cobre a moldura, mesmo com zoom e deslocamento no limite', () => {
    const frame = photoLayout('vertical').photo
    for (const [w, h] of [[4000, 3000], [1200, 2400], [1000, 1000]]) {
      const rect = coverRect(w, h, frame.width, frame.height, 3, 1, -1)
      expect(rect.x).toBeLessThanOrEqual(0)
      expect(rect.y).toBeLessThanOrEqual(0)
      expect(rect.x + rect.width).toBeGreaterThanOrEqual(frame.width)
      expect(rect.y + rect.height).toBeGreaterThanOrEqual(frame.height)
    }
  })

  it('nome do PNG sai limpo a partir do título', () => {
    expect(photoFileName('Quarto de Casal')).toBe('movescolar-quarto-de-casal.png')
    expect(photoFileName('  Cozinha — Aracaju! ')).toBe('movescolar-cozinha-aracaju.png')
    expect(photoFileName('')).toBe('movescolar-projeto.png')
  })
})
