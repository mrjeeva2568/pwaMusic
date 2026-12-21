/**
 * Extracts a warm dominant accent color from an album artwork URL.
 * Falls back gracefully to Raaga's signature saffron-amber if CORS blocks pixel access.
 */
export async function extractAccentColor(imageUrl: string, fallback = '#e89b3c'): Promise<string> {
  if (!imageUrl || typeof document === 'undefined') return fallback
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Image load failed'))
      img.src = imageUrl
    })
    const canvas = document.createElement('canvas')
    canvas.width = 24
    canvas.height = 24
    const ctx = canvas.getContext('2d')
    if (!ctx) return fallback
    ctx.drawImage(img, 0, 0, 24, 24)
    const { data } = ctx.getImageData(0, 0, 24, 24)
    let r = 0
    let g = 0
    let b = 0
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      const lum = (data[i] + data[i + 1] + data[i + 2]) / 3
      if (lum > 35 && lum < 225) {
        r += data[i]
        g += data[i + 1]
        b += data[i + 2]
        count++
      }
    }
    if (!count) return fallback
    return `rgb(${Math.round(r / count)}, ${Math.round(g / count)}, ${Math.round(b / count)})`
  } catch {
    return fallback
  }
}
