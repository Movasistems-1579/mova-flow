import { useEffect, useRef, useState } from 'react'
import '@fontsource/montserrat/latin-300.css'
import '@fontsource/montserrat/latin-ext-300.css'
import '@fontsource/montserrat/latin-400.css'
import '@fontsource/montserrat/latin-ext-400.css'
import '@fontsource/montserrat/latin-500.css'
import '@fontsource/montserrat/latin-ext-500.css'
import { MOVESCOLAR_LOGO_DATA_URL } from '../features/photoEditor/movescolarLogo.ts'
import {
  clamp, coverRect, photoFileName, photoLayout, type PhotoFormat,
} from '../features/photoEditor/photoEditorModel.ts'

const CREAM = '#f4f1ea'
const INK = '#242424'
const MUTED = '#7a766e'
const LINE = '#c9c4b8'
const ORANGE = '#f26a1b'
const FONT = 'Montserrat, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'

interface EditorState {
  format: PhotoFormat
  brand: string
  brandSub: string
  title: string
  subtitle: string
  zoom: number
  offsetX: number
  offsetY: number
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
) {
  let cursor = x
  for (const char of text) {
    ctx.fillText(char, cursor, y)
    cursor += ctx.measureText(char).width + spacing
  }
}

function drawEditor(
  canvas: HTMLCanvasElement,
  state: EditorState,
  photo: HTMLImageElement | null,
  logo: HTMLImageElement | null,
) {
  const layout = photoLayout(state.format)
  canvas.width = layout.width
  canvas.height = layout.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.fillStyle = CREAM
  ctx.fillRect(0, 0, layout.width, layout.height)
  ctx.textBaseline = 'alphabetic'

  // Topo igual à referência enviada pelo João.
  ctx.fillStyle = INK
  ctx.font = `500 35px ${FONT}`
  drawSpacedText(ctx, state.brand.toUpperCase(), layout.margin, layout.headerBrandY, 1.5)
  ctx.fillStyle = MUTED
  ctx.font = `400 20px ${FONT}`
  drawSpacedText(ctx, state.brandSub.toUpperCase(), layout.margin, layout.headerSubY, 2.4)
  ctx.strokeStyle = LINE
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(layout.margin, layout.headerLineY)
  ctx.lineTo(layout.width - layout.margin, layout.headerLineY)
  ctx.stroke()

  // Foto grande no meio, recortada só pela moldura.
  const frame = layout.photo
  ctx.save()
  ctx.beginPath()
  ctx.rect(frame.x, frame.y, frame.width, frame.height)
  ctx.clip()
  if (photo) {
    const rect = coverRect(
      photo.naturalWidth, photo.naturalHeight, frame.width, frame.height,
      state.zoom, state.offsetX, state.offsetY,
    )
    ctx.drawImage(photo, frame.x + rect.x, frame.y + rect.y, rect.width, rect.height)
  } else {
    const gradient = ctx.createLinearGradient(frame.x, frame.y, frame.x + frame.width, frame.y + frame.height)
    gradient.addColorStop(0, '#ddd6c8')
    gradient.addColorStop(1, '#b9ac96')
    ctx.fillStyle = gradient
    ctx.fillRect(frame.x, frame.y, frame.width, frame.height)
    ctx.fillStyle = '#4c463c'
    ctx.font = `500 34px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText('Escolha uma foto do projeto', layout.width / 2, frame.y + frame.height / 2 - 12)
    ctx.font = `400 24px ${FONT}`
    ctx.fillStyle = '#655d4f'
    ctx.fillText('Ela fica só neste aparelho', layout.width / 2, frame.y + frame.height / 2 + 30)
    ctx.textAlign = 'left'
  }
  if (logo) {
    ctx.drawImage(
      logo,
      frame.x + frame.width - layout.logoSize - 18,
      frame.y + frame.height - layout.logoSize - 18,
      layout.logoSize,
      layout.logoSize,
    )
  }
  ctx.restore()

  // Rodapé com barrinha laranja, título e cidade.
  ctx.strokeStyle = LINE
  ctx.beginPath()
  ctx.moveTo(layout.margin, layout.footerLineY)
  ctx.lineTo(layout.width - layout.margin, layout.footerLineY)
  ctx.stroke()
  ctx.fillStyle = ORANGE
  ctx.fillRect(layout.margin, layout.footerBarY, 8, 62)
  ctx.fillStyle = INK
  ctx.font = `500 28px ${FONT}`
  drawSpacedText(ctx, state.title.toUpperCase(), layout.margin + 28, layout.footerTitleY, 1.2)
  ctx.fillStyle = MUTED
  ctx.font = `300 19px ${FONT}`
  drawSpacedText(ctx, state.subtitle.toUpperCase(), layout.margin + 28, layout.footerSubY, 2.2)
}

export function PhotoEditorPanel(props: { initialFormat?: PhotoFormat } = {}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const photoUrlRef = useRef<string | null>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; offsetX: number; offsetY: number } | null>(null)
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null)
  const [photoName, setPhotoName] = useState('')
  const [logo, setLogo] = useState<HTMLImageElement | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [fontsReady, setFontsReady] = useState(false)
  const [state, setState] = useState<EditorState>({
    format: props.initialFormat ?? 'vertical',
    brand: 'MOVESCOLAR',
    brandSub: 'Móveis sob medida',
    title: 'Quarto de casal',
    subtitle: 'Aracaju • Sergipe',
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
  })

  useEffect(() => {
    const image = new Image()
    image.onload = () => setLogo(image)
    image.src = MOVESCOLAR_LOGO_DATA_URL
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.all([
      document.fonts.load('300 19px Montserrat'),
      document.fonts.load('400 20px Montserrat'),
      document.fonts.load('500 35px Montserrat'),
    ]).then(() => {
      if (!cancelled) setFontsReady(true)
    }).catch(() => {
      // Fallback seguro: a prévia continua com a fonte do aparelho se a Montserrat falhar.
      if (!cancelled) setFontsReady(true)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (canvasRef.current) drawEditor(canvasRef.current, state, photo, logo)
  }, [state, photo, logo, fontsReady])

  useEffect(() => () => {
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
  }, [])

  function patch(next: Partial<EditorState>) {
    setState((current) => ({ ...current, ...next }))
  }

  function choosePhoto(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setNotice('Esse arquivo não é uma foto. Escolha uma imagem do celular.')
      return
    }
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
      photoUrlRef.current = url
      setPhoto(image)
      setPhotoName(file.name)
      patch({ zoom: 1, offsetX: 0, offsetY: 0 })
      setNotice('Foto colocada no layout. Arraste a foto para enquadrar e use o zoom se precisar.')
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      setNotice('Não consegui abrir essa foto. Tente outra imagem.')
    }
    image.src = url
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!photo) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: state.offsetX,
      offsetY: state.offsetY,
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId || !photo) return
    const canvas = event.currentTarget
    const layout = photoLayout(state.format)
    const scaleX = layout.width / canvas.getBoundingClientRect().width
    const scaleY = layout.height / canvas.getBoundingClientRect().height
    const rect = coverRect(
      photo.naturalWidth, photo.naturalHeight, layout.photo.width, layout.photo.height,
      state.zoom, 0, 0,
    )
    const overflowX = Math.max(1, rect.width - layout.photo.width)
    const overflowY = Math.max(1, rect.height - layout.photo.height)
    patch({
      offsetX: clamp(drag.offsetX + ((event.clientX - drag.startX) * scaleX * 2) / overflowX, -1, 1),
      offsetY: clamp(drag.offsetY + ((event.clientY - drag.startY) * scaleY * 2) / overflowY, -1, 1),
    })
  }

  async function download() {
    const canvas = canvasRef.current
    if (!canvas) return
    if (!photo) {
      setNotice('Escolha uma foto primeiro. Depois toque em Baixar PNG.')
      fileRef.current?.click()
      return
    }
    try {
      await Promise.all([
        document.fonts.load('300 19px Montserrat'),
        document.fonts.load('400 20px Montserrat'),
        document.fonts.load('500 35px Montserrat'),
      ])
      drawEditor(canvas, state, photo, logo)
    } catch {
      // Se a fonte não carregar, baixa com o fallback em vez de travar o editor.
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        setNotice('Não consegui gerar o PNG agora. Tente de novo.')
        return
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = photoFileName(state.title)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 4000)
      setNotice('PNG pronto. Se o celular perguntar, salve em Arquivos ou Fotos.')
    }, 'image/png')
  }

  return (
    <div className="photo-editor">
      <section className="panel photo-editor-intro">
        <div>
          <h2>Foto do projeto pronta para postar</h2>
          <p className="muted">
            Layout MOVESCOLAR já montado, com a logo laranja no canto da foto.
            A foto fica só neste aparelho — nada é enviado nem publicado daqui.
          </p>
        </div>
        <div className="actions wrap">
          <button type="button" className="btn btn-dark" onClick={() => fileRef.current?.click()}>
            {photo ? 'Trocar foto' : 'Escolher foto'}
          </button>
          <button type="button" className="btn" onClick={download}>Baixar PNG</button>
        </div>
        <input
          ref={fileRef}
          className="photo-editor-file"
          type="file"
          accept="image/*"
          aria-label="Escolher foto do projeto"
          onChange={(event) => {
            choosePhoto(event.target.files?.[0])
            event.target.value = ''
          }}
        />
        {photoName && <p className="hint">Foto atual: {photoName}</p>}
        {notice && <p className="notice notice-ok" role="status">{notice}</p>}
      </section>

      <div className="photo-editor-grid">
        <section className="panel photo-editor-preview-panel" aria-label="Prévia da foto editada">
          <canvas
            ref={canvasRef}
            className={`photo-editor-canvas ${photo ? 'is-draggable' : ''}`}
            width={1080}
            height={1350}
            aria-label="Prévia do layout MOVESCOLAR. Arraste para enquadrar a foto."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => { dragRef.current = null }}
            onPointerCancel={() => { dragRef.current = null }}
          />
          <p className="hint">Arraste a foto na prévia para enquadrar. A logo fica sempre no canto inferior direito.</p>
        </section>

        <section className="panel photo-editor-controls" aria-label="Ajustes da foto">
          <h2>Ajustes</h2>
          <div className="field">
            <label>Formato</label>
            <div className="photo-format-toggle" role="group" aria-label="Formato da imagem">
              <button
                type="button"
                className={state.format === 'vertical' ? 'active' : ''}
                aria-pressed={state.format === 'vertical'}
                onClick={() => patch({ format: 'vertical' })}
              >
                Vertical<br /><span>1080 × 1350</span>
              </button>
              <button
                type="button"
                className={state.format === 'square' ? 'active' : ''}
                aria-pressed={state.format === 'square'}
                onClick={() => patch({ format: 'square' })}
              >
                Quadrado<br /><span>1080 × 1080</span>
              </button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="photo-zoom">Zoom da foto</label>
            <input
              id="photo-zoom"
              type="range"
              min="1"
              max="3"
              step="0.01"
              value={state.zoom}
              disabled={!photo}
              onChange={(event) => patch({ zoom: Number(event.target.value) })}
            />
          </div>
          <div className="actions wrap">
            <button type="button" className="btn btn-small" disabled={!photo}
              onClick={() => patch({ zoom: 1, offsetX: 0, offsetY: 0 })}>
              Centralizar foto
            </button>
          </div>

          <div className="form-grid photo-editor-fields">
            <div className="field">
              <label htmlFor="photo-title">Título do projeto</label>
              <input id="photo-title" value={state.title} maxLength={42}
                onChange={(event) => patch({ title: event.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="photo-subtitle">Cidade e estado</label>
              <input id="photo-subtitle" value={state.subtitle} maxLength={42}
                onChange={(event) => patch({ subtitle: event.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="photo-brand">Nome no topo</label>
              <input id="photo-brand" value={state.brand} maxLength={28}
                onChange={(event) => patch({ brand: event.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="photo-brand-sub">Texto abaixo do nome</label>
              <input id="photo-brand-sub" value={state.brandSub} maxLength={36}
                onChange={(event) => patch({ brandSub: event.target.value })} />
            </div>
          </div>

          <button type="button" className="btn btn-dark photo-editor-download" onClick={download}>
            Baixar PNG pronto
          </button>
          <p className="hint">Depois é só postar no Instagram. Este editor não publica sozinho.</p>
        </section>
      </div>
    </div>
  )
}
