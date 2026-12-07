import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import { ImageCropDialog } from './ImageCropDialog'

// jsdom decodes no image and has no canvas: the decode resolves at once, the encode waits for the
// test to release it.
let releaseEncode: (blob: Blob) => void = () => undefined
vi.mock('@/lib/imageProcessing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/imageProcessing')>()
  return {
    ...actual,
    loadImage: vi.fn(async () => ({ naturalWidth: 4000, naturalHeight: 3000 }) as HTMLImageElement),
    renderImage: vi.fn(() => new Promise<Blob>((resolve) => (releaseEncode = resolve))),
  }
})

URL.createObjectURL = vi.fn(() => 'blob:picked')
URL.revokeObjectURL = vi.fn()

const TARGET = { aspect: 1, output: { width: 600, height: 600 }, maxBytes: 1_800_000 }
const photo = new File([new Uint8Array(10)], 'salon.jpg', { type: 'image/jpeg' })

afterEach(() => vi.clearAllMocks())

describe('ImageCropDialog', () => {
  it('hands back the framed image, as a JPEG named after the photo', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<ImageCropDialog file={photo} target={TARGET} title="Cadrer le logo" onCancel={vi.fn()} onConfirm={onConfirm} />)

    await user.click(await screen.findByRole('button', { name: 'Utiliser cette image' }))
    releaseEncode(new Blob(['x'], { type: 'image/jpeg' }))

    await waitFor(() => expect(onConfirm).toHaveBeenCalledOnce())
    const framed = onConfirm.mock.calls[0]?.[0] as File
    expect(framed.name).toBe('salon.jpg')
    expect(framed.type).toBe('image/jpeg')
  })

  // Review finding: a crop cancelled while the canvas was still encoding was used anyway.
  it('drops a result that arrives after the crop was cancelled', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const { rerender } = render(<ImageCropDialog file={photo} target={TARGET} title="Cadrer le logo" onCancel={vi.fn()} onConfirm={onConfirm} />)

    await user.click(await screen.findByRole('button', { name: 'Utiliser cette image' }))
    rerender(<ImageCropDialog file={null} target={TARGET} title="Cadrer le logo" onCancel={vi.fn()} onConfirm={onConfirm} />)
    releaseEncode(new Blob(['x'], { type: 'image/jpeg' }))
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('says so when the picture cannot be read, and offers nothing to confirm', async () => {
    const { loadImage, ImageDecodeError } = await import('@/lib/imageProcessing')
    vi.mocked(loadImage).mockRejectedValueOnce(new ImageDecodeError('not an image'))
    render(<ImageCropDialog file={photo} target={TARGET} title="Cadrer le logo" onCancel={vi.fn()} onConfirm={vi.fn()} />)

    expect(await screen.findByText(/Cette image ne peut pas être lue/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Utiliser cette image' })).toBeDisabled()
  })
})
